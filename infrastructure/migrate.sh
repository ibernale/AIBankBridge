#!/bin/bash
# BankBridge Database Migration Runner
# Usage: ./migrate.sh [DATABASE_URL]
#
# Runs all migration files in order. Each migration is idempotent
# and tracks its own version in the schema_migrations table.

set -euo pipefail

DB_URL="${1:-${DATABASE_URL:-postgresql://bankbridge:bankbridge-dev-2024@localhost:5432/bankbridge}}"
MIGRATIONS_DIR="$(dirname "$0")/migrations"

echo "BankBridge Database Migrations"
echo "=============================="
echo "Database: ${DB_URL%%@*}@***"
echo ""

# Ensure schema_migrations table exists
psql "$DB_URL" -c "
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TIMESTAMPTZ DEFAULT NOW()
);
" 2>/dev/null

# Get current version
CURRENT=$(psql "$DB_URL" -t -A -c "SELECT COALESCE(MAX(version), 0) FROM schema_migrations;" 2>/dev/null || echo "0")
echo "Current schema version: $CURRENT"

# Run pending migrations
APPLIED=0
for migration in "$MIGRATIONS_DIR"/*.sql; do
  if [ ! -f "$migration" ]; then
    continue
  fi

  filename=$(basename "$migration")
  version=$(echo "$filename" | grep -oE '^[0-9]+' || echo "0")

  if [ "$version" -gt "$CURRENT" ]; then
    echo "Applying: $filename..."
    psql "$DB_URL" -f "$migration"
    APPLIED=$((APPLIED + 1))
    echo "  Done."
  fi
done

if [ "$APPLIED" -eq 0 ]; then
  echo "No pending migrations."
else
  echo ""
  echo "$APPLIED migration(s) applied successfully."
fi

NEW_VERSION=$(psql "$DB_URL" -t -A -c "SELECT COALESCE(MAX(version), 0) FROM schema_migrations;" 2>/dev/null || echo "unknown")
echo "Schema version: $NEW_VERSION"
