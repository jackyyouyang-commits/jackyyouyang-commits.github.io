# Shared prize draw: manual setup

This is a manual SQL setup for `https://uawjpdaaxewssdtfnadj.supabase.co`.
It has **not been deployed or verified** against that project. The updated
prize-draw page and `prize-draw-sync.js` must also be published together on
GitHub Pages.

## Project setup

1. In the Supabase dashboard, select the intended project, open **SQL Editor**,
   check that the `prize_draw_private` schema and the three `prize_draw_*`
   public functions are not already used by another application, then run all
   of `prize-draw.sql` as the database owner. The transaction is
   rerunnable and preserves existing draw data and memberships. The private
   tables deny client access; only the three authenticated RPCs expose data.
2. Disable public sign-ups in Authentication settings, or use invitation-only
   accounts. Anonymous Auth users are not authorized. A regular Auth account
   is not an organizer automatically: invite/create each known user, obtain
   their UUID from Authentication > Users, and explicitly provision them in
   the SQL Editor:

   ```sql
   insert into prize_draw_private.organizers (user_id)
   values ('00000000-0000-0000-0000-000000000000'::uuid)
   on conflict (user_id) do nothing;
   ```

   Replace the placeholder with the known user's UUID. To revoke access,
   delete that UUID from `prize_draw_private.organizers` in the SQL Editor.
   Never grant client access to the membership table.
3. In Authentication > URL Configuration, set the Site URL to the actual
   GitHub Pages site, e.g. `https://jackyyouyang-commits.github.io/`, and add
   the exact deployed prize-draw page URL (for example
   `https://jackyyouyang-commits.github.io/prize-draw-app.html`) to Redirect
   URLs. Adjust both if the actual deployment uses another origin or path.
4. Obtain the project's **publishable** key (or legacy **anon** key) from the
   dashboard. Enter it in the shared frontend's
   per-browser setup field; it is not a hardcoded source variable. Use the
   project URL above. Never put a service-role or secret key in the browser,
   source files, or GitHub Pages.

## Starting and using the draw

Before starting, back up any data you need: save a copy of the browser's
`prizeDrawSettings` localStorage value and any separate records of results,
and export/back up the remote document using an appropriately secured
administrative backup. Keep backups private. The old page stored participants
and prizes locally but historically did **not** persist draw results; those
results cannot be recovered from that local setting.

Once the updated frontend is deployed, sign in as a
provisioned organizer. If the remote draw is empty, explicitly choose either
to migrate this browser's saved participants and prizes, or to create an empty
shared draw. Migration is initialize-only: its initial `drawnPrizes` is `[]`
and `currentDrawIndex` is `0`. If the remote draw already exists, keep local
data untouched; never copy it automatically or overwrite the remote draw.
Initialization is atomic, so a concurrent initializer must reload rather than
overwrite the winner.

All organizers share the same document. `prize_draw_read()` returns zero rows
when empty; initialize creates version 1 only once. Save requires the last
read version and increments it atomically; on conflict or missing state, reload
and reconcile instead of blindly retrying. State must be an object with array
fields `participants`, `prizes`, and `drawnPrizes`, and a nonnegative 32-bit
integer `currentDrawIndex`. The server validates only this basic shape, not
the business meaning of array entries.

Authentication sessions can expire, be revoked, or fail to refresh; a save
may therefore fail. Sign in again, reload the current remote version, and
reconcile unsaved changes. Do not assume offline edits or expired sessions
will be saved. Data already downloaded to an organizer's browser cannot be
remotely erased by revoking access.

## Synthetic checks before real use

Use a **disposable test project** with the same SQL and synthetic accounts and
data; initializing creates persistent state and this script never resets it.
Do not use real participant data. Exercise the RPCs using actual signed-in
client sessions, not the privileged SQL Editor:

* With no session and with a signed-in non-organizer, verify read, initialize,
  and save fail; direct table access and attempts to add membership must fail.
  Also verify an anonymous Auth session is denied.
* Provision two test organizers. Verify an initial read returns zero rows,
  initialize with `{"participants":[],"prizes":[],"drawnPrizes":[],"currentDrawIndex":0}`
  returns version 1, and a second initialization fails without changing state.
  Invalid shapes and invalid expected versions must fail.
* In two independent organizer sessions, read the same version, then issue
  saves with different synthetic states and that same expected version
  concurrently. Exactly one must succeed; the other must report a conflict.
  Reload in both sessions and verify the winning state and incremented version.
* Re-run the SQL and verify membership and state remain intact. Remove a test
  membership and verify that user's next RPC is denied.
