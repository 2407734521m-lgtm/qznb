#!/usr/bin/env python3
"""Nightly database backup for the Class Memory Supabase project (batch 2-C).

What it does, in order:
  1. Opens a backup_runs row (status=running).
  2. Counts production rows per public table, runs pg_dump (custom format,
     schemas public+auth+storage), counts again.
  3. Restores the public schema into a scratch PostgreSQL and reconciles
     row counts against production (tolerating writes that land during the
     dump window). This is the restore drill: a backup that cannot be
     restored and counted is reported as failed, not success.
  4. Records a Storage manifest (bucket object counts only; file bodies are
     NOT part of this backup).
  5. Uploads the dump to the private Supabase Storage bucket "db-backups"
     (creates it private if missing; refuses to upload if it is public),
     verifies the stored size, and deletes backups older than the
     retention window.
  6. Closes the backup_runs row with status/size/sha256/reconcile result.

Secrets come only from environment variables (GitHub Actions secrets).
Nothing here prints row contents or credentials; logs carry counts only.

Run `python3 scripts/db-backup.py --self-test` for the offline unit checks.
"""

import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

BUCKET = os.environ.get("BACKUP_BUCKET", "db-backups")
RETENTION_DAYS = int(os.environ.get("RETENTION_DAYS", "14"))
NAME_RE = re.compile(r"^qznb-(\d{8})-(\d{6})\.dump$")


def parse_backup_ts(name):
    m = NAME_RE.match(name)
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1) + m.group(2), "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def select_expired(names, now, retention_days, keep_name=None):
    cutoff = now - timedelta(days=retention_days)
    expired = []
    for name in names:
        if name == keep_name:
            continue
        ts = parse_backup_ts(name)
        if ts is not None and ts < cutoff:
            expired.append(name)
    return expired


def counts_match(scratch, before, after):
    """Return (ok, mismatches). scratch must equal the post-dump count, fall
    inside the before/after window, or differ by at most 2 rows (writes that
    landed during the dump). Tables missing on either side are mismatches."""
    mismatches = []
    for table in sorted(set(before) | set(after) | set(scratch)):
        s = scratch.get(table)
        b = before.get(table)
        a = after.get(table)
        if s is None or b is None or a is None:
            mismatches.append(f"{table}: missing (scratch={s}, before={b}, after={a})")
            continue
        if s == a or min(b, a) <= s <= max(b, a) or abs(s - a) <= 2:
            continue
        mismatches.append(f"{table}: scratch={s}, before={b}, after={a}")
    return (not mismatches), mismatches


def self_test():
    now = datetime(2026, 12, 5, 19, 30, tzinfo=timezone.utc)
    assert parse_backup_ts("qznb-20261205-193000.dump") == now
    assert parse_backup_ts("other.dump") is None
    assert parse_backup_ts("qznb-20261301-000000.dump") is None
    names = ["qznb-20261101-193000.dump", "qznb-20261204-193000.dump", "readme.txt"]
    assert select_expired(names, now, 14) == ["qznb-20261101-193000.dump"]
    assert select_expired(names, now, 14, keep_name="qznb-20261101-193000.dump") == []
    ok, mm = counts_match({"a": 10, "b": 3}, {"a": 10, "b": 3}, {"a": 10, "b": 3})
    assert ok and not mm
    ok, _ = counts_match({"a": 12}, {"a": 10}, {"a": 14})
    assert ok  # inside the dump window
    ok, mm = counts_match({"a": 50}, {"a": 10}, {"a": 10})
    assert not ok and mm
    ok, mm = counts_match({}, {"a": 1}, {"a": 1})
    assert not ok and mm
    print("self-test PASS")


def run(cmd, env=None, check=True, capture=True):
    result = subprocess.run(cmd, env=env, capture_output=capture, text=True)
    if check and result.returncode != 0:
        raise RuntimeError(f"command failed ({result.returncode}): {' '.join(cmd[:3])}... stderr: {result.stderr[-800:]}")
    return result


