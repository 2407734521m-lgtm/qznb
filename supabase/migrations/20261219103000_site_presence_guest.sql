-- Guest (unauthenticated) Presence on a separate topic, `site-presence-guest`.
-- Counts unlogged visitors separately from the logged-in `site-presence`
-- channel; the guest payload is `{ online: true }` only — no account IDs,
-- names, emails, devices or profile rows.
--
-- Safety scope (review before applying):
-- - anon may only INSERT presence messages on exactly this topic, and only on
--   a private channel. anon gets NO select grant here, cannot read any
--   presence state, cannot touch the logged-in `site-presence` topic, and
--   cannot insert broadcast / postgres_changes messages (extension check).
-- - admins (admin / super_admin, authenticated non-anonymous) may only SELECT
--   this topic to count it. SELECT is not granted to anon or to non-admins.
-- - No table, function or existing policy is changed; the logged-in channel
--   and `admin_presence_summary()` are untouched.
-- Rollback: drop policy site_presence_guest_anon_track on realtime.messages;
-- drop policy site_presence_guest_admin_read on realtime.messages.
-- After rollback the guest count in admin degrades to "—"; logged-in
-- presence keeps working.

create policy site_presence_guest_anon_track
on realtime.messages
for insert
to anon
with check (
  (select realtime.topic()) = 'site-presence-guest'
  and realtime.messages.extension = 'presence'
  and realtime.messages.private is true
);

create policy site_presence_guest_admin_read
on realtime.messages
for select
to authenticated
using (
  (select realtime.topic()) = 'site-presence-guest'
  and realtime.messages.extension = 'presence'
  and (select auth.uid()) is not null
  and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') <> 'true'
  and coalesce((select public.my_role()), '') in ('admin', 'super_admin')
);
