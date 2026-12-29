import { env } from 'cloudflare:workers';
import { sharedButtonIds, type JournalData, type Op } from '#lib/ops.ts';
import { rawId, scopeId, shareOf } from '#lib/share-id.ts';
import { descendantIds } from '#lib/tree.ts';
import type { Share, TapButton, TapRecord } from '#lib/types.ts';

interface ButtonRow {
	share_id?: string;
	id: string;
	name: string;
	color: TapButton['color'];
	reset_cycle: TapButton['resetCycle'];
	parent_id: string | null;
	sort_order: number;
	created_at: number;
	reminder: string | null;
}

interface RecordRow {
	share_id?: string;
	id: string;
	user_id: string;
	button_id: string;
	timestamp: number;
	by_user: string | null;
}

interface ShareRow {
	id: string;
	owner_id: string;
	button_id: string;
	sort_order: number;
	notify_due: number;
	notify_done: number;
}

interface PersonRow {
	share_id: string;
	user_id: string;
	left_at: number | null;
	name: string;
}

/** What other people may see someone called. Accounts start out named after their email, which stays private. */
export const publicName = (name: string) => (name.trim() && !name.includes('@') ? name : 'Someone');

const toButton = (r: ButtonRow, share: string | null = null): TapButton => ({
	id: scopeId(share, r.id),
	name: r.name,
	color: r.color,
	resetCycle: r.reset_cycle,
	parentId: r.parent_id && scopeId(share, r.parent_id),
	order: r.sort_order,
	createdAt: r.created_at,
	reminder: r.reminder ? JSON.parse(r.reminder) : null
});

const toRecord = (r: RecordRow, share: string | null = null): TapRecord => ({
	id: scopeId(share, r.id),
	buttonId: scopeId(share, r.button_id),
	timestamp: r.timestamp,
	by: r.by_user ?? r.user_id
});

/** Buttons in groups that others share with the user (?1), as (share_id, user_id, id). */
const JOINED = `WITH RECURSIVE tree (share_id, user_id, id) AS (
	SELECT s.id, s.owner_id, s.button_id FROM shares s JOIN share_members m ON m.share_id = s.id
	WHERE m.user_id = ?1 AND m.left_at IS NULL AND s.owner_id <> ?1
	UNION
	SELECT tree.share_id, b.user_id, b.id FROM buttons b JOIN tree ON b.user_id = tree.user_id AND b.parent_id = tree.id
)`;

export async function loadJournal(userId: string): Promise<JournalData> {
	const mine = 'SELECT share_id FROM share_members WHERE user_id = ?1 AND left_at IS NULL';
	const results = await env.D1_DB.batch(
		[
			'SELECT * FROM buttons WHERE user_id = ?1',
			'SELECT * FROM records WHERE user_id = ?1 ORDER BY timestamp',
			`${JOINED} SELECT tree.share_id, b.* FROM tree JOIN buttons b ON b.user_id = tree.user_id AND b.id = tree.id`,
			`${JOINED} SELECT tree.share_id, r.* FROM tree JOIN records r ON r.user_id = tree.user_id AND r.button_id = tree.id
			 ORDER BY r.timestamp`,
			`SELECT s.*, m.sort_order, m.notify_due, m.notify_done FROM shares s JOIN share_members m ON m.share_id = s.id
			 WHERE m.user_id = ?1 AND m.left_at IS NULL`,
			`SELECT m.share_id, m.user_id, m.left_at, u.name FROM share_members m JOIN user u ON u.id = m.user_id
			 WHERE m.share_id IN (${mine}) ORDER BY m.joined_at, m.user_id`
		].map((sql) => env.D1_DB.prepare(sql).bind(userId))
	);
	const [ownButtons, ownRecords, joinedButtons, joinedRecords, shareRows, personRows] = results.map(
		(r) => r.results
	) as unknown as [ButtonRow[], RecordRow[], ButtonRow[], RecordRow[], ShareRow[], PersonRow[]];

	const roots = new Map(shareRows.map((s) => [scopeId(s.id, s.button_id), s]));
	const shares = shareRows.map(
		(s): Share => ({
			id: s.id,
			rootId: scopeId(s.owner_id === userId ? null : s.id, s.button_id),
			mine: s.owner_id === userId,
			people: personRows
				.filter((p) => p.share_id === s.id)
				.map((p) => ({
					id: p.user_id,
					name: publicName(p.name),
					owner: p.user_id === s.owner_id,
					active: p.left_at === null
				})),
			notifyDue: !!s.notify_due,
			notifyDone: !!s.notify_done
		})
	);
	return {
		buttons: [
			...ownButtons.map((r) => toButton(r)),
			...joinedButtons.map((r) => {
				const button = toButton(r, r.share_id!);
				// Each member places the group on their own home screen.
				const root = roots.get(button.id);
				return root ? { ...button, parentId: null, order: root.sort_order } : button;
			})
		],
		records: [...ownRecords.map((r) => toRecord(r)), ...joinedRecords.map((r) => toRecord(r, r.share_id!))],
		shares
	};
}

