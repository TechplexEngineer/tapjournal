import { env } from 'cloudflare:workers';
import type { Op } from '#lib/ops.ts';
import { dayOf, dueLabel, dueStatus, hourOf, REMIND_HOUR } from '#lib/reminder.ts';
import { scopeId, shareOf } from '#lib/share-id.ts';
import { pathOf } from '#lib/tree.ts';
import type { Reminder, TapRecord } from '#lib/types.ts';
import { loadJournal } from './db.ts';
import { pushToUser } from './push.ts';

interface DueRow {
	user_id: string;
	id: string;
	name: string;
	reminder: string;
	share_id: string | null;
}

/** Runs from the cron trigger (see vite.config.ts). */
export async function scheduled(controller: { scheduledTime: number }): Promise<void> {
	await sendDueReminders(controller.scheduledTime);
}

export async function sendDueReminders(now: number): Promise<void> {
	const [buttons, times, members, sent] = (
		await env.D1_DB.batch(
			[
				// Each button with a reminder, and the share it is in (if any) found by walking up to its root.
				`WITH RECURSIVE up (user_id, id, at) AS (
					SELECT user_id, id, id FROM buttons WHERE reminder IS NOT NULL
					UNION
					SELECT up.user_id, up.id, b.parent_id FROM up JOIN buttons b ON b.user_id = up.user_id AND b.id = up.at
					WHERE b.parent_id IS NOT NULL
				)
				SELECT b.user_id, b.id, b.name, b.reminder,
					(SELECT s.id FROM up JOIN shares s ON s.owner_id = up.user_id AND s.button_id = up.at
					 WHERE up.user_id = b.user_id AND up.id = b.id) AS share_id
				FROM buttons b WHERE b.reminder IS NOT NULL`,
				`SELECT r.user_id, r.button_id, r.timestamp FROM records r
				 JOIN buttons b ON b.user_id = r.user_id AND b.id = r.button_id WHERE b.reminder IS NOT NULL`,
				'SELECT share_id, user_id, notify_due FROM share_members WHERE left_at IS NULL',
				'SELECT * FROM reminders_sent'
			].map((sql) => env.D1_DB.prepare(sql))
		)
	).map((r) => r.results) as unknown as [
		DueRow[],
		{ user_id: string; button_id: string; timestamp: number }[],
		{ share_id: string; user_id: string; notify_due: number }[],
		{ owner_id: string; button_id: string; user_id: string; due_day: number | null; sent_day: number | null; snooze_day: number | null }[]
	];

	const key = (...ids: string[]) => ids.join('\n');
	const done = Map.groupBy(times, (t) => key(t.user_id, t.button_id));
	const state = new Map(sent.map((s) => [key(s.owner_id, s.button_id, s.user_id), s]));
	const overdue = new Map<string, number>();
	const outgoing: { userId: string; button: DueRow; label: string; due: number; today: number }[] = [];

	for (const button of buttons) {
		const reminder = JSON.parse(button.reminder) as Reminder;
		const status = dueStatus(reminder, (done.get(key(button.user_id, button.id)) ?? []).map((t) => t.timestamp), now);
		if (status.late < 0) continue;
		const today = dayOf(now, reminder.tz);
		const people = button.share_id
			? members.filter((m) => m.share_id === button.share_id)
			: [{ user_id: button.user_id, notify_due: 1 }];

		for (const { user_id: userId, notify_due } of people) {
			if (reminder.only && reminder.only !== userId) continue;
			if (status.late > 0) overdue.set(userId, (overdue.get(userId) ?? 0) + 1);
			if (!notify_due || hourOf(now, reminder.tz) < REMIND_HOUR) continue;

			const last = state.get(key(button.user_id, button.id, userId));
			if (last?.sent_day === today) continue;
			const isNew = last?.due_day !== status.due;
			const snoozed = last?.snooze_day != null && last.snooze_day <= today;
			if (isNew || reminder.nudge || snoozed) {
				outgoing.push({ userId, button, label: dueLabel(status), due: status.due, today });
			}
		}
	}
	if (!outgoing.length) return;

	// Recorded first: if sending fails part-way, missing one reminder beats repeating them all.
	await env.D1_DB.batch(
		outgoing.map((o) =>
			env.D1_DB.prepare(
				`INSERT INTO reminders_sent (owner_id, button_id, user_id, due_day, sent_day) VALUES (?1, ?2, ?3, ?4, ?5)
				 ON CONFLICT DO UPDATE SET due_day = excluded.due_day, sent_day = excluded.sent_day, snooze_day = NULL`
			).bind(o.button.user_id, o.button.id, o.userId, o.due, o.today)
		)
	);
	for (const { userId, button, label } of outgoing) {
		const buttonId = scopeId(button.user_id === userId ? null : button.share_id, button.id);
		await pushToUser(userId, {
			title: button.name,
			body: label,
			tag: `due:${buttonId}`,
			buttonId,
			actions: true,
			badge: overdue.get(userId) ?? 0
		});
	}
}

