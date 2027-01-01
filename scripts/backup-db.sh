#!/usr/bin/env bash
# scripts/backup-db.sh — AllOTP nightly Postgres backup: pg_dump → gzip → GPG → Cloudflare R2.
#
# Locked decisions (docs/03-infrastructure.md §Backups):
#   - GPG encryption (NOT age). Exactly one key source:
#       BACKUP_GPG_RECIPIENT        → public-key encrypt (private key stays off the VPS)
#       BACKUP_GPG_PASSPHRASE_FILE  → symmetric encrypt (file holds the passphrase, chmod 600)
#   - Offsite target = Cloudflare R2 (S3-compatible), retention BACKUP_RETENTION_DAYS (default 14).
#   - R2 egress is $0 → restore drills are free (docs/12 §5c/§6).
#
# Pipeline:  pg_dump -Fc $DATABASE_URL  →  gzip  →  gpg  →  s3://$R2_BUCKET/$BACKUP_KEY_PREFIX/
# Artifact:  allotp-db-<UTC stamp>.dump.gpg   (gzipped custom-format dump, GPG-encrypted)
#
# VPS dependencies (Ubuntu/Debian) — install snippet:
#   sudo apt-get install -y postgresql-client gnupg gzip
#   # S3 client: awscli v2 PREFERRED (script falls back to rclone):
#   curl -fsSL https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip -o /tmp/awscliv2.zip
#   unzip -q /tmp/awscliv2.zip -d /tmp && sudo /tmp/aws/install
#   rm -rf /tmp/aws /tmp/awscliv2.zip
#   # ...or the rclone fallback instead of awscli:
#   sudo apt-get install -y rclone
#   # macOS local drills: brew install libpq gnupg && export PATH="$(brew --prefix)/opt/libpq/bin:$PATH"
#
# Required environment (upload mode):
#   DATABASE_URL                 e.g. postgres://allotp:***@db:5432/allotp
#   R2_ACCOUNT_ID                Cloudflare dashboard → Account ID (right sidebar)
#   R2_ACCESS_KEY_ID             R2 → Manage R2 API Tokens → "Object Read & Write",
#   R2_SECRET_ACCESS_KEY           scoped to the backup bucket only
#   R2_BUCKET                    e.g. allotp-backups (dedicate it to this script)
#   plus ONE of:
#   BACKUP_GPG_RECIPIENT         GPG fingerprint or uid of the PUBLIC key
#   BACKUP_GPG_PASSPHRASE_FILE   path to a chmod-600 file holding the symmetric passphrase
#                                (keep the passphrase in 1Password as well)
# Optional:
#   R2_ENDPOINT                  default https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com
#   BACKUP_RETENTION_DAYS        default 14 (older objects pruned after a successful upload)
#   BACKUP_KEY_PREFIX            default "backups" (object-key prefix inside the bucket)
#   BACKUP_LOCAL_DIR             default ./backups (only used by --local-only/--dry-run)
#
# Modes:
#   scripts/backup-db.sh               nightly run: dump → encrypt → upload → prune
#   scripts/backup-db.sh --local-only  dump → encrypt into BACKUP_LOCAL_DIR; no upload,
#                                      no prune (R2 vars not required)
#   scripts/backup-db.sh --dry-run     like --local-only, but also logs the upload/prune
#                                      plan without touching R2
#
# Nightly cron (env from a root-owned file — never from shell history; cron's PATH
# is minimal, so prepend /usr/local/bin if aws/rclone/gpg live there):
#   sudo install -m 600 /dev/null /etc/allotp/backup.env    # fill in the vars above
#   # crontab -e:
#   15 3 * * * PATH=/usr/local/bin:/usr/bin:/bin; set -a; . /etc/allotp/backup.env; set +a; \
#     /opt/allotp/scripts/backup-db.sh >> /var/log/allotp-backup.log 2>&1
#
# Restore: scripts/restore-db.sh — drill procedure in docs/12 §5c.
# Hygiene: the plaintext dump + gzip intermediates live in a mktemp dir that is
# removed on exit; only the GPG-encrypted artifact survives (in R2, or in
# BACKUP_LOCAL_DIR for --local-only/--dry-run). No secret is ever echoed.
set -euo pipefail
umask 077

