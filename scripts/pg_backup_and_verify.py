"""
DYNO 2.0 — Read-Only PostgreSQL Backup & SHA-256 Integrity Verification Tool.

Usage:
  1. Take verified read-only logical backup (staging or production):
       python scripts/pg_backup_and_verify.py backup --dsn-env STAGING_DATABASE_URL --out backups/staging_pre_cutover
  2. Verify backup integrity (recomputes SHA-256 for every table JSON):
       python scripts/pg_backup_and_verify.py verify --dir backups/staging_pre_cutover

Safety:
  - Backup mode opens PostgreSQL with session readonly=True and strict TLS (resolve_pg_ssl_kwargs).
  - Never prints or writes passwords or connection strings into manifest.json or stdout.
  - Backups directory is Git-ignored; never commit production dumps.
"""

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import psycopg2

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from postgres_adapters import resolve_pg_ssl_kwargs  # noqa: E402


def _load_dsn(dsn_env: str) -> str:
    val = os.environ.get(dsn_env, "").strip()
    if val:
        return val
    # Convenience fallback for isolated local staging file ONLY when STAGING_DATABASE_URL requested
    if dsn_env == "STAGING_DATABASE_URL":
        env_file = ROOT / ".env.staging.local"
        if env_file.exists():
            for line in env_file.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line.startswith("STAGING_DATABASE_URL="):
                    return line.split("=", 1)[1].strip()
    raise SystemExit(f"ERROR: Environment variable '{dsn_env}' is not set.")


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def run_backup(dsn_env: str, out_dir: Path):
    dsn = _load_dsn(dsn_env)
    ssl_kwargs = resolve_pg_ssl_kwargs()
    out_dir.mkdir(parents=True, exist_ok=True)

    conn = psycopg2.connect(dsn, connect_timeout=20, **ssl_kwargs)
    conn.set_session(readonly=True, autocommit=True)
    try:
        manifest = {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "sslmode": ssl_kwargs.get("sslmode"),
            "libpq_ssl_in_use": bool(conn.info.ssl_in_use),
            "libpq_ssl_protocol": conn.info.ssl_attribute("protocol"),
            "tables": [],
        }
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT c.relname
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
                ORDER BY c.relname
                """
            )
            table_names = [r[0] for r in cur.fetchall()]

            for tbl in table_names:
                cur.execute(f'SELECT row_to_json(t) FROM public."{tbl}" t')
                rows = [r[0] for r in cur.fetchall()]
                tbl_file = out_dir / f"{tbl}.json"
                tbl_file.write_text(json.dumps(rows, indent=2, default=str), encoding="utf-8")
                manifest["tables"].append(
                    {
                        "table": tbl,
                        "row_count": len(rows),
                        "file": tbl_file.name,
                        "sha256": _sha256_file(tbl_file),
                    }
                )

        manifest_path = out_dir / "manifest.json"
        manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        print(
            f"[BACKUP OK] Exported {len(manifest['tables'])} tables "
            f"({sum(t['row_count'] for t in manifest['tables'])} total rows) -> {out_dir}"
        )
    finally:
        conn.close()


def run_verify(backup_dir: Path):
    manifest_path = backup_dir / "manifest.json"
    if not manifest_path.exists():
        raise SystemExit(f"ERROR: manifest.json not found in {backup_dir}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    errors = []
    for entry in manifest.get("tables", []):
        fpath = backup_dir / entry["file"]
        if not fpath.exists():
            errors.append(f"Missing file: {entry['file']}")
            continue
        actual_hash = _sha256_file(fpath)
        if actual_hash != entry["sha256"]:
            errors.append(f"SHA-256 mismatch on {entry['file']}")
            continue
        rows = json.loads(fpath.read_text(encoding="utf-8"))
        if len(rows) != entry["row_count"]:
            errors.append(f"Row count mismatch on {entry['file']}: expected {entry['row_count']}, got {len(rows)}")
    if errors:
        raise SystemExit("BACKUP VERIFICATION FAILED:\n" + "\n".join(errors))
    print(f"[VERIFY OK] All {len(manifest.get('tables', []))} table files matched SHA-256 checksums & row counts.")


def main():
    parser = argparse.ArgumentParser(description="DYNO 2.0 Read-Only PostgreSQL Backup & Verification")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_bkp = sub.add_parser("backup", help="Take read-only logical JSON backup with SHA-256 manifest")
    p_bkp.add_argument("--dsn-env", required=True, help="Env var holding PostgreSQL DSN (e.g. STAGING_DATABASE_URL)")
    p_bkp.add_argument("--out", required=True, help="Output directory for backup files")

    p_ver = sub.add_parser("verify", help="Verify backup manifest SHA-256 checksums and row counts")
    p_ver.add_argument("--dir", required=True, help="Backup directory containing manifest.json")

    args = parser.parse_args()
    if args.cmd == "backup":
        run_backup(args.dsn_env, Path(args.out))
    elif args.cmd == "verify":
        run_verify(Path(args.dir))


if __name__ == "__main__":
    main()
