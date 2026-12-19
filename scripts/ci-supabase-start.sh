#!/usr/bin/env bash
# Starts local Supabase on CI. A start can fail for reasons outside our code
# (e.g. "failed to bind host port 0.0.0.0:54322: address already in use" while
# Docker sets up its containers). Then: show what holds the ports, clean up,
# and try again, up to 3 times. A real problem still fails after the third try.
set -uo pipefail

for attempt in 1 2 3; do
  if npx supabase start; then
    exit 0
  fi
  echo "::warning::supabase start failed (attempt ${attempt} of 3)"
  echo "Listening ports 54320-54329:"
  sudo ss -ltnp | grep -E ':5432[0-9]\b' || echo "  (none)"
  echo "Docker containers:"
  docker ps -a --format '  {{.Names}}  {{.Status}}  {{.Ports}}' || true
  npx supabase stop --no-backup || true
  sleep 10
done

echo "::error::supabase start failed 3 times"
exit 1