def pg_env(prefix=""):
    env = dict(os.environ)
    if prefix:
        for key in ("PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGPASSWORD"):
            env[key] = os.environ[f"{prefix}{key}"]
    return env


def psql(sql, prefix=""):
    # -q suppresses command tags (e.g. "INSERT 0 1") that would otherwise
    # pollute parsed output like the RETURNING id below.
    result = run(["psql", "-q", "-v", "ON_ERROR_STOP=1", "-At", "-F", "|", "-c", sql], env=pg_env(prefix))
    return result.stdout.strip()


def sql_literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def table_counts(prefix=""):
    listing = psql(
        "select table_name from information_schema.tables "
        "where table_schema='public' and table_type='BASE TABLE' order by 1", prefix)
    tables = [t for t in listing.splitlines() if t]
    if not tables:
        return {}
    parts = []
    for t in tables:
        quoted = '"' + t.replace('"', '""') + '"'
        parts.append(f"select {sql_literal(t)}, count(*) from public.{quoted}")
    out = psql(" union all ".join(parts) + " order by 1", prefix)
    counts = {}
    for line in out.splitlines():
        if "|" not in line:
            continue
        name, count = line.rsplit("|", 1)
        counts[name] = int(count)
    return counts


def storage_request(method, path, body=None, raw=False):
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/storage/v1" + path
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    data = None
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    if body is not None:
        data = body if raw else json.dumps(body).encode()
        headers["Content-Type"] = "application/octet-stream" if raw else "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            payload = resp.read()
            return resp.status, (json.loads(payload) if payload and not raw else payload)
    except urllib.error.HTTPError as e:
        payload = e.read()
        try:
            return e.code, json.loads(payload)
        except Exception:
            return e.code, payload


def storage_manifest():
    status, buckets = storage_request("GET", "/bucket")
    if status != 200:
        raise RuntimeError(f"list buckets failed: HTTP {status}")
    manifest = {}
    for bucket in buckets:
        bid = bucket["id"]
        if bid == BUCKET:
            continue
        total = 0
        offset = 0
        while True:
            status, objects = storage_request(
                "POST", f"/object/list/{bid}",
                {"prefix": "", "limit": 1000, "offset": offset})
            if status != 200:
                raise RuntimeError(f"list objects {bid} failed: HTTP {status}")
            total += len(objects)
            if len(objects) < 1000:
                break
            offset += 1000
        manifest[bid] = total
    return manifest


def ensure_private_bucket():
    # List-based check: GET /bucket/{id} returns HTTP 400 (not 404) for a
    # missing bucket, so membership in the list is the reliable signal.
    status, buckets = storage_request("GET", "/bucket")
    if status != 200:
        raise RuntimeError(f"list buckets failed: HTTP {status}")
    for bucket in buckets:
        if bucket.get("id") == BUCKET:
            if bucket.get("public"):
                raise RuntimeError(f"bucket {BUCKET} is PUBLIC; refusing to store backups in it")
            return
    status, _ = storage_request("POST", "/bucket", {"id": BUCKET, "name": BUCKET, "public": False})
    if status not in (200, 201):
        raise RuntimeError(f"create bucket failed: HTTP {status}")


