import { applyOp, type Journal, type JournalData, type Op } from './ops.ts';
import { dueStatus, type DueStatus } from './reminder.ts';
import { scopeId, shareOf } from './share-id.ts';
import { childrenOf, descendantIds, indexButtons, pathOf } from './tree.ts';
import type { ButtonColor, Person, Reminder, ResetCycle, Settings, Share, TapButton, TapRecord } from './types.ts';

const CACHE_KEY = 'tapjournal:data';
const OUTBOX_KEY = 'tapjournal:outbox';
const OWNER_KEY = 'tapjournal:owner';
const SETTINGS_KEY = 'tapjournal:settings';

export interface SaveButtonInput {
	id?: string;
	name: string;
	color: ButtonColor;
	resetCycle: ResetCycle;
	parentId: string | null;
	/** Full desired list of direct subcategories; existing ones not listed are deleted. */
	children?: { id?: string; name: string }[];
}

function readJson<T>(key: string, fallback: T): T {
	try {
		const raw = localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as T) : fallback;
	} catch {
		return fallback;
	}
}

/** A new id in the same journal as `near`: a shared group's owner, or the user. */
const newId = (near: string | null = null) => scopeId(near && shareOf(near), crypto.randomUUID());

/**
 * Client-side journal. All changes apply locally first (so taps are instant and
 * work offline), are cached in localStorage, and are queued in an outbox that is
 * flushed to the server in order.
 */
class JournalStore {
	buttons = $state<TapButton[]>([]);
	/** Everything in the user's journal and the groups shared with them, whoever logged it. */
	records = $state<TapRecord[]>([]);
	shares = $state<Share[]>([]);
	settings = $state<Settings>({ weekStartsOn: 0 });
	outbox = $state<Op[]>([]);
	loaded = $state(false);
	online = $state(true);
	syncError = $state<string | null>(null);
	/** Deferred `beforeinstallprompt` event, used to offer "Install app". */
	installPrompt = $state<(Event & { prompt(): Promise<void> }) | null>(null);

	byId = $derived(indexButtons(this.buttons));
	/** The user's own records: what they logged, plus anything left in a group they stopped sharing. */
	mine = $derived(this.records.filter((r) => this.isMe(r.by) || !this.shareFor(r.buttonId)));
	recordsByButton = $derived(Map.groupBy(this.records, (r) => r.buttonId));

	/** Called when the server says the session has ended. */
	onunauthorized = () => {};

	#userId = $state<string | null>(null);
	#flushing = false;
	#syncAgain = false;