// Every statement is scoped to a journal's owner: ids are client-generated and only
// unique per user, so an id alone never grants access to a row. Changes to someone
// else's shared group are checked against `Access` first.
//
// Upserts silently skip rows whose parent/button no longer exists (e.g. deleted
// from another device while this one was offline) instead of failing the batch.
const upsertButton = (ownerId: string, b: TapButton) =>
	env.D1_DB.prepare(
		`INSERT INTO buttons (id, name, color, reset_cycle, parent_id, sort_order, created_at, user_id, reminder)
		 SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
		 WHERE ?5 IS NULL OR EXISTS (SELECT 1 FROM buttons WHERE user_id = ?8 AND id = ?5)
		 ON CONFLICT (user_id, id) DO UPDATE SET
			name = excluded.name, color = excluded.color, reset_cycle = excluded.reset_cycle,
			parent_id = excluded.parent_id, sort_order = excluded.sort_order,
			reminder = CASE WHEN ?10 THEN excluded.reminder ELSE reminder END`
	).bind(
		b.id,
		b.name,
		b.color,
		b.resetCycle,
		b.parentId,
		b.order,
		b.createdAt,
		ownerId,
		b.reminder ? JSON.stringify(b.reminder) : null,
		b.reminder === undefined ? 0 : 1
	);

/** Members may only change records they logged; owners may change any in their journal. */
const upsertRecord = (ownerId: string, by: string, r: TapRecord) =>
	env.D1_DB.prepare(
		`INSERT INTO records (id, button_id, timestamp, user_id, by_user)
		 SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM buttons WHERE user_id = ?4 AND id = ?2)
		 ON CONFLICT (user_id, id) DO UPDATE SET button_id = excluded.button_id, timestamp = excluded.timestamp
		 WHERE ?4 = ?5 OR by_user = ?5`
	).bind(r.id, r.buttonId, r.timestamp, ownerId, by);

const run = (sql: string, ...args: (string | number)[]) => env.D1_DB.prepare(sql).bind(...args);

/** What a member can reach in the journal a group belongs to. */
export interface Access {
	ownerId: string;
	rootId: string;
	/** Buttons in the shared group. */
	shared: Set<string>;
	/** The parent of every button the owner has, private ones included. */
	parents: Map<string, string | null>;
}

/** Null unless the user is an active member of someone else's share. */
export async function loadAccess(userId: string, shareId: string): Promise<Access | null> {
	const [share, buttons] = await env.D1_DB.batch<Record<string, string>>([
		run(
			`SELECT s.owner_id, s.button_id FROM shares s JOIN share_members m ON m.share_id = s.id
			 WHERE s.id = ?1 AND m.user_id = ?2 AND m.left_at IS NULL AND s.owner_id <> ?2`,
			shareId,
			userId
		),
		run('SELECT id, parent_id AS parentId FROM buttons WHERE user_id = (SELECT owner_id FROM shares WHERE id = ?1)', shareId)
	]);
	if (!share.results.length) return null;
	const { owner_id: ownerId, button_id: rootId } = share.results[0];
	const rows = buttons.results as unknown as TapButton[];
	return { ownerId, rootId, shared: descendantIds(rows, rootId), parents: new Map(rows.map((b) => [b.id, b.parentId])) };
}

