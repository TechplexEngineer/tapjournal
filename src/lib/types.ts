export type ResetCycle = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type ColorKey = 'blue' | 'teal' | 'purple' | 'orange' | 'red' | 'pink' | 'green' | 'slate';

/** A preset palette key, or a custom colour as `#rrggbb`. */
export type ButtonColor = ColorKey | `#${string}`;

/**
 * A tap button. Buttons form a tree via `parentId`: a button with children acts
 * as a group (tapping it reveals its subcategories), a button without children
 * logs a record when tapped.
 */
export interface TapButton {
  id: string;
  name: string;
  color: ButtonColor;
  resetCycle: ResetCycle;
  parentId: string | null;
  order: number;
  createdAt: number;
  /** Absent in data saved before reminders existed; the server then leaves the reminder alone. */
  reminder?: Reminder | null;
}

export interface Reminder {
  every: number;
  unit: 'day' | 'week' | 'month';
  /** Counted from when it was last done, or on a fixed `day`. */
  mode: 'after' | 'fixed';
  /** Weekday (0 = Sunday) or day of the month (1-31), used by `fixed`. */
  day: number;
  /** When the schedule was set. */
  start: number;
  tz: string;
  /** Remind only this user; null reminds everyone who has the button. */
  only: string | null;
  /** Repeat daily while overdue. */
  nudge: boolean;
}

export interface Person {
  id: string;
  name: string;
  owner: boolean;
  /** False once they have left; kept so history can still name them. */
  active: boolean;
}

/** A top-level button shared with other people, as seen by the current user. */
export interface Share {
  id: string;
  rootId: string;
  mine: boolean;
  people: Person[];
  notifyDue: boolean;
  notifyDone: boolean;
}

export interface TapRecord {
  id: string;
  buttonId: string;
  timestamp: number;
  /** User who logged it. Set by the server; absent means the current user. */
  by?: string;
}

export interface Settings {
  /** 0 = Sunday, 1 = Monday */
  weekStartsOn: 0 | 1;
}
