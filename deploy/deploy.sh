#!/bin/sh
# Runs on the server. Usage: sh deploy.sh ghcr.io/<owner>/plufi:<tag>
# Backs up the database, switches the app to the given image and waits until it is healthy.
set -eu
cd "$(dirname "$0")"

IMAGE="${1:?usage: deploy.sh <image:tag>}"

if [ ! -f .env ]; then
  echo "No .env in $(pwd): create it first (see docs/server-setup.md)." >&2
  exit 1
fi

# Remember the image in .env so manual `docker compose ...` commands use the same one.
if grep -q '^PLUFI_IMAGE=' .env; then
  sed -i "s#^PLUFI_IMAGE=.*#PLUFI_IMAGE=${IMAGE}#" .env
else
  printf '\nPLUFI_IMAGE=%s\n' "$IMAGE" >> .env
fi

# Backup before every deploy (migrations run on start); keep the last 14.
mkdir -p backups
if [ -n "$(docker compose ps --status running -q db 2>/dev/null)" ]; then
  file="backups/plufi-$(date +%Y%m%d-%H%M%S).sql.gz"
  docker compose exec -T db pg_dump -U plufi plufi | gzip > "$file"
  echo "backup: $file"
  ls -1t backups/plufi-*.sql.gz | tail -n +15 | xargs -r rm --
fi

docker compose pull app
docker compose up -d --remove-orphans

i=0
until docker compose exec -T app wget -qO- http://127.0.0.1:8080/healthz >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 45 ]; then
    echo "app did not become healthy" >&2
    docker compose logs --tail 80 app >&2
    exit 1
  fi
  sleep 2
done
echo "deployed: $IMAGE"

docker image prune -f >/dev/null
