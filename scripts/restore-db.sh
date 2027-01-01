#!/usr/bin/env bash
# scripts/restore-db.sh — guarded AllOTP restore from a GPG-encrypted R2 backup.
#
# Counterpart to scripts/backup-db.sh (same env surface for R2_*/GPG vars —
# see the header of that file and .env.example §"Nightly DB backups").
#
# Pipeline: fetch s3://$R2_BUCKET/$BACKUP_KEY_PREFIX/<object>  →  gpg decrypt
#           →  gunzip  →  pg_restore into $TARGET_DATABASE_URL
#
# GUARDS (this script drops/recreates database objects — it is never careless):
#   - Requires --yes (or CONFIRM_RESTORE=1) to actually restore. Without it the
#     script refuses and does nothing.
#   - --dry-run resolves the target object and prints the full plan, touching
#     nothing (no download, no decrypt, no restore).
#   - pg_restore runs with --clean --if-exists: existing objects with the same
#     names are DROPPED first. Drill into a SCRATCH database, never prod:
#       createdb allotp_restore_drill
#       TARGET_DATABASE_URL="postgres://allotp:***@localhost:5432/allotp_restore_drill" \
#         scripts/restore-db.sh --dry-run     # then --yes once the plan looks right
#   - Drill procedure + verification queries: docs/12 §5c.
#
# Usage:
#   scripts/restore-db.sh --dry-run [OBJECT]
#   scripts/restore-db.sh --yes     [OBJECT]
#   OBJECT defaults to the NEWEST backup; pass a bare artifact name
#   (allotp-db-20261230T031500Z.dump.gpg) or a full key (backups/allotp-db-...).
#
# Required environment:
#   TARGET_DATABASE_URL     restore target (use a scratch DB for drills!)
#   R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET
#   R2_ENDPOINT             optional (default https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com)
#   BACKUP_GPG_RECIPIENT    public-key mode — the matching PRIVATE key must be in
#                           this machine's gpg keyring (decrypt side), OR
#   BACKUP_GPG_PASSPHRASE_FILE  symmetric mode — same file used at backup time
# Optional:
#   BACKUP_KEY_PREFIX       default "backups" (must match backup-db.sh)
#
# VPS dependencies: gnupg + postgresql-client (pg_restore) + awscli v2 or rclone
# — install snippet at the top of scripts/backup-db.sh.
set -euo pipefail
umask 077

log() { printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
usage: scripts/restore-db.sh (--dry-run | --yes) [OBJECT]

  --dry-run   resolve target object, print the plan; changes nothing
  --yes       perform the restore (or set CONFIRM_RESTORE=1)
  OBJECT      backup artifact name (default: newest under the key prefix)

Env: TARGET_DATABASE_URL + R2_* + one GPG key source — see file header.
EOF
}

# --- args --------------------------------------------------------------------
DRY=0; CONFIRM=0; OBJECT=""; POSITIONS=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --yes)     CONFIRM=1 ;;
    -h|--help) usage; exit 0 ;;
    -*)        usage >&2; die "unknown flag: $arg" ;;
    *)
      POSITIONS=$((POSITIONS + 1))
      [ "$POSITIONS" -gt 1 ] && { usage >&2; die "too many arguments — OBJECT takes at most one value"; }
      OBJECT="$arg"
      ;;
  esac
done

if [ "$DRY" -eq 1 ] && [ "$CONFIRM" -eq 1 ]; then
  die "--dry-run and --yes are mutually exclusive"
fi
if [ "$DRY" -eq 0 ] && [ "$CONFIRM" -eq 0 ] && [ "${CONFIRM_RESTORE:-}" != "1" ]; then
  cat >&2 <<EOF
Refusing to restore without explicit confirmation — nothing was done.
  scripts/restore-db.sh --dry-run [OBJECT]   # list the plan first
  scripts/restore-db.sh --yes     [OBJECT]   # or CONFIRM_RESTORE=1
OBJECT defaults to the newest backup (e.g. allotp-db-20261230T031500Z.dump.gpg).
EOF
  exit 1
fi

# --- tool checks ---------------------------------------------------------------
MISSING=""
command -v gpg        >/dev/null 2>&1 || MISSING="$MISSING gpg"
command -v pg_restore >/dev/null 2>&1 || MISSING="$MISSING pg_restore"
if [ -n "$MISSING" ]; then
  die "missing required tool(s):$MISSING — install snippet at the top of scripts/backup-db.sh"
