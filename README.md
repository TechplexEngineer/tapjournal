# Tap Journal

A one-tap life logger (inspired by the Android app Tap Diary) with **optional hierarchy**: any button can have
user-configured subcategories. Tap _Bathroom_ to log it immediately, or tap _New toothbrush_ to choose
_At home_ / _Travel bag_. Stats for a group roll up all of its subcategories, with a per-subcategory breakdown.

Built as an installable, offline-capable **PWA** with **SvelteKit 3**, **Bootstrap 5**, running on
**Cloudflare Workers** with **D1**.

## How it works

- `src/lib/store.svelte.ts` — client store. Every change is an _op_ (`src/lib/ops.ts`) applied locally first,
  cached in `localStorage`, and queued in an outbox that is POSTed to `/api/ops` in order. Taps are instant and
  work offline; the queue flushes when the connection returns.
- `src/routes/api/` — `GET /api/data` returns the whole journal; `POST /api/ops` applies one op to D1 in a
  single transaction (`src/lib/server/db.ts`). Ops are idempotent (client-generated UUIDs + upserts).
- `src/service-worker/` — caches the app shell and build assets so the app opens without a network.
- `migrations/` — D1 schema. Buttons form a tree via `parent_id`; records reference the button tapped.
- `src/hooks.server.ts`, `src/lib/server/auth.ts` — accounts, using [Better Auth](https://better-auth.com) with
  its tables in D1. Every journal API call needs a session, and every query is scoped to that user.
- `src/lib/auth.svelte.ts` — who is signed in, remembered on the device so the app opens offline. If a session
  expires, unsent changes stay queued until the same user signs in again; signing out clears the device.
- `src/lib/reminder.ts` — due dates, used by both the app and the Worker. `src/lib/server/reminders.ts` sends the
  notifications from a half-hourly cron trigger, which `vite.config.ts` adds to the generated Worker.
- Date maths (streaks, reset cycles, week start) runs on the client so it uses the device's time zone.

## Develop

```sh
npm install
cp .dev.vars.example .dev.vars   # then set BETTER_AUTH_SECRET
npm run db:migrate:local   # create the local D1 database (.wrangler/state)
npm run dev                # Vite dev server; D1 is emulated locally
```

`npm test` runs the due-date tests; `npm run check` type-checks; `npm run build && npm run preview` runs the production Worker locally.
Emails aren't really sent locally: `npm run dev` prints their links in the terminal.

## Accounts

People can sign up with an email and password (the address must be confirmed) or just ask for an emailed sign-in
link. Once signed in, they can add passkeys and set or change a password under _Settings → Account_. Anyone with
the URL can create an account, but each account only sees its own journal and the groups
shared with it.

Passkeys belong to the hostname they were created on, so one made on `tap.blakebourque.com` won't work on the
`workers.dev` address.

## Shared groups and reminders

A top-level group can be shared from its page, using single-use invite links. Its buttons and records stay in the
owner's journal; members read and change them through ids prefixed with the share (`src/lib/share-id.ts`), and
`src/lib/server/db.ts` checks what they may do:

| | Members | Owner |
| --- | --- | --- |
| Log, add and edit buttons, set reminders | ✓ | ✓ |
| Delete records | their own | any |
| Delete buttons, invite or remove people, stop sharing | | ✓ |

Any button can have a reminder, shared or not. It is due either a set time after it was last done, or on a fixed
weekday or date (where doing it early counts for the next one). Notifications go out at 6 PM in the time zone of
whoever set the reminder, to each device where they were turned on. iPhones and iPads need the app on the Home Screen
for that.

## Deploy

```sh
npx wrangler login
npx wrangler d1 create tapjournal            # copy the database_id into wrangler.jsonc
npx wrangler secret put BETTER_AUTH_SECRET   # paste the output of: openssl rand -base64 32
npx wrangler secret put BREVO_API_KEY        # from Brevo: SMTP & API → API keys
npm run vapid                                # generates keys for push notifications…
npx wrangler secret put VAPID_KEYS           # …paste its output here
npm run db:migrate:remote
npm run deploy
```

If the Worker deploys automatically from a branch, do every step but the last **before** merging; the automatic
deploy doesn't run migrations.

Emails are sent through [Brevo](https://www.brevo.com) from `EMAIL_FROM` in `wrangler.jsonc`, whose domain must be
authenticated in Brevo. Without working email nobody can confirm an address, so set that up first. Changing `BETTER_AUTH_SECRET` later
signs everyone out.

Changing `VAPID_KEYS` later means everyone has to turn notifications off and on again.

### Claiming data from before accounts

`0002_auth.sql` replaces the journal tables, so deploy straight after running it: the previous version can't save to
the new tables. Existing buttons and records are kept but belong to nobody. Sign up in the deployed app, then hand
them to your account (records follow their buttons):

```sh
npx wrangler d1 execute tapjournal --remote --command \
  "UPDATE buttons SET user_id = (SELECT id FROM user WHERE email = 'you@example.com') WHERE user_id = 'legacy'"
```
