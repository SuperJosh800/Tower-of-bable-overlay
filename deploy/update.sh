#!/bin/sh
# Run every few minutes from cron. Pulling only downloads anything when GitHub has a new image,
# and `up -d` only restarts the container when the image changed.
set -e
cd "$(dirname "$0")"
docker compose pull --quiet
docker compose up -d --remove-orphans
docker image prune -f >/dev/null
