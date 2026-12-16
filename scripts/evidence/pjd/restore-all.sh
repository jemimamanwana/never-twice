#!/usr/bin/env bash
# Restore the Public Jira Dataset one source at a time into a local Docker Mongo, export only the
# fields the evidence study needs to data/pjd/<source>.jsonl, then drop it before the next source.
# The archive is streamed straight out of the zip (no unzipped copy). Resumable: finished sources
# have a .done marker and are skipped on re-run.
# Disk rule: stop if C: free space is under MIN_FREE_GB before a restore; if it drops under that
# DURING a restore, abort that source, drop it, mark it skipped, and carry on.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
ZIP="$ROOT/data/pjd-raw/ThePublicJiraDataset.zip"
ENTRY="ThePublicJiraDataset/3. DataDump/mongodump-JiraReposAnon.archive"
OUT="$ROOT/data/pjd"
LOG="$ROOT/data/logs/progress.log"
CONTAINER=pjd-mongo
VOLUME=pjd-mongo-data
DB=JiraReposAnon
MIN_FREE_GB=15
SOURCES=(Apache MongoDB SecondLife Hyperledger Mindville JiraEcosystem Mojang Sonatype Spring Jira Qt RedHat JFrog IntelDAOS MariaDB Sakai)

mkdir -p "$OUT" "$(dirname "$LOG")"
log() { echo "[$(date '+%H:%M:%S')] $*" | tee -a "$LOG"; }
free_gb() { df -k /c | awk 'NR==2{print int($4/1048576)}'; }
mongo() { docker exec "$CONTAINER" mongosh --quiet "$DB" --eval "$1"; }

# 1. Verify the download against Zenodo's md5 once.
if [ ! -f "$ROOT/data/pjd-raw/.verified" ]; then
  want="$(sed 's/^md5://' "$ROOT/data/pjd-raw/checksum.txt" | tr -d '\r\n')"
  log "Verifying zip md5..."
  got="$(md5sum "$ZIP" | cut -d' ' -f1)"
  if [ "$got" != "$want" ]; then log "FAIL md5 mismatch: got $got want $want"; exit 1; fi
  touch "$ROOT/data/pjd-raw/.verified"; log "md5 OK"
fi

# 2. A throwaway Mongo in Docker, data on a named volume (removed at the end).
if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  log "Starting $CONTAINER (mongo:7)"
  docker run -d --name "$CONTAINER" -v "$VOLUME:/data/db" mongo:7 >/dev/null
  until docker exec "$CONTAINER" mongosh --quiet --eval "db.runCommand({ping:1}).ok" >/dev/null 2>&1; do sleep 2; done
fi

docker cp "$(dirname "$0")/export.js" "$CONTAINER:/export.js" >/dev/null

for S in "${SOURCES[@]}"; do
  if [ -f "$OUT/$S.done" ]; then log "$S: already exported, skipping"; continue; fi
  if [ -f "$OUT/$S.skipped" ]; then log "$S: previously skipped (too big), skipping"; continue; fi

  f="$(free_gb)"
  if [ "$f" -lt "$MIN_FREE_GB" ]; then log "STOP: only ${f} GB free before $S (< ${MIN_FREE_GB} GB)"; exit 2; fi
  log "$S: restoring (free ${f} GB)"
  mongo "db.dropDatabase()" >/dev/null
  t0=$SECONDS

  unzip -p "$ZIP" "$ENTRY" \
    | docker exec -i "$CONTAINER" mongorestore --archive --gzip --nsInclude "$DB.$S" --quiet \
        --numInsertionWorkersPerCollection 2 2>>"$ROOT/data/logs/mongorestore-$S.log" &
  pipe=$!
  tripped=0
  while kill -0 "$pipe" 2>/dev/null; do
    sleep 15
    if [ "$(free_gb)" -lt "$MIN_FREE_GB" ]; then
      tripped=1
      docker exec "$CONTAINER" pkill mongorestore
      break
    fi
  done
  wait "$pipe"; rc=$?

  if [ "$tripped" = 1 ]; then
    mongo "db.dropDatabase()" >/dev/null
    touch "$OUT/$S.skipped"
    log "$S: SKIPPED, too big: free space fell under ${MIN_FREE_GB} GB during restore (now $(free_gb) GB)"
    continue
  fi
  if [ "$rc" != 0 ]; then log "$S: FAIL mongorestore exit $rc (see data/logs/mongorestore-$S.log)"; exit 1; fi

  n="$(mongo "print(db.getCollection('$S').countDocuments())" | tr -d '\r')"
  dbsize="$(mongo "print((db.stats().storageSize/1e9).toFixed(2))" | tr -d '\r')"
  log "$S: restored $n issues in $((SECONDS - t0))s (${dbsize} GB in Mongo), exporting"

  t1=$SECONDS
  docker exec "$CONTAINER" mongosh --quiet "$DB" --eval "globalThis.COLL='$S'; load('/export.js'); undefined" > "$OUT/$S.jsonl.tmp"
  lines="$(wc -l < "$OUT/$S.jsonl.tmp" | tr -d ' ')"
  if [ "$lines" != "$n" ]; then log "$S: FAIL export has $lines lines, expected $n"; exit 1; fi
  mv "$OUT/$S.jsonl.tmp" "$OUT/$S.jsonl"
  echo "$n" > "$OUT/$S.done"

  mongo "db.dropDatabase()" >/dev/null
  log "$S: DONE $n issues -> data/pjd/$S.jsonl ($(du -h "$OUT/$S.jsonl" | cut -f1)) in $((SECONDS - t1))s; dropped; free $(free_gb) GB"
done

log "All sources processed: $(ls "$OUT"/*.done 2>/dev/null | wc -l) exported, $(ls "$OUT"/*.skipped 2>/dev/null | wc -l) skipped"
docker rm -f "$CONTAINER" >/dev/null && docker volume rm "$VOLUME" >/dev/null && log "Removed container $CONTAINER and volume $VOLUME"
docker system df | tee -a "$LOG"
log "FINISHED"