/** Statements for the parts of an op that concern someone else's shared group. */
function memberStatements(userId: string, shareId: string, access: Access, op: Op): D1PreparedStatement[] {
	const { ownerId, rootId, shared, parents } = access;
	const here = (id: string) => shareOf(id) === shareId;
	switch (op.type) {
		case 'upsertButtons':
			return op.buttons
				.filter((b) => here(b.id))
				.flatMap((b) => {
					const id = rawId(b.id);
					if (id === rootId) {
						return [
							run(
								'UPDATE buttons SET name = ?1, color = ?2, reset_cycle = ?3 WHERE user_id = ?4 AND id = ?5',
								b.name,
								b.color,
								b.resetCycle,
								ownerId,
								id
							),
							run('UPDATE share_members SET sort_order = ?1 WHERE share_id = ?2 AND user_id = ?3', b.order, shareId, userId)
						];
					}
					// Never overwrite the owner's private buttons, or move one that already exists.
					if (parents.has(id) && !shared.has(id)) return [];
					const parentId = parents.get(id) ?? (b.parentId && here(b.parentId) ? rawId(b.parentId) : null);
					if (!parentId || !shared.has(parentId)) return [];
					shared.add(id);
					parents.set(id, parentId);
					return [upsertButton(ownerId, { ...b, id, parentId })];
				});
		case 'upsertRecords':
			return op.records
				.filter((r) => here(r.id) && here(r.buttonId) && shared.has(rawId(r.buttonId)))
				.map((r) => upsertRecord(ownerId, userId, { ...r, id: rawId(r.id), buttonId: rawId(r.buttonId) }));
		case 'deleteRecords':
			return op.ids
				.filter(here)
				.map((id) => run('DELETE FROM records WHERE user_id = ?1 AND id = ?2 AND by_user = ?3', ownerId, rawId(id), userId));
		default:
			return []; // Only the owner deletes buttons.
	}
}

/** Statements for the parts of an op that concern the user's own journal. */
async function ownStatements(userId: string, op: Op): Promise<D1PreparedStatement[]> {
	const own = (id: string | null) => !id || !shareOf(id);
	switch (op.type) {
		case 'upsertButtons':
			return op.buttons.filter((b) => own(b.id) && own(b.parentId)).map((b) => upsertButton(userId, b));
		case 'deleteButtons':
			return op.ids.filter(own).flatMap((id) => [
				run('DELETE FROM records WHERE user_id = ?1 AND button_id = ?2', userId, id),
				run('DELETE FROM buttons WHERE user_id = ?1 AND id = ?2', userId, id)
			]);
		case 'upsertRecords':
			return op.records.filter((r) => own(r.id) && own(r.buttonId)).map((r) => upsertRecord(userId, userId, r));
		case 'deleteRecords':
			return op.ids.filter(own).map((id) => run('DELETE FROM records WHERE user_id = ?1 AND id = ?2', userId, id));
		case 'clearRecords':
		case 'replaceAll': {
			const shared = sharedButtonIds(await loadJournal(userId));
			const keep = JSON.stringify([...shared]);
			const except = 'NOT IN (SELECT value FROM json_each(?2))';
			const clear = [run(`DELETE FROM records WHERE user_id = ?1 AND button_id ${except}`, userId, keep)];
			if (op.type === 'clearRecords') return clear;
			return [
				...clear,
				run(`DELETE FROM buttons WHERE user_id = ?1 AND id ${except}`, userId, keep),
				...op.buttons.filter((b) => !shared.has(b.id)).map((b) => upsertButton(userId, b)),
				...op.records.filter((r) => !shared.has(r.buttonId)).map((r) => upsertRecord(userId, userId, r))
			];
		}
	}
}

/** Applies an op atomically (D1 batches run as a single transaction). */
export async function applyOpToDb(userId: string, op: Op): Promise<void> {
	const ids =
		op.type === 'upsertButtons'
			? op.buttons.map((b) => b.id)
			: op.type === 'upsertRecords'
				? op.records.map((r) => r.id)
				: op.type === 'deleteRecords'
					? op.ids
					: [];
	const statements = await ownStatements(userId, op);
	for (const shareId of new Set(ids.map(shareOf))) {
		const access = shareId && (await loadAccess(userId, shareId));
		if (access) statements.push(...memberStatements(userId, shareId, access, op));
	}
	if (statements.length) await env.D1_DB.batch(statements);
}