fi
S3_CLIENT=""
if command -v aws    >/dev/null 2>&1; then S3_CLIENT="aws"
elif command -v rclone >/dev/null 2>&1; then S3_CLIENT="rclone"
else die "no S3 client on PATH — install awscli v2 (preferred) or rclone (snippet at the top of scripts/backup-db.sh)"
fi

# --- env validation -------------------------------------------------------------
require_env() { [ -n "${!1:-}" ] || die "missing required env var $1 — ${2:-see the header of scripts/backup-db.sh}"; }

require_env TARGET_DATABASE_URL "restore target, e.g. postgres://allotp:***@localhost:5432/allotp_restore_drill (SCRATCH db for drills)"
require_env R2_ACCOUNT_ID       "Cloudflare dashboard → Account ID"
require_env R2_ACCESS_KEY_ID    "R2 API token access key"
require_env R2_SECRET_ACCESS_KEY "R2 API token secret"
require_env R2_BUCKET           "bucket, e.g. allotp-backups"
R2_ENDPOINT="${R2_ENDPOINT:-https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com}"

BACKUP_KEY_PREFIX="${BACKUP_KEY_PREFIX:-backups}"
case "$BACKUP_KEY_PREFIX" in
  ''|*[!A-Za-z0-9._/-]*) die "BACKUP_KEY_PREFIX must be non-empty, chars [A-Za-z0-9._/-] only" ;;
esac

GPG_MODE=""
if [ -n "${BACKUP_GPG_RECIPIENT:-}" ] && [ -n "${BACKUP_GPG_PASSPHRASE_FILE:-}" ]; then
  die "set EITHER BACKUP_GPG_RECIPIENT (public-key) OR BACKUP_GPG_PASSPHRASE_FILE (symmetric), not both"