# --- logging helpers (stdout for cron redirection; errors to stderr) ---------
log() { printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
usage: scripts/backup-db.sh [--local-only | --dry-run]

  (no flag)     pg_dump $DATABASE_URL → gzip → GPG → upload to R2 → prune old objects
  --local-only  dump → encrypt into BACKUP_LOCAL_DIR (default ./backups); no R2 access
  --dry-run     same as --local-only, plus logs the upload/prune plan (no R2 access)

Env: see the header of this file (DATABASE_URL, R2_*, BACKUP_GPG_*, ...).
EOF
}

# --- args --------------------------------------------------------------------
MODE="upload"
for arg in "$@"; do
  case "$arg" in
    --dry-run)    MODE="dry-run" ;;
    --local-only) MODE="local" ;;
    -h|--help)    usage; exit 0 ;;
    *)            usage >&2; die "unknown argument: $arg" ;;
  esac
done

# --- tool checks (never echo secrets; command -v only) ------------------------
MISSING=""
command -v gpg     >/dev/null 2>&1 || MISSING="$MISSING gpg"
command -v pg_dump >/dev/null 2>&1 || MISSING="$MISSING pg_dump"
if [ -n "$MISSING" ]; then
  die "missing required tool(s):$MISSING — install snippet at the top of scripts/backup-db.sh"
fi

S3_CLIENT=""
if command -v aws    >/dev/null 2>&1; then S3_CLIENT="aws"
elif command -v rclone >/dev/null 2>&1; then S3_CLIENT="rclone"
fi
if [ "$MODE" = "upload" ]; then
  [ -n "$S3_CLIENT" ] || die "no S3 client on PATH — install awscli v2 (preferred) or rclone (snippet at the top of this file)"
else
  [ -n "$S3_CLIENT" ] || log "WARN: no aws/rclone on PATH — fine for $MODE mode (no upload), needed for nightly uploads"
fi

# --- env validation -----------------------------------------------------------
require_env() { # name hint
  [ -n "${!1:-}" ] || die "missing required env var $1 — $2"
}

require_env DATABASE_URL "connection string, e.g. postgres://allotp:***@db:5432/allotp"

# GPG key source: exactly one of recipient / passphrase file
GPG_MODE=""
if [ -n "${BACKUP_GPG_RECIPIENT:-}" ] && [ -n "${BACKUP_GPG_PASSPHRASE_FILE:-}" ]; then
  die "set EITHER BACKUP_GPG_RECIPIENT (public-key) OR BACKUP_GPG_PASSPHRASE_FILE (symmetric), not both"
elif [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  GPG_MODE="public-key"
elif [ -n "${BACKUP_GPG_PASSPHRASE_FILE:-}" ]; then
  GPG_MODE="symmetric"
  [ -f "$BACKUP_GPG_PASSPHRASE_FILE" ] && [ -r "$BACKUP_GPG_PASSPHRASE_FILE" ] \
    || die "BACKUP_GPG_PASSPHRASE_FILE=$BACKUP_GPG_PASSPHRASE_FILE is not a readable file"
  # warn (don't fail) if the passphrase file is group/world readable
  _perm="$(stat -f '%Lp' "$BACKUP_GPG_PASSPHRASE_FILE" 2>/dev/null || stat -c '%a' "$BACKUP_GPG_PASSPHRASE_FILE" 2>/dev/null || echo '')"
  case "$_perm" in
    ''|*[!0-9]*) ;;  # unknown → skip the check
    *) [ $(( 0$_perm & 077 )) -ne 0 ] \
       && log "WARN: $BACKUP_GPG_PASSPHRASE_FILE permissions are $_perm — chmod 600 recommended" ;;
  esac
else
  die "no GPG key source — set BACKUP_GPG_RECIPIENT (public-key) or BACKUP_GPG_PASSPHRASE_FILE (symmetric); see .env.example §'Nightly DB backups'"
fi

BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
case "$BACKUP_RETENTION_DAYS" in
  ''|*[!0-9]*) die "BACKUP_RETENTION_DAYS must be a positive integer (got: '$BACKUP_RETENTION_DAYS')" ;;
