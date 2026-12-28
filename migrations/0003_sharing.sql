-- Reminder settings as JSON (see src/lib/reminder.ts); NULL means no reminder.
ALTER TABLE buttons ADD COLUMN reminder TEXT;
-- Who logged it. NULL means the journal's owner (records from before sharing).
ALTER TABLE records ADD COLUMN by_user TEXT;

-- A shared top-level button. Everything beneath it stays in the owner's journal;
-- members get access to that subtree only.
CREATE TABLE shares (
	id TEXT NOT NULL PRIMARY KEY,
	owner_id TEXT NOT NULL,
	button_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	UNIQUE (owner_id, button_id),
	FOREIGN KEY (owner_id, button_id) REFERENCES buttons (user_id, id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Includes the owner. People who leave keep their row (with left_at) so history can still name them.
CREATE TABLE share_members (
	share_id TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
	joined_at INTEGER NOT NULL,
	left_at INTEGER,
	sort_order INTEGER NOT NULL DEFAULT 0,
	notify_due INTEGER NOT NULL DEFAULT 1,
	notify_done INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (share_id, user_id)
);
CREATE INDEX idx_share_members_user ON share_members (user_id);

-- Single-use invite links; only a hash of the token is stored.
CREATE TABLE share_invites (
	token_hash TEXT NOT NULL PRIMARY KEY,
	share_id TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
	expires_at INTEGER NOT NULL
);

CREATE TABLE push_subscriptions (
	endpoint TEXT NOT NULL PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
	p256dh TEXT NOT NULL,
	auth TEXT NOT NULL
);
CREATE INDEX idx_push_subscriptions_user ON push_subscriptions (user_id);

-- What each person was last reminded about. Days are counted from 1970-01-01.
CREATE TABLE reminders_sent (
	owner_id TEXT NOT NULL,
	button_id TEXT NOT NULL,
	user_id TEXT NOT NULL,
	due_day INTEGER,
	sent_day INTEGER,
	snooze_day INTEGER,
	PRIMARY KEY (owner_id, button_id, user_id),
	FOREIGN KEY (owner_id, button_id) REFERENCES buttons (user_id, id) ON DELETE CASCADE ON UPDATE CASCADE
);
