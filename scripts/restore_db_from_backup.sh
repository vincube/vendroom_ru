#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 /path/to/vendroom_db.custom.dump [DATABASE_URL]" >&2
  exit 1
fi

DUMP_FILE="$1"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT_DIR}/.env"

if [[ ! -f "${DUMP_FILE}" ]]; then
  echo "Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

DB_URL="${2:-}"
if [[ -z "${DB_URL}" ]]; then
  if [[ ! -f "${ENV_FILE}" ]]; then
    echo "Missing .env at ${ENV_FILE}" >&2
    exit 1
  fi
  # shellcheck disable=SC1090
  set -a
  source "${ENV_FILE}"
  set +a
  DB_URL="${DATABASE_URL:-}"
fi

if [[ -z "${DB_URL}" ]]; then
  echo "DATABASE_URL is empty. Pass it as second argument or set in .env" >&2
  exit 1
fi

echo "Restoring DB from: ${DUMP_FILE}"
echo "Target DB: ${DB_URL}"

pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  -d "${DB_URL}" \
  "${DUMP_FILE}"

echo "Restore completed successfully."
