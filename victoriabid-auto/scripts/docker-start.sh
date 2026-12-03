#!/bin/sh
# Container start-up: refuse to serve an open app on the network, create the
# database tables if needed, then start the web server (which runs the schedule).
set -e
if [ -z "$APP_PASSWORD" ]; then
  echo "APP_PASSWORD is not set. The app would be open to anyone who can reach this port." >&2
  echo "Start the container with -e APP_PASSWORD=... (see README, \"Run on a server\")." >&2
  exit 1
fi
mkdir -p "$ALERTS_DIR"
npx prisma db push
exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
