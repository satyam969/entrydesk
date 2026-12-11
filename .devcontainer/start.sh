#!/usr/bin/env bash
set -eu
cd /workspace
export MONGODB_URI='mongodb://mongo:27017/entrydesk?replicaSet=rs0'
if [ ! -e .env ]; then
  (umask 077
   printf 'MONGODB_URI=%s\nJWT_SECRET=%s\n' "$MONGODB_URI" "$(node -p "require('crypto').randomBytes(32).toString('hex')")" > .env)
fi
export __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS="${CODESPACE_NAME}-5173.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
npm run api >/tmp/entrydesk-api.log 2>&1 &
npm run dev -- --host 0.0.0.0 --port 5173 --strictPort >/tmp/entrydesk-web.log 2>&1 &
wait