	init() {
		this.settings = { ...this.settings, ...readJson<Partial<Settings>>(SETTINGS_KEY, {}) };

		window.addEventListener('beforeinstallprompt', (e) => {
			e.preventDefault();
			this.installPrompt = e as Event & { prompt(): Promise<void> };
		});

		const sync = () => void this.sync();
		window.addEventListener('online', sync);
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') sync();
		});
		setInterval(sync, 60_000);
	}

	/** Loads this device's copy of the user's journal and starts syncing it. */
	open(userId: string) {
		if (this.#userId === userId) return;
		// Never show or upload what another account left on this device.
		const owner = localStorage.getItem(OWNER_KEY);
		if (owner !== null && owner !== userId) this.wipe();
		localStorage.setItem(OWNER_KEY, userId);

		const cached = readJson<Journal & Partial<JournalData>>(CACHE_KEY, { buttons: [], records: [] });
		this.#show({ shares: [], ...cached });
		this.outbox = readJson<Op[]>(OUTBOX_KEY, []);
		this.syncError = null;
		this.#userId = userId;
		this.loaded = true;
		void this.sync();
	}

	/** Stops syncing. Unsent changes stay on the device for when the same user returns. */
	close() {
		this.#userId = null;
		this.loaded = false;
		this.#show({ buttons: [], records: [], shares: [] });
		this.outbox = [];
	}

	/** Removes the journal from this device. */
	wipe() {
		this.close();
		for (const key of [CACHE_KEY, OUTBOX_KEY, OWNER_KEY]) localStorage.removeItem(key);
	}

	#show(data: JournalData) {
		this.buttons = data.buttons;
		this.records = data.records;
		this.shares = data.shares;
	}

	#persist() {
		const data: JournalData = { buttons: this.buttons, records: this.records, shares: this.shares };
		localStorage.setItem(CACHE_KEY, JSON.stringify(data));
		localStorage.setItem(OUTBOX_KEY, JSON.stringify(this.outbox));
	}

	#dispatch(...ops: Op[]) {
		let data: JournalData = { buttons: this.buttons, records: this.records, shares: this.shares };
		for (const op of ops) data = applyOp(data, op);
		this.#show(data);
		this.outbox = [...this.outbox, ...ops];
		this.#persist();
		void this.sync();
	}

	/** Sends queued ops, then pulls the server's copy if nothing is pending. */
	async sync() {
		const userId = this.#userId;
		if (!userId) return;
		if (this.#flushing) {
			this.#syncAgain = true;
			return;
		}
		// The account can change while a request is in flight; its result is then not ours to apply.
		const stale = () => this.#userId !== userId;
		this.#flushing = true;
		try {
			while (this.outbox.length) {
				const op = $state.snapshot(this.outbox[0]);
				const res = await fetch('/api/ops', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(op)
				});
				if (stale()) return;
				// Signed out: keep the op queued until this user signs in again.
				if (res.status === 401) return this.onunauthorized();
				// Any other HTTP response means the server has seen the op; only network
				// failures (thrown above) keep it queued. Rejected ops are dropped and
				// the refresh below reconciles local state with the server.
				if (!res.ok) this.syncError = `Server rejected a change (${res.status})`;
				this.outbox = this.outbox.slice(1);
				this.#persist();
			}
			const res = await fetch('/api/data');
			if (stale()) return;
			if (res.status === 401) return this.onunauthorized();
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as JournalData;
			if (stale()) return;
			this.online = true;
			if (!this.outbox.length) {
				this.#show(data);
				this.#persist();
			}
		} catch {
			this.online = false;
		} finally {
			this.#flushing = false;
			// Something changed meanwhile: another request to sync, or a different user signed in.
			const again = this.#syncAgain || stale();
			this.#syncAgain = false;
			if (again && this.#userId) void this.sync();
		}
		// Ops queued while the refresh was in flight still need sending.
		if (this.online && this.outbox.length) void this.sync();
	}

	// --- shared groups ---

	isMe(userId: string | undefined) {
		return !userId || userId === this.#userId;
	}

	/** The shared group a button is in, if any. */
	shareFor(buttonId: string): Share | undefined {
		const root = pathOf(this.byId, buttonId)[0];
		return root && this.shares.find((s) => s.rootId === root.id);
	}

	/** Who logged a record, for display. */
	personFor(share: Share, r: TapRecord): Person {
		const id = r.by ?? this.#userId ?? '';
		const person = share.people.find((p) => p.id === id) ?? { id, name: 'Former member', owner: false, active: false };
		return this.isMe(id) ? { ...person, name: 'You' } : person;
	}

	/** Only a group's owner can delete its buttons. */
	canDeleteButton(id: string) {
		return !shareOf(id);
	}

	/** People delete what they logged; a group's owner can delete anything in it. */
	canDeleteRecord(r: TapRecord) {
		return !shareOf(r.id) || this.isMe(r.by);
	}

	// --- reminders ---

	dueFor(b: TapButton, now: number): DueStatus | null {
		if (!b.reminder) return null;
		return dueStatus(b.reminder, (this.recordsByButton.get(b.id) ?? []).map((r) => r.timestamp), now);
	}

	/** How many overdue buttons are waiting on the user, at or beneath `id` (default: everywhere). */
	overdueCount(now: number, id?: string): number {
		const ids = id ? descendantIds(this.buttons, id) : null;
		return this.buttons.filter(
			(b) =>
				b.reminder &&
				(!ids || ids.has(b.id)) &&
				(!b.reminder.only || this.isMe(b.reminder.only)) &&
				this.dueFor(b, now)!.late > 0
		).length;
	}

	/** `only` is resolved to the user here, so callers just say whether it is for them alone. */
	setReminder(id: string, reminder: Omit<Reminder, 'only'> | null, onlyMe = false) {
		const button = this.byId.get(id);
		if (!button) return;
		const only = onlyMe ? this.#userId : null;
		this.#dispatch({
			type: 'upsertButtons',
			buttons: [{ ...$state.snapshot(button), reminder: reminder && { ...reminder, only } }]
		});
	}

	// --- records ---

	/** Returns the new record's id. */
	tap(buttonId: string): string {
		return this.addRecord(buttonId, Date.now());
	}

	addRecord(buttonId: string, timestamp: number): string {
		const id = newId(buttonId);
		this.#dispatch({ type: 'upsertRecords', records: [{ id, buttonId, timestamp, by: this.#userId ?? undefined }] });
		return id;
	}

	deleteRecords(ids: string[]) {
		if (ids.length) this.#dispatch({ type: 'deleteRecords', ids });
	}

	clearRecords() {
		this.#dispatch({ type: 'clearRecords' });
	}

	replaceAll(data: Journal) {
		this.#dispatch({ type: 'replaceAll', ...data });
	}

	// --- buttons ---

	saveButton(input: SaveButtonInput): string {
		const existing = input.id ? this.byId.get(input.id) : undefined;
		const id = existing?.id ?? newId(input.parentId);
		const now = Date.now();
		const siblings = childrenOf(this.buttons, input.parentId);
		const button: TapButton = {
			id,
			name: input.name,
			color: input.color,
			resetCycle: input.resetCycle,
			parentId: input.parentId,
			order: existing?.order ?? Math.max(-1, ...siblings.map((b) => b.order)) + 1,
			createdAt: existing?.createdAt ?? now,
			reminder: existing?.reminder ?? null
		};

		const ops: Op[] = [];
		const upserts: TapButton[] = [button];
		if (input.children) {
			const current = childrenOf(this.buttons, id);
			const keep = new Set(input.children.map((c) => c.id).filter(Boolean));
			const removed = current
				.filter((c) => !keep.has(c.id))
				.flatMap((c) => [...descendantIds(this.buttons, c.id)]);
			if (removed.length) ops.push({ type: 'deleteButtons', ids: removed });

			input.children.forEach((c, order) => {
				const prev = c.id ? this.byId.get(c.id) : undefined;
				upserts.push({
					id: prev?.id ?? newId(id),
					name: c.name,
					// Subcategories that matched the parent's colour keep following it.
					color: !prev || prev.color === existing?.color ? input.color : prev.color,
					resetCycle: prev?.resetCycle ?? input.resetCycle,
					parentId: id,
					order,
					createdAt: prev?.createdAt ?? now,
					reminder: prev?.reminder ?? null
				});
			});
		}
		// Groups are opened rather than logged, so a reminder on one could never be cleared.
		if (input.children?.length) button.reminder = null;
		const parent = input.parentId ? this.byId.get(input.parentId) : undefined;
		if (parent?.reminder) upserts.push({ ...$state.snapshot(parent), reminder: null });
		ops.push({ type: 'upsertButtons', buttons: upserts });
		this.#dispatch(...ops);
		return id;
	}

	deleteButton(id: string) {
		this.#dispatch({ type: 'deleteButtons', ids: [...descendantIds(this.buttons, id)] });
	}

	moveButton(id: string, delta: -1 | 1) {
		const b = this.byId.get(id);
		if (!b) return;
		const siblings = childrenOf(this.buttons, b.parentId);
		const from = siblings.findIndex((s) => s.id === id);
		const to = from + delta;
		if (to < 0 || to >= siblings.length) return;
		[siblings[from], siblings[to]] = [siblings[to], siblings[from]];
		const changed = siblings
			.map((s, order) => ({ ...s, order }))
			.filter((s) => this.byId.get(s.id)?.order !== s.order);
		this.#dispatch({ type: 'upsertButtons', buttons: changed });
	}

	// --- settings (per device) ---

	updateSettings(patch: Partial<Settings>) {
		this.settings = { ...this.settings, ...patch };
		localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
	}
}

export const store = new JournalStore();