elif [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  GPG_MODE="public-key"
elif [ -n "${BACKUP_GPG_PASSPHRASE_FILE:-}" ]; then
  GPG_MODE="symmetric"
  [ -f "$BACKUP_GPG_PASSPHRASE_FILE" ] && [ -r "$BACKUP_GPG_PASSPHRASE_FILE" ] \
    || die "BACKUP_GPG_PASSPHRASE_FILE=$BACKUP_GPG_PASSPHRASE_FILE is not a readable file"
else
  die "no GPG key source — set BACKUP_GPG_RECIPIENT (private key in keyring) or BACKUP_GPG_PASSPHRASE_FILE (symmetric)"
fi

mask_url() { printf '%s' "$1" | sed -E 's#^([a-zA-Z][a-zA-Z0-9+.-]*)://[^/@]*@#\1://***@#'; }

# P2-7 (mistake-hunt): rclone does NOT materialize a remote from --s3-*
# flags — `s3:bucket` resolves against a config section named "s3", and
# without one every call dies with "didn't find section in config file".
# Write a throwaway [s3] section (umask 077; the cleanup trap removes it —
# list_backup_keys runs BEFORE $WORKDIR exists, hence its own temp dir)
# and point RCLONE_CONFIG at it.
RCLONE_CONF_DIR=""
if [ "$S3_CLIENT" = "rclone" ]; then
  RCLONE_CONF_DIR="$(mktemp -d "${TMPDIR:-/tmp}/allotp-restore-conf.XXXXXXXXXX")"
  RCLONE_CONF="$RCLONE_CONF_DIR/rclone.conf"
  cat > "$RCLONE_CONF" <<EOF
[s3]
type = s3
provider = Cloudflare
access_key_id = $R2_ACCESS_KEY_ID
secret_access_key = $R2_SECRET_ACCESS_KEY
endpoint = $R2_ENDPOINT
EOF
  chmod 600 "$RCLONE_CONF"
  export RCLONE_CONFIG="$RCLONE_CONF"
fi

list_backup_keys() {
  if [ "$S3_CLIENT" = "aws" ]; then
    AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
    AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
    AWS_DEFAULT_REGION=auto \
      aws s3 ls "s3://$R2_BUCKET/$BACKUP_KEY_PREFIX/" \
        --endpoint-url "$R2_ENDPOINT" 2>/dev/null | awk '{print $NF}'
  else
    # P2-7: remote syntax is `s3:bucket` (one colon) — `s3://` was wrong.
    rclone lsf "s3:$R2_BUCKET/$BACKUP_KEY_PREFIX/" 2>/dev/null \
      | sed "s#^#${BACKUP_KEY_PREFIX}/#"
  fi
}

# --- resolve target object -------------------------------------------------------
log "restore start: s3-client=$S3_CLIENT gpg=$GPG_MODE target=$(mask_url "$TARGET_DATABASE_URL")"

if [ -z "$OBJECT" ]; then
  log "no OBJECT given — resolving newest under s3://$R2_BUCKET/$BACKUP_KEY_PREFIX/ …"
  OBJECT="$(list_backup_keys \
    | grep -E "^${BACKUP_KEY_PREFIX}/allotp-db-[0-9]{8}T[0-9]{6}Z\.dump\.gpg$" \
    | sort | tail -1 || true)"
  [ -n "$OBJECT" ] || die "no backups found under prefix '$BACKUP_KEY_PREFIX/' — is R2_BUCKET/BACKUP_KEY_PREFIX right?"
else
  case "$OBJECT" in
    */*) : ;;                                   # full key given — use as-is
    *)   OBJECT="${BACKUP_KEY_PREFIX}/${OBJECT}" ;;  # bare artifact name
  esac
fi
log "target object: s3://$R2_BUCKET/$OBJECT"

if [ "$DRY" -eq 1 ]; then
  log "dry-run plan (nothing downloaded, decrypted, or restored):"
  log "  1. fetch   s3://$R2_BUCKET/$OBJECT  → temp dir   (via $S3_CLIENT)"
  log "  2. decrypt gpg ($GPG_MODE) → gunzip → custom-format dump"
  log "  3. verify  pg_restore --list (archive integrity + object count)"
  log "  4. restore pg_restore --no-owner --no-acl --clean --if-exists --dbname $(mask_url "$TARGET_DATABASE_URL")"
  log "  NOTE: --clean DROPS existing objects with matching names — scratch DB only."
  log "dry-run OK — re-run with --yes to execute."
  exit 0
fi

# --- temp workspace (removed on ANY exit) ---------------------------------------
WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/allotp-restore.XXXXXXXXXX")"
cleanup() { rm -rf "$WORKDIR" ${RCLONE_CONF_DIR:+"$RCLONE_CONF_DIR"}; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# --- 1. fetch -------------------------------------------------------------------
ENC="$WORKDIR/backup.gpg"
if [ "$S3_CLIENT" = "aws" ]; then
  AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
  AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
  AWS_DEFAULT_REGION=auto \
    aws s3 cp "s3://$R2_BUCKET/$OBJECT" "$ENC" \
      --endpoint-url "$R2_ENDPOINT" --only-show-errors \
    || die "download failed — check object name / R2 token permissions"
else
  rclone copyto "s3:$R2_BUCKET/$OBJECT" "$ENC" --quiet \
    || die "download failed — check object name / R2 token permissions"
fi
[ -s "$ENC" ] || die "downloaded object is empty — aborting"
log "fetched: $(wc -c < "$ENC" | tr -d ' ') bytes"

# --- 2. decrypt + decompress ------------------------------------------------------
GZ="$WORKDIR/dump.fc.gz"
if [ "$GPG_MODE" = "public-key" ]; then
  gpg --batch --yes --quiet --output "$GZ" --decrypt "$ENC" \
    || die "gpg decrypt failed — is the matching PRIVATE key in this keyring?"
else
  gpg --batch --yes --quiet --pinentry-mode loopback \
      --passphrase-file "$BACKUP_GPG_PASSPHRASE_FILE" \
      --output "$GZ" --decrypt "$ENC" \
    || die "gpg decrypt failed — wrong passphrase file?"
fi
DUMP="$WORKDIR/dump.fc"
gunzip --quiet "$GZ"
[ -s "$DUMP" ] || die "decrypted archive is empty — aborting"
log "decrypted+decompressed: $(wc -c < "$DUMP" | tr -d ' ') bytes"

# --- 3. archive sanity check -------------------------------------------------------
OBJECTS="$(pg_restore --list "$DUMP" | grep -c '^[0-9]' || true)"
log "archive OK — $OBJECTS TOC entr$( [ "$OBJECTS" = "1" ] && echo y || echo ies)"

# --- 4. restore --------------------------------------------------------------------
log "WARNING: --clean --if-exists will DROP existing objects with matching names in $(mask_url "$TARGET_DATABASE_URL")"
pg_restore --no-owner --no-acl --clean --if-exists --no-password \
  --dbname "$TARGET_DATABASE_URL" "$DUMP" \
  || die "pg_restore reported errors — inspect output above (partial restore possible; re-drill from scratch if needed)"
log "restore COMPLETE in ${SECONDS}s — verify counts (docs/12 §5c drill), then drop the scratch DB."