esac
[ "$BACKUP_RETENTION_DAYS" -gt 0 ] || die "BACKUP_RETENTION_DAYS must be > 0"

BACKUP_KEY_PREFIX="${BACKUP_KEY_PREFIX:-backups}"
case "$BACKUP_KEY_PREFIX" in
  ''|*[!A-Za-z0-9._/-]*) die "BACKUP_KEY_PREFIX must be non-empty, chars [A-Za-z0-9._/-] only" ;;
esac

STAMP="$(date -u '+%Y%m%dT%H%M%SZ')"
ARTIFACT="allotp-db-${STAMP}.dump.gpg"
KEY="${BACKUP_KEY_PREFIX}/${ARTIFACT}"

# R2 vars are only required when we actually touch R2
if [ "$MODE" = "upload" ]; then
  require_env R2_ACCOUNT_ID       "Cloudflare dashboard → Account ID"
  require_env R2_ACCESS_KEY_ID    "R2 API token access key (Object Read & Write)"
  require_env R2_SECRET_ACCESS_KEY "R2 API token secret"
  require_env R2_BUCKET           "target bucket, e.g. allotp-backups"
  R2_ENDPOINT="${R2_ENDPOINT:-https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com}"
fi

mask_url() { printf '%s' "$1" | sed -E 's#^([a-zA-Z][a-zA-Z0-9+.-]*)://[^/@]*@#\1://***@#'; }

