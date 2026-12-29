import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueLabel, dueStatus, nextDue, parseReminder } from './reminder.ts';
import type { Reminder } from './types.ts';

const tz = 'America/New_York';
/** 2 PM New York time (winter). */
const at = (date: string) => Date.parse(`${date}T19:00:00Z`);
const day = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const make = (r: Partial<Reminder>): Reminder => ({
	every: 1,
	unit: 'month',
	mode: 'after',
	day: 1,
	start: at('2026-01-05'),
	tz,
	only: null,
	nudge: true,
	...r
});
const due = (r: Partial<Reminder>, ...done: string[]) => day(nextDue(make(r), done.map(at)));

test('after it was last done', () => {
	assert.equal(due({}), '2026-02-05', 'never done: counts from when it was set');
	assert.equal(due({}, '2026-01-20', '2026-01-10'), '2026-02-20');
	assert.equal(due({}, '2026-01-31'), '2026-02-28', 'short month');
	assert.equal(due({ every: 2, unit: 'week' }, '2026-01-20'), '2026-02-03');
	assert.equal(due({ every: 10, unit: 'day', mode: 'fixed' }, '2026-01-20'), '2026-01-30');
});

test('fixed weekday', () => {
	const sunday = { unit: 'week', mode: 'fixed', day: 0 } as const; // set on Monday the 5th
	assert.equal(due(sunday), '2026-01-11');
	assert.equal(due(sunday, '2026-01-11'), '2026-01-18', 'on the day');
	assert.equal(due(sunday, '2026-01-09'), '2026-01-18', 'early skips the coming one');
	assert.equal(due(sunday, '2026-01-09', '2026-01-10'), '2026-01-18', 'extra early logs do not skip more');
	assert.equal(due(sunday, '2026-01-13'), '2026-01-18', 'late');
	assert.equal(due(sunday, '2026-01-27'), '2026-02-01', 'late by several');
	assert.equal(due(sunday, '2026-01-09', '2026-01-16'), '2026-01-25');
	assert.equal(due({ ...sunday, every: 2 }, '2026-01-11'), '2026-01-25');
	assert.equal(due({ ...sunday, day: 1 }), '2026-01-05', 'can be due the day it is set');
	assert.equal(due(sunday, '2026-01-02'), '2026-01-11', 'done before it was set does not count');
});

test('fixed date', () => {
	const last = { mode: 'fixed', day: 31 } as const;
	assert.equal(due(last), '2026-01-31');
	assert.equal(due(last, '2026-01-31'), '2026-02-28');
	assert.equal(due(last, '2026-01-31', '2026-02-28'), '2026-03-31');
	assert.equal(due({ mode: 'fixed', day: 1 }), '2026-02-01');
	assert.equal(due({ mode: 'fixed', day: 1, every: 3 }, '2026-02-01'), '2026-05-01');
});

test('status uses the time zone of the reminder', () => {
	const r = make({ unit: 'day', every: 1 });
	const done = [at('2026-01-10')];
	assert.equal(dueLabel(dueStatus(r, done, Date.parse('2026-01-11T04:00:00Z'))), 'Due tomorrow'); // still the 10th there
	assert.equal(dueLabel(dueStatus(r, done, at('2026-01-11'))), 'Due today');
	assert.equal(dueLabel(dueStatus(r, done, at('2026-01-12'))), '1 day overdue');
	assert.equal(dueLabel(dueStatus(make({}), done, at('2026-01-12'))), 'Due Feb 10');
});

test('parsing rejects bad input', () => {
	assert.deepEqual(parseReminder(make({})), make({}));
	for (const bad of [{ every: 0 }, { every: 1.5 }, { unit: 'year' }, { day: 0 }, { tz: 'Nowhere/Land' }, { start: NaN }]) {
		assert.equal(parseReminder({ ...make({}), ...bad }), null, JSON.stringify(bad));
	}
});