/** Makes sure the user is reminded again tomorrow, even without daily nudges. */
export async function snooze(userId: string, buttonId: string): Promise<boolean> {
	const journal = await loadJournal(userId);
	const button = journal.buttons.find((b) => b.id === buttonId);
	if (!button?.reminder) return false;
	const share = shareOf(buttonId);
	const ownerId = share ? journal.shares.find((s) => s.id === share)?.people.find((p) => p.owner)?.id : userId;
	if (!ownerId) return false;
	await env.D1_DB.prepare(
		`INSERT INTO reminders_sent (owner_id, button_id, user_id, snooze_day) VALUES (?1, ?2, ?3, ?4)
		 ON CONFLICT DO UPDATE SET snooze_day = excluded.snooze_day`
	)
		.bind(ownerId, buttonId.slice(share ? share.length + 1 : 0), userId, dayOf(Date.now(), button.reminder.tz) + 1)
		.run();
	return true;
}

/** The record an op is about to log for the first time in a shared group, if that is what it does. */
export async function newSharedRecord(userId: string, op: Op): Promise<TapRecord | null> {
	if (op.type !== 'upsertRecords' || op.records.length !== 1) return null;
	const [record] = op.records;
	// Back-filled history, or taps made offline a while ago, aren't news.
	if (Math.abs(Date.now() - record.timestamp) > 60 * 60 * 1000) return null;
	const journal = await loadJournal(userId);
	const root = pathOf(new Map(journal.buttons.map((b) => [b.id, b])), record.buttonId)[0];
	if (!root || !journal.shares.some((s) => s.rootId === root.id)) return null;
	return journal.records.some((r) => r.id === record.id) ? null : record;
}

/** Tells the rest of the group, if they asked to be told. */
export async function notifyDone(userId: string, record: TapRecord): Promise<void> {
	const journal = await loadJournal(userId);
	const path = pathOf(new Map(journal.buttons.map((b) => [b.id, b])), record.buttonId);
	const share = journal.shares.find((s) => s.rootId === path[0]?.id);
	if (!share || !journal.records.some((r) => r.id === record.id)) return;

	const button = path.at(-1)!;
	const who = share.people.find((p) => p.id === userId)?.name ?? 'Someone';
	const owner = share.people.find((p) => p.owner)?.id;
	const times = journal.records.filter((r) => r.buttonId === button.id).map((r) => r.timestamp);
	const next = button.reminder ? dueLabel(dueStatus(button.reminder, times, Date.now())) : path[0].name;
	const raw = button.id.slice(shareOf(button.id) ? share.id.length + 1 : 0);

	const { results } = await env.D1_DB.prepare(
		'SELECT user_id FROM share_members WHERE share_id = ?1 AND user_id <> ?2 AND left_at IS NULL AND notify_done = 1'
	)
		.bind(share.id, userId)
		.all<{ user_id: string }>();
	for (const { user_id } of results) {
		const buttonId = scopeId(user_id === owner ? null : share.id, raw);
		await pushToUser(user_id, { title: `${button.name}: done by ${who}`, body: next, tag: `due:${buttonId}`, buttonId, actions: false });
	}
}
