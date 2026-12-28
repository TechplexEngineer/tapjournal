import { MONTHS_SHORT, WEEKDAYS_SHORT } from './date.ts';
import type { Reminder } from './types.ts';

/**
 * Due dates, shared by the app and the Worker. A "day" is a whole number of days since
 * 1970-01-01 in the reminder's own time zone, so everyone sees the same due date.
 */

/** Local hour at which reminders are sent. */
export const REMIND_HOUR = 18;
const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
function localParts(t: number, tz: string) {
	let f = formatters.get(tz);
	if (!f) {
		f = new Intl.DateTimeFormat('en-US', {
			timeZone: tz,
			year: 'numeric',
			month: 'numeric',
			day: 'numeric',
			hour: 'numeric',
			hourCycle: 'h23'
		});
		formatters.set(tz, f);
	}
	const parts = Object.fromEntries(f.formatToParts(t).map((p) => [p.type, Number(p.value)]));
	return { day: Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS, hour: parts.hour };
}

export const dayOf = (t: number, tz: string) => localParts(t, tz).day;
export const hourOf = (t: number, tz: string) => localParts(t, tz).hour;

const toDate = (day: number) => new Date(day * DAY_MS);

/** `date` of the month `n` months after the one `day` is in, or that month's last day if it is shorter. */
function inMonth(day: number, n: number, date: number): number {
	const d = toDate(day);
	const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate();
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(date, last)) / DAY_MS;
}

/** First scheduled day after `day` (or on it, if `inclusive`) for a fixed-day reminder. */
function nextFixed(r: Reminder, day: number, inclusive = false): number {
	const start = dayOf(r.start, r.tz);
	const min = inclusive ? day : day + 1;
	if (r.unit === 'month') {
		const offset = inMonth(start, 0, r.day) >= start ? 0 : 1;
		for (let n = offset; ; n += r.every) {
			const at = inMonth(start, n, r.day);
			if (at >= min) return at;
		}
	}
	const first = start + ((r.day - toDate(start).getUTCDay() + 7) % 7);
	const step = 7 * r.every;
	return first + Math.max(0, Math.ceil((min - first) / step)) * step;
}

/** The day it is next due, given when it was done (any order). */
export function nextDue(r: Reminder, done: number[]): number {
	if (r.mode === 'after' || r.unit === 'day') {
		const from = dayOf(done.length ? Math.max(...done) : r.start, r.tz);
		if (r.unit === 'month') return inMonth(from, r.every, toDate(from).getUTCDate());
		return from + r.every * (r.unit === 'week' ? 7 : 1);
	}
	// Doing it late clears everything missed so far. Doing it early, after the
	// previous due day, counts for the upcoming one.
	let due = nextFixed(r, dayOf(r.start, r.tz), true);
	let previous = -Infinity;
	for (const t of done.filter((t) => t >= r.start).sort((a, b) => a - b)) {
		const day = dayOf(t, r.tz);
		if (day <= previous) continue;
		previous = day < due ? due : day;
		due = nextFixed(r, previous);
	}
	return due;
}

export interface DueStatus {
	due: number;
	/** Days past due; negative while it is still ahead. */
	late: number;
}

export function dueStatus(r: Reminder, done: number[], now: number): DueStatus {
	const due = nextDue(r, done);
	return { due, late: dayOf(now, r.tz) - due };
}

export function dueLabel({ due, late }: DueStatus): string {
	if (late > 0) return `${late} day${late === 1 ? '' : 's'} overdue`;
	if (late === 0) return 'Due today';
	if (late === -1) return 'Due tomorrow';
	const d = toDate(due);
	if (late > -7) return `Due ${WEEKDAYS_SHORT[d.getUTCDay()]}`;
	return `Due ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function ordinal(n: number): string {
	const teen = n % 100 >= 11 && n % 100 <= 13;
	return n + (teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'));
}

export function describeReminder(r: Reminder): string {
	const every = r.every === 1 ? `Every ${r.unit}` : `Every ${r.every} ${r.unit}s`;
	if (r.mode === 'after' || r.unit === 'day') return `${every} after it was last done`;
	return `${every} on ${r.unit === 'week' ? WEEKDAYS[r.day] : `the ${ordinal(r.day)}`}`;
}

export function parseReminder(v: unknown): Reminder | null {
	if (typeof v !== 'object' || v === null) return null;
	const r = v as Record<string, unknown>;
	const int = (x: unknown, min: number, max: number) => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
	if (!int(r.every, 1, 365) || !['day', 'week', 'month'].includes(r.unit as string)) return null;
	if (r.mode !== 'after' && r.mode !== 'fixed') return null;
	if (!(r.unit === 'month' ? int(r.day, 1, 31) : int(r.day, 0, 6))) return null;
	if (!int(r.start, 0, 8.64e15) || typeof r.tz !== 'string') return null;
	try {
		localParts(0, r.tz);
	} catch {
		return null; // unknown time zone
	}
	return {
		every: r.every as number,
		unit: r.unit as Reminder['unit'],
		mode: r.mode,
		day: r.day as number,
		start: r.start as number,
		tz: r.tz,
		only: typeof r.only === 'string' && r.only.length <= 64 ? r.only : null,
		nudge: r.nudge === true
	};
}
