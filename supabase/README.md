# Public shared prize draw

**The draw is public. Anyone with the project URL and publishable key can
read, change, or erase participants, prizes, and results.** The key is
published in the page; disabling sign-ups does not restrict access. Do not
use this mode for data that must be private or protected from tampering.
Version checks prevent accidental stale writes, not malicious changes.

## Setup

1. In Supabase SQL Editor run `prize-draw.sql` as the database owner, after
   checking its schema and function names do not belong to another app.
2. Run `enable-public-prize-draw.sql` as the database owner. It adds public
   RPCs without changing existing draw data or granting direct table access.
   The earlier organizer-only RPCs and membership list remain in place, but
   do not protect the data while the public RPCs are enabled.
3. Publish `prize-draw-app.html` and `prize-draw-sync.js` together on GitHub
   Pages. The frontend contains only the project's public publishable key.
   Never publish a secret or service-role key.

To disable public access, revoke execution of the three `public_prize_draw_*`
functions from both `anon` and `authenticated` in the SQL Editor. Replace the
frontend with an authenticated version before continuing to use the draw.
Revocation cannot recover data already copied by others.

## Migration and operation

Back up the `prizeDrawSettings` browser localStorage value and any separate
records of results before migrating. The old app stored participants and
prizes locally but did not persist results.

Open the published app in the browser with the saved settings. If no shared
draw exists, choose **Copy browser settings**, or explicitly start an empty
draw. Migration never deletes the browser copy and cannot overwrite an
existing shared draw. If a draw already exists, it loads without changing the
browser's saved settings. Back up remote state before making changes.

The optional party year is shared with the draw; leave it blank to omit it from
the heading. Existing draws without a saved year display no year.
The shared shaking time defaults to five seconds and can be set to a whole
number from 1 to 60 seconds. The winner is revealed after a one-second pause
following the animation.

The shared **Limit each participant to one prize** rule defaults to on,
including for existing draws. It excludes previously drawn participants from
all prizes and redraws, including winners replaced by a redraw. Participants
with matching names and companies (ignoring case and extra spaces) are treated
as the same person. Existing results are not changed, even if they already
contain repeat winners. For older draws, replaced winners were not recorded
and cannot be recovered automatically. Uncheck the rule to allow repeat wins.
Saving unchanged
settings or changing only this rule preserves the current results and
progress; other settings saves reset the shared results after confirmation.
Reload all devices to use the
latest version: older open pages do not enforce this rule consistently, and
the public database does not enforce it against direct writes.

A write requires
the current server version; on a conflict, refresh and reconcile rather than
retrying blindly. Offline edits and failed saves are not automatically saved.
**Reset Draw** in Settings requires confirmation and permanently clears shared
winners, draw history, and progress for everyone while keeping participants,
prizes, and settings. Save or discard settings drafts before resetting. A
version conflict leaves the newer shared draw unchanged.
Remove All changes only the current settings draft; Save & Start confirms and
shares an empty list. A draw cannot start without participants and prizes.
The server validates the basic state shape, not the business meaning of each
entry.

## Synthetic validation

Use a disposable Supabase project and synthetic data; initialization creates
persistent state. Never initialize the production draw just to test it.
Run both SQL files, then use an anonymous client to verify read, initialize,
and save work without sign-in, while direct private-table access fails.
Ensure a second initialization fails without overwriting data. Read the same
version from two clients and save concurrently: exactly one must succeed.
Test browser migration and conflict recovery with synthetic local settings.
These checks do not establish confidentiality: this configuration is public.
