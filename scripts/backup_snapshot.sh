#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT_DIR}/.env"
OUT_ROOT="${1:-/home/ubuntu/backups}"
TS="$(date +%Y%m%d_%H%M%S)"
OUT_DIR="${OUT_ROOT}/vendroom_test_${TS}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Missing .env at ${ENV_FILE}" >&2
  exit 1
fi

mkdir -p "${OUT_DIR}"

# shellcheck disable=SC1090
set -a
source "${ENV_FILE}"
set +a

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is not set in ${ENV_FILE}" >&2
  exit 1
fi

git -C "${ROOT_DIR}" bundle create "${OUT_DIR}/vendroom_test.bundle" --all
tar --exclude='vendroom_test/node_modules' --exclude='vendroom_test/.git' \
  -czf "${OUT_DIR}/vendroom_test_files.tgz" -C "$(dirname "${ROOT_DIR}")" "$(basename "${ROOT_DIR}")"

pg_dump "${DATABASE_URL}" -Fc -f "${OUT_DIR}/vendroom_db.custom.dump"
pg_dump "${DATABASE_URL}" --schema-only -f "${OUT_DIR}/vendroom_db.schema.sql"

{
  echo "timestamp=${TS}"
  echo "git_head=$(git -C "${ROOT_DIR}" rev-parse HEAD)"
  echo "git_branch=$(git -C "${ROOT_DIR}" branch --show-current)"
  echo "project_bundle=${OUT_DIR}/vendroom_test.bundle"
  echo "project_archive=${OUT_DIR}/vendroom_test_files.tgz"
  echo "db_dump_custom=${OUT_DIR}/vendroom_db.custom.dump"
  echo "db_dump_schema=${OUT_DIR}/vendroom_db.schema.sql"
} > "${OUT_DIR}/MANIFEST.txt"

echo "Backup complete:"
echo "${OUT_DIR}"
ls -lah "${OUT_DIR}"
