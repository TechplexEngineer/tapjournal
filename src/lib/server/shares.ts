import { env } from 'cloudflare:workers';
import type { TapButton } from '#lib/types.ts';
import { publicName } from './db.ts';

const DAY = 86_400_000;
const INVITE_DAYS = 7;

const run = (sql: string, ...args: (string | number | null)[]) => env.D1_DB.prepare(sql).bind(...args);

/** A name others will see, or null if it can't be used. Addresses are refused so nobody publishes theirs by accident. */
export function parseName(v: unknown): string | null {
	const name = typeof v === 'string' ? v.trim().slice(0, 30) : '';
	return name && !name.includes('@') ? name : null;
}

const setName = (userId: string, name: string) => run('UPDATE user SET name = ?1 WHERE id = ?2', name, userId);

/** Joins, or rejoins after leaving. The group goes last on their home screen. */
const addMember = (shareId: string, userId: string) =>
	run(
		`INSERT INTO share_members (share_id, user_id, joined_at, sort_order)
		 SELECT ?1, ?2, ?3, COALESCE((SELECT MAX(sort_order) + 1 FROM buttons WHERE user_id = ?2 AND parent_id IS NULL), 0)
		 WHERE EXISTS (SELECT 1 FROM shares WHERE id = ?1)
		 ON CONFLICT DO UPDATE SET left_at = NULL`,
		shareId,
		userId,
		Date.now()
	);

export async function createShare(userId: string, buttonId: string, name: string): Promise<boolean> {
	const button = await run('SELECT 1 FROM buttons WHERE user_id = ?1 AND id = ?2 AND parent_id IS NULL', userId, buttonId).first();
	if (!button) return false;
	const id = crypto.randomUUID().slice(0, 13);
	await env.D1_DB.batch([
		setName(userId, name),
		run('INSERT INTO shares (id, owner_id, button_id, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING', id, userId, buttonId, Date.now()),
		addMember(id, userId) // Does nothing if it was already shared.
	]);
	return true;
}

export async function deleteShare(userId: string, shareId: string): Promise<boolean> {
	return (await run('DELETE FROM shares WHERE id = ?1 AND owner_id = ?2', shareId, userId).run()).meta.changes > 0;
}

/** People can remove themselves; the owner can remove anyone else. */
export async function removePerson(userId: string, shareId: string, personId: string): Promise<boolean> {
	const res = await run(
		`UPDATE share_members SET left_at = ?1 WHERE share_id = ?2 AND user_id = ?3 AND left_at IS NULL
		 AND EXISTS (SELECT 1 FROM shares WHERE id = ?2 AND owner_id <> ?3 AND (owner_id = ?4 OR ?3 = ?4))`,
		Date.now(),
		shareId,
		personId,
		userId
	).run();
	return res.meta.changes > 0;
}

export async function setNotifications(userId: string, shareId: string, due: boolean, done: boolean): Promise<boolean> {
	const res = await run(
		'UPDATE share_members SET notify_due = ?1, notify_done = ?2 WHERE share_id = ?3 AND user_id = ?4 AND left_at IS NULL',
		due ? 1 : 0,
		done ? 1 : 0,
		shareId,
		userId
	).run();
	return res.meta.changes > 0;
}

async function hash(token: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Returns the token for a new single-use link, or null if the user doesn't own the share. */
export async function createInvite(userId: string, shareId: string): Promise<string | null> {
	const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().slice(0, 8);
	const [, res] = await env.D1_DB.batch([
		run('DELETE FROM share_invites WHERE expires_at < ?1', Date.now()),
		run(
			'INSERT INTO share_invites (token_hash, share_id, expires_at) SELECT ?1, id, ?2 FROM shares WHERE id = ?3 AND owner_id = ?4',
			await hash(token),
			Date.now() + INVITE_DAYS * DAY,
			shareId,
			userId
		)
	]);
	return res.meta.changes ? token : null;
}

const findInvite = async (token: string) =>
	run(
		`SELECT i.token_hash, s.id, s.owner_id, s.button_id, b.name, u.name AS owner_name
		 FROM share_invites i JOIN shares s ON s.id = i.share_id
		 JOIN buttons b ON b.user_id = s.owner_id AND b.id = s.button_id JOIN user u ON u.id = s.owner_id
		 WHERE i.token_hash = ?1 AND i.expires_at > ?2`,
		await hash(token),
		Date.now()
	).first<{ token_hash: string; id: string; owner_id: string; button_id: string; name: string; owner_name: string }>();

export interface InvitePreview {
	group: string;
	from: string;
	/** Name others will see, or null if the invited person hasn't chosen one. */
	name: string | null;
	joined: boolean;
	buttons: Pick<TapButton, 'id' | 'name' | 'color' | 'reminder'>[];
}

export async function previewInvite(userId: string, token: string): Promise<InvitePreview | null> {
	const invite = await findInvite(token);
	if (!invite) return null;
	const [buttons, me, member] = await env.D1_DB.batch<Record<string, string>>([
		run('SELECT id, name, color, reminder FROM buttons WHERE user_id = ?1 AND parent_id = ?2 ORDER BY sort_order', invite.owner_id, invite.button_id),
		run('SELECT name FROM user WHERE id = ?1', userId),
		run('SELECT 1 FROM share_members WHERE share_id = ?1 AND user_id = ?2 AND left_at IS NULL', invite.id, userId)
	]);
	return {
		group: invite.name,
		from: publicName(invite.owner_name),
		name: parseName(me.results[0]?.name),
		joined: member.results.length > 0,
		buttons: buttons.results.map((b) => ({
			id: b.id,
			name: b.name,
			color: b.color as TapButton['color'],
			reminder: b.reminder ? JSON.parse(b.reminder) : null
		}))
	};
}

export async function acceptInvite(userId: string, token: string, name: string): Promise<boolean> {
	const invite = await findInvite(token);
	if (!invite) return false;
	// Deleting the invite decides who gets it if two people use the link at once.
	const used = await run('DELETE FROM share_invites WHERE token_hash = ?1', invite.token_hash).run();
	if (!used.meta.changes) return false;
	await env.D1_DB.batch([setName(userId, name), addMember(invite.id, userId)]);
	return true;
}
