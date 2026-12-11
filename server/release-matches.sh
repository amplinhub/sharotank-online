#!/usr/bin/env bash
# Run on the VPS against the existing Compose project.
set -euo pipefail

revision=${1:-}
origin=${2:-}
repo=${3:-/opt/sharotank-online}
if [[ ! $revision =~ ^[0-9a-f]{40}$ || ! $origin =~ ^https://[a-zA-Z0-9.-]+$ ]]; then
  echo 'Usage: release-matches.sh <full commit SHA> <https://match-domain> [repository]' >&2
  exit 2
fi

cd "$repo/server"
exec 9>.matches-release.lock
flock -n 9
work=$(mktemp -d)
compose=(docker compose -f docker-compose.yml)
candidate="sharotank-matches:git-$revision"
rollback_image="sharotank-matches:rollback"
rollback_pending=0

apply_image() {
  printf 'services:\n  matches:\n    image: %s\n' "$1" > "$work/image.yml"
  "${compose[@]}" -f "$work/image.yml" up -d --no-deps --no-build --pull never matches
}

check_rooms() {
  for attempt in {1..12}; do
    if curl -fsS --max-time 5 "$origin/api/rooms" |
      "${compose[@]}" exec -T matches node --input-type=module -e "$checker"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

finish() {
  local status=$?
  trap - EXIT
  if (( rollback_pending )); then
    echo 'Release failed. Restoring the previous matches image.' >&2
    if apply_image "$rollback_image" && check_rooms; then
      echo 'Previous matches image restored.'
    else
      echo 'Rollback could not be verified. Inspect the matches service on the VPS.' >&2
    fi
  fi
  rm -rf -- "$work"
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

git -C "$repo" fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
git -C "$repo" merge-base --is-ancestor "$revision" refs/remotes/origin/main
checker=$(git -C "$repo" show refs/remotes/origin/main:tools/check-match-rooms.mjs)

previous_container=$("${compose[@]}" ps -q matches)
if [[ -z $previous_container ]]; then
  echo 'The existing matches container must be running before a release.' >&2
  exit 1
fi
previous_image=$(docker inspect --format '{{.Image}}' "$previous_container")

mkdir "$work/source"
git -C "$repo" archive "$revision" | tar -x -C "$work/source"
docker build -f "$work/source/server/Dockerfile.matches" -t "$candidate" "$work/source"
docker tag "$previous_image" "$rollback_image"

rollback_pending=1
apply_image "$candidate"
check_rooms
rollback_pending=0
echo "Matches deployed and verified at $revision."