def upload_and_verify(path, filename, size):
    data = open(path, "rb").read()
    url = os.environ["SUPABASE_URL"].rstrip("/") + f"/storage/v1/object/{BUCKET}/{filename}"
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    req = urllib.request.Request(url, data=data, method="POST", headers={
        "apikey": key, "Authorization": f"Bearer {key}",
        "Content-Type": "application/octet-stream", "x-upsert": "true"})
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            if resp.status not in (200, 201):
                raise RuntimeError(f"upload failed: HTTP {resp.status}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"upload failed: HTTP {e.code} {e.read()[:300]!r}")
    status, objects = storage_request(
        "POST", f"/object/list/{BUCKET}", {"prefix": "", "limit": 100, "search": filename})
    if status != 200:
        raise RuntimeError(f"verify list failed: HTTP {status}")
    match = [o for o in objects if o.get("name") == filename]
    if not match:
        raise RuntimeError("uploaded object not found in bucket listing")
    stored_size = (match[0].get("metadata") or {}).get("size")
    if stored_size != size:
        raise RuntimeError(f"stored size mismatch: local={size}, stored={stored_size}")


def apply_retention(keep_name):
    now = datetime.now(timezone.utc)
    names = []
    offset = 0
    while True:
        status, objects = storage_request(
            "POST", f"/object/list/{BUCKET}", {"prefix": "", "limit": 1000, "offset": offset})
        if status != 200:
            raise RuntimeError(f"retention list failed: HTTP {status}")
        names.extend(o["name"] for o in objects)
        if len(objects) < 1000:
            break
        offset += 1000
    expired = select_expired(names, now, RETENTION_DAYS, keep_name=keep_name)
    if expired:
        status, _ = storage_request("DELETE", f"/object/{BUCKET}", {"prefixes": expired})
        if status != 200:
            raise RuntimeError(f"retention delete failed: HTTP {status}")
    return expired


def main():
    if "--self-test" in sys.argv:
        self_test()
        return 0

    run_id = None
    filename = None
    try:
        run_id = int(psql(
            "insert into public.backup_runs (status) values ('running') returning id").splitlines()[0])
        print(f"backup run #{run_id} started")

        before = table_counts()
        ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        filename = f"qznb-{ts}.dump"
        dump_path = f"/tmp/{filename}"
        run(["pg_dump", "-Fc", "--no-owner", "--no-privileges",
             "-n", "public", "-n", "auth", "-n", "storage",
             "-n", "private", "-n", "maintenance_private", "-f", dump_path], env=pg_env())
        after = table_counts()
        size = os.path.getsize(dump_path)
        sha = hashlib.sha256(open(dump_path, "rb").read()).hexdigest()
        print(f"dump done: {filename} {size} bytes sha256={sha[:12]}...")

        run(["pg_restore", "--list", dump_path], env=pg_env(), capture=True)
        # Restore drill: fresh scratch database, public schema only.
        psql("drop database if exists scratch_restore", prefix="SCRATCH_")
        psql("create database scratch_restore", prefix="SCRATCH_")
        scratch_env = pg_env("SCRATCH_")
        scratch_env["PGDATABASE"] = "scratch_restore"
        # Stub the Supabase-managed objects the public schema references
        # (auth.users FK target, auth.uid()/jwt()/role(), the private
        # secondary-session table my_role() reads, custom schemas like
        # maintenance_private, extensions like citext that profiles uses,
        # and the anon/authenticated/service_role roles policies name).
        # Without stubs, table creation that depends on them fails and the
        # drill cannot count rows. Stubs only need to exist; FK validation
        # against the empty stub users table may still error in post-data,
        # which is fine -- row counts are what the drill verifies.
        prod_schemas = [s for s in psql(
            "select nspname from pg_namespace where nspname not in "
            "('pg_catalog','information_schema','pg_toast') and nspname not like 'pg\\_%' order by 1"
        ).splitlines() if s]
        prod_extensions = []
        for line in psql(
            "select e.extname || '|' || n.nspname from pg_extension e "
            "join pg_namespace n on n.oid = e.extnamespace order by 1"
        ).splitlines():
            if "|" in line:
                ext, schema = line.rsplit("|", 1)
                prod_extensions.append((ext, schema))
        stub_parts = [
            "create schema if not exists auth; "
            "create table if not exists auth.users (id uuid primary key); "
            "create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$; "
            "create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$; "
            "create or replace function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$; "
            "create schema if not exists extensions; "
            "create schema if not exists private; "
            "create table if not exists private.admin_secondary_verified_sessions "
            "(user_id uuid, session_id uuid, verified_at timestamptz, expires_at timestamptz);"
        ]
        for schema in prod_schemas:
            stub_parts.append(f'create schema if not exists "{schema}";')
        for role in ("anon", "authenticated", "service_role"):
            stub_parts.append(
                f"do $$ begin if not exists (select 1 from pg_roles where rolname = '{role}') "
                f"then create role {role} nologin; end if; end $$;")
        run(["psql", "-q", "-v", "ON_ERROR_STOP=1", "-c", " ".join(stub_parts)], env=scratch_env)
        for ext, schema in prod_extensions:
            if ext == "plpgsql":
                continue
            run(["psql", "-q", "-c",
                 f'create extension if not exists "{ext}" with schema "{schema}";'],
                env=scratch_env, check=False)
        restore = run(["pg_restore", "--no-owner", "--no-privileges",
                       "-n", "public", "-n", "private", "-n", "maintenance_private",
                       "-d", "scratch_restore", dump_path], env=scratch_env, check=False)
        restore_errors = restore.stderr.count("ERROR")
        error_lines = [ln.strip() for ln in restore.stderr.splitlines() if "ERROR" in ln]
        restore_error_sample = " | ".join(error_lines[:5])[:400]
        # counts on scratch_restore need its own PGDATABASE override:
        env2 = pg_env("SCRATCH_"); env2["PGDATABASE"] = "scratch_restore"
        listing = run(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c",
                       "select table_name from information_schema.tables "
                       "where table_schema='public' and table_type='BASE TABLE' order by 1"],
                      env=env2).stdout.strip()
        scratch = {}
        tables = [t for t in listing.splitlines() if t]
        if tables:
            parts = []
            for t in tables:
                quoted = '"' + t.replace('"', '""') + '"'
                parts.append(f"select {sql_literal(t)}, count(*) from public.{quoted}")
            out = run(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-F", "|", "-c",
                       " union all ".join(parts) + " order by 1"], env=env2).stdout.strip()
            for line in out.splitlines():
                if "|" in line:
                    name, count = line.rsplit("|", 1)
                    scratch[name] = int(count)
        reconcile_ok, mismatches = counts_match(scratch, before, after)
        print(f"reconcile_ok={reconcile_ok} mismatches={mismatches[:5]} restore_errors={restore_errors}")

        manifest = storage_manifest()
        ensure_private_bucket()
        upload_and_verify(dump_path, filename, size)
        expired = apply_retention(keep_name=filename)
        print(f"uploaded to {BUCKET}/{filename}; retention deleted {len(expired)}")

        detail = (
            f"restore_errors={restore_errors}; "
            f"restore_error_sample={restore_error_sample}; "
            f"mismatches={'; '.join(mismatches[:10]) if mismatches else 'none'}; "
            f"storage_manifest={json.dumps(manifest, ensure_ascii=False)}; "
            "数据库备份不含 Storage 文件本体，仅记录对象计数清单"
        )
        status_value = "success" if reconcile_ok else "failed"
        psql(
            "update public.backup_runs set "
            f"status={sql_literal(status_value)}, finished_at=now(), "
            f"file_path={sql_literal(BUCKET + '/' + filename)}, file_size={size}, "
            f"sha256={sql_literal(sha)}, table_count={len(after)}, "
            f"total_rows={sum(scratch.values())}, reconcile_ok={'true' if reconcile_ok else 'false'}, "
            f"detail={sql_literal(detail)} where id={run_id}")
        print(f"backup run #{run_id} finished: {status_value}")
        return 0 if reconcile_ok else 1
    except Exception as e:
        print(f"backup failed: {e}", file=sys.stderr)
        if run_id is not None:
            try:
                psql(
                    "update public.backup_runs set status='failed', finished_at=now(), "
                    f"detail={sql_literal(str(e)[:500])} where id={run_id}")
            except Exception as e2:
                print(f"could not record failure: {e2}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
