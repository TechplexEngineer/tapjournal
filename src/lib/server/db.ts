import { env } from 'cloudflare:workers';
import type { Journal, Op } from '#lib/ops.ts';
import type { TapButton, TapRecord } from '#lib/types.ts';

interface ButtonRow {
	id: string;
	name: string;
	color: TapButton['color'];
	reset_cycle: TapButton['resetCycle'];
	parent_id: string | null;
	sort_order: number;
	created_at: number;
}

interface RecordRow {
	id: string;
	button_id: string;
	timestamp: number;
}

export async function loadJournal(userId: string): Promise<Journal> {
	const [buttons, records] = await env.D1_DB.batch([
		env.D1_DB.prepare('SELECT * FROM buttons WHERE user_id = ?1').bind(userId),
		env.D1_DB.prepare('SELECT id, button_id, timestamp FROM records WHERE user_id = ?1 ORDER BY timestamp').bind(userId)
	]);
	return {
		buttons: (buttons.results as unknown as ButtonRow[]).map((r) => ({
			id: r.id,
			name: r.name,
			color: r.color,
			resetCycle: r.reset_cycle,
			parentId: r.parent_id,
			order: r.sort_order,
			createdAt: r.created_at
		})),
		records: (records.results as unknown as RecordRow[]).map((r) => ({
			id: r.id,
			buttonId: r.button_id,
			timestamp: r.timestamp
		}))
	};
}

// Every statement is scoped to the user: ids are client-generated and only unique
// per user, so an id alone never grants access to a row.
//
// Upserts silently skip rows whose parent/button no longer exists (e.g. deleted
// from another device while this one was offline) instead of failing the batch.
const upsertButton = (userId: string, b: TapButton) =>
	env.D1_DB.prepare(
		`INSERT INTO buttons (id, name, color, reset_cycle, parent_id, sort_order, created_at, user_id)
		 SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
		 WHERE ?5 IS NULL OR EXISTS (SELECT 1 FROM buttons WHERE user_id = ?8 AND id = ?5)
		 ON CONFLICT (user_id, id) DO UPDATE SET
			name = excluded.name, color = excluded.color, reset_cycle = excluded.reset_cycle,
			parent_id = excluded.parent_id, sort_order = excluded.sort_order`
	).bind(b.id, b.name, b.color, b.resetCycle, b.parentId, b.order, b.createdAt, userId);

const upsertRecord = (userId: string, r: TapRecord) =>
	env.D1_DB.prepare(
		`INSERT INTO records (id, button_id, timestamp, user_id)
		 SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM buttons WHERE user_id = ?4 AND id = ?2)
		 ON CONFLICT (user_id, id) DO UPDATE SET button_id = excluded.button_id, timestamp = excluded.timestamp`
	).bind(r.id, r.buttonId, r.timestamp, userId);

function statementsFor(userId: string, op: Op): D1PreparedStatement[] {
	const run = (sql: string, ...args: string[]) => env.D1_DB.prepare(sql).bind(userId, ...args);
	switch (op.type) {
		case 'upsertButtons':
			return op.buttons.map((b) => upsertButton(userId, b));
		case 'deleteButtons':
			return op.ids.flatMap((id) => [
				run('DELETE FROM records WHERE user_id = ?1 AND button_id = ?2', id),
				run('DELETE FROM buttons WHERE user_id = ?1 AND id = ?2', id)
			]);
		case 'upsertRecords':
			return op.records.map((r) => upsertRecord(userId, r));
		case 'deleteRecords':
			return op.ids.map((id) => run('DELETE FROM records WHERE user_id = ?1 AND id = ?2', id));
		case 'clearRecords':
			return [run('DELETE FROM records WHERE user_id = ?1')];
		case 'replaceAll':
			return [
				run('DELETE FROM records WHERE user_id = ?1'),
				run('DELETE FROM buttons WHERE user_id = ?1'),
				...op.buttons.map((b) => upsertButton(userId, b)),
				...op.records.map((r) => upsertRecord(userId, r))
			];
	}
}

/** Applies an op to the user's journal atomically (D1 batches run as a single transaction). */
export async function applyOpToDb(userId: string, op: Op): Promise<void> {
	const statements = statementsFor(userId, op);
	if (statements.length) await env.D1_DB.batch(statements);
}