# --- temp workspace (removed on ANY exit; plaintext dump never survives) ------
WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/allotp-backup.XXXXXXXXXX")"
cleanup() { rm -rf "$WORKDIR"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# --- 1. dump -------------------------------------------------------------------
log "backup start: mode=$MODE gpg=$GPG_MODE s3-client=${S3_CLIENT:-none} db=$(mask_url "$DATABASE_URL")"
DUMP="$WORKDIR/dump.fc"
pg_dump --format=custom --no-password --file="$DUMP" "$DATABASE_URL" \
  || die "pg_dump failed — check DATABASE_URL / network / pg_hba"
log "pg_dump OK: $(wc -c < "$DUMP" | tr -d ' ') bytes (custom format)"

# --- 2. gzip -------------------------------------------------------------------
# -Fc already zlib-compresses internally; the gzip layer is the locked pipeline
# and is a cheap no-op on already-compressed data (~0.0% size change).
gzip --quiet "$DUMP"
GZ="$WORKDIR/dump.fc.gz"
log "gzip OK: $(wc -c < "$GZ" | tr -d ' ') bytes"

# --- 3. GPG encrypt ------------------------------------------------------------
ENC="$WORKDIR/$ARTIFACT"
if [ "$GPG_MODE" = "public-key" ]; then
  gpg --batch --yes --quiet --trust-model always \
      --recipient "$BACKUP_GPG_RECIPIENT" \
      --encrypt --output "$ENC" "$GZ" \
    || die "gpg public-key encrypt failed — is the key imported? (gpg --list-keys)"
else
  gpg --batch --yes --quiet --pinentry-mode loopback \
      --passphrase-file "$BACKUP_GPG_PASSPHRASE_FILE" \
      --symmetric --cipher-algo AES256 \
      --output "$ENC" "$GZ" \
    || die "gpg symmetric encrypt failed — check BACKUP_GPG_PASSPHRASE_FILE"
fi
log "gpg encrypt OK ($GPG_MODE): $(wc -c < "$ENC" | tr -d ' ') bytes → $ARTIFACT"

# --- 4. deliver ----------------------------------------------------------------
if [ "$MODE" = "upload" ]; then
  # P2-7 (mistake-hunt): rclone does NOT materialize a remote from --s3-*
  # flags — `s3:bucket` resolves against a config section named "s3", and
  # without one every call dies with "didn't find section in config file".
  # Write a throwaway [s3] section into the mktemp workdir (umask 077; the
  # exit trap removes it) and point RCLONE_CONFIG at it.
  if [ "$S3_CLIENT" = "rclone" ]; then
    RCLONE_CONF="$WORKDIR/rclone.conf"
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
  if [ "$S3_CLIENT" = "aws" ]; then
    AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
    AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
    AWS_DEFAULT_REGION=auto \
      aws s3 cp "$ENC" "s3://$R2_BUCKET/$KEY" \
        --endpoint-url "$R2_ENDPOINT" --only-show-errors \
      || die "aws s3 cp upload failed"
  else
    rclone copyto "$ENC" "s3:$R2_BUCKET/$KEY" --quiet \
      || die "rclone upload failed"
  fi
  log "uploaded: s3://$R2_BUCKET/$KEY"

  # --- 5. prune objects older than retention (only keys THIS script created) ---
  list_backup_keys() {
    if [ "$S3_CLIENT" = "aws" ]; then
      AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
      AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
      AWS_DEFAULT_REGION=auto \
        aws s3 ls "s3://$R2_BUCKET/$BACKUP_KEY_PREFIX/" \
          --endpoint-url "$R2_ENDPOINT" 2>/dev/null | awk '{print $NF}'
    else
      # rclone lsf prints names relative to the directory — re-attach the prefix
      rclone lsf "s3:$R2_BUCKET/$BACKUP_KEY_PREFIX/" 2>/dev/null \
        | sed "s#^#${BACKUP_KEY_PREFIX}/#"
    fi
  }

  # GNU date (VPS/Ubuntu) first, BSD date (macOS local drills) as fallback
  CUTOFF="$(date -u -d "-${BACKUP_RETENTION_DAYS} days" '+%Y%m%dT%H%M%SZ' 2>/dev/null \
    || date -u -v-"${BACKUP_RETENTION_DAYS}"d '+%Y%m%dT%H%M%SZ' 2>/dev/null)" || {
    log "WARN: cannot compute a date cutoff here — skipping retention prune"
    CUTOFF=""
  }
  if [ -n "$CUTOFF" ]; then
    DELETED=0
    while IFS= read -r key; do
      [ -n "$key" ] || continue
      case "$key" in
        "$BACKUP_KEY_PREFIX"/allotp-db-*.dump.gpg) ;;
        *) continue ;;  # never touch objects this script didn't create
      esac
      file="${key##*/}"
      obj_stamp="${file#allotp-db-}"; obj_stamp="${obj_stamp%.dump.gpg}"
      # fixed-width UTC stamps → plain string compare is chronological
      if [[ "$obj_stamp" < "$CUTOFF" ]]; then
        if [ "$S3_CLIENT" = "aws" ]; then
          AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
          AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
          AWS_DEFAULT_REGION=auto \
            aws s3 rm "s3://$R2_BUCKET/$key" --endpoint-url "$R2_ENDPOINT" --only-show-errors \
            || log "WARN: failed to delete $key"
        else
          rclone deletefile "s3:$R2_BUCKET/$key" --quiet \
            || log "WARN: failed to delete $key"
        fi
        log "pruned: $key (older than ${BACKUP_RETENTION_DAYS}d)"
        DELETED=$((DELETED + 1))
      fi
    done < <(list_backup_keys)
    log "prune done: $DELETED object(s) removed"
  fi
  log "backup COMPLETE in ${SECONDS}s"
else
  # --local-only / --dry-run: keep the encrypted artifact in a local dir
  BACKUP_LOCAL_DIR="${BACKUP_LOCAL_DIR:-$PWD/backups}"
  mkdir -p "$BACKUP_LOCAL_DIR"
  mv "$ENC" "$BACKUP_LOCAL_DIR/$ARTIFACT"
  chmod 600 "$BACKUP_LOCAL_DIR/$ARTIFACT"
  _abs="$(cd "$BACKUP_LOCAL_DIR" && pwd)"
  log "saved local artifact: $_abs/$ARTIFACT"
  if [ "$MODE" = "dry-run" ]; then
    log "dry-run plan (nothing uploaded):"
    log "  would upload → s3://${R2_BUCKET:-<R2_BUCKET>}/$KEY via ${S3_CLIENT:-<aws|rclone>}"
    log "  would prune  → objects under $BACKUP_KEY_PREFIX/ older than ${BACKUP_RETENTION_DAYS}d"
  fi
  log "backup COMPLETE (local) in ${SECONDS}s"
fi