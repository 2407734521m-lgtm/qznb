import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
// P1-4 + P1-7（2026-12-20）：验证 20261220120001 迁移在隔离库里可执行，
// 且 public_guest_landing_data() 返回 guest 对象与 maintenance_* 最终状态。
// 最小夹具：只建迁移依赖的表/函数；不连网、不碰生产。
const root = new URL('../', import.meta.url);
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema guest_api_private;
create table public.site_settings(key text primary key, value text);
create table public.board_messages(id uuid primary key default gen_random_uuid(), title text, content text, created_at timestamptz default now(), is_pinned boolean default false, is_admin_msg boolean default false, deleted_at timestamptz, audience text default 'all', expires_at timestamptz);
create function guest_api_private.guest_browse_available() returns boolean language sql stable security definer set search_path = '' as $$ select true $$;
`);
await db.exec(readFileSync(new URL('supabase/migrations/20261220120001_guest_landing_maintenance_effective.sql', root), 'utf8'));
console.log('PASS migration executes');

const landing = async () => (await db.query('select guest_api_private.public_guest_landing_data() as d')).rows[0].d;
const assert = (c, m) => { if (!c) { console.error('FAIL ' + m); process.exit(1); } };

// 默认：无手动、无计划 -> 不维护；guest 对象与旧扁平字段一致；默认文案去旧品牌。
let d = await landing();
assert(d.maintenance_effective === false && d.maintenance_reason === 'off' && d.maintenance === 'false', 'default maintenance off');
assert(d.guest.browse_available === true && d.guest_browse_available === true, 'guest object matches legacy flat field');
assert(d.guest.entry_visible === false && d.site_title === 'Class Memory' && d.home_banner_text === '让分享与连接，自然发生。', 'defaults use current brand copy');
// 手动开 -> manual。
await db.exec(`insert into public.site_settings values ('maintenance','true') on conflict (key) do update set value='true'`);
d = await landing();
assert(d.maintenance_effective === true && d.maintenance_reason === 'manual', 'manual maintenance on');
// 计划窗优先于手动：计划启用但窗外 -> 不维护；窗内 -> scheduled。
await db.exec(`insert into public.site_settings values ('maintenance_schedule', '{"enabled":true,"start_at":"2999-01-01T00:00:00Z","end_at":"2999-01-02T00:00:00Z"}') on conflict (key) do update set value=excluded.value`);
d = await landing();
assert(d.maintenance_effective === false && d.maintenance_reason === 'scheduled' && d.maintenance_start !== null, 'scheduled window outside -> off, reason scheduled');
await db.exec(`update public.site_settings set value='{"enabled":true,"start_at":"2000-01-01T00:00:00Z","end_at":"2999-01-01T00:00:00Z"}' where key='maintenance_schedule'`);
d = await landing();
assert(d.maintenance_effective === true && d.maintenance_reason === 'scheduled', 'scheduled window inside -> on');
// 计划 JSON 非法 -> fail-closed，不抛错。
await db.exec(`update public.site_settings set value='not-json' where key='maintenance_schedule'`);
d = await landing();
assert(d.maintenance_effective === true && d.maintenance_reason === 'manual', 'invalid schedule falls back to manual, no throw');
console.log('PASS guest object + maintenance_effective/reason/start/end');
await db.close();
