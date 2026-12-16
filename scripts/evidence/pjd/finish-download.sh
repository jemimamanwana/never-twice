#!/usr/bin/env bash
# Finish downloading ThePublicJiraDataset.zip without `curl -C -`: this curl build cannot seek to
# the end of a file over 4 GiB, so `-C -` fails with "Failed seeking to end of file" (exit 23).
# Instead, request the missing byte range into data/pjd-raw/tail.part, keep only verified HTTP 206
# responses that start at the requested offset, and append tail.part to the zip only when it is
# exactly the missing length. Safe to stop (Ctrl+C) and re-run at any time.
#
# Run from Git Bash:   bash scripts/evidence/pjd/finish-download.sh
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
RAW="$ROOT/data/pjd-raw"
ZIP="$RAW/ThePublicJiraDataset.zip"
PART="$RAW/tail.part"
CHUNK="$RAW/tail.part.chunk"
HDRS="$RAW/tail.part.headers"
LOG="$ROOT/data/logs/download.log"
URL="https://zenodo.org/api/records/15719919/files/2025-06-23%20ThePublicJiraDataset.zip/content"
WANT=5813135238          # size of the zip in Zenodo record 15719919
MAX_TRIES=40

say() { echo "[$(date '+%H:%M:%S')] $*" | tee -a "$LOG"; }
size() { if [ -f "$1" ]; then stat -c '%s' "$1"; else echo 0; fi; }

[ -f "$ZIP" ] || { say "FAIL: $ZIP not found"; exit 1; }
HAVE=$(size "$ZIP")
if [ "$HAVE" = "$WANT" ]; then say "Zip is already complete ($WANT bytes)."; NEED=0
elif [ "$HAVE" -gt "$WANT" ]; then say "FAIL: zip is $HAVE bytes, larger than $WANT. Not touching it."; exit 1
else NEED=$((WANT - HAVE)); fi

# A chunk left over from an interrupted run has no verified status: never trust it.
if [ -f "$CHUNK" ]; then say "Discarding unverified $(basename "$CHUNK") ($(size "$CHUNK") bytes)"; rm -f "$CHUNK"; fi
rm -f "$HDRS"

if [ "$NEED" -gt 0 ]; then
  say "Zip has $HAVE of $WANT bytes; need $NEED more. tail.part has $(size "$PART")."
  try=0
  while :; do
    cur=$(size "$PART")
    if [ "$cur" -eq "$NEED" ]; then break; fi
    if [ "$cur" -gt "$NEED" ]; then say "FAIL: tail.part is $cur bytes, more than the $NEED needed. Delete it and re-run."; exit 1; fi
    try=$((try + 1))
    if [ "$try" -gt "$MAX_TRIES" ]; then say "FAIL: gave up after $MAX_TRIES tries; re-run to continue from $cur bytes."; exit 1; fi

    start=$((HAVE + cur))
    say "Try $try: requesting bytes $start-$((WANT - 1))"
    # --speed-limit/--speed-time: drop a stalled connection after 60 s under 1 KB/s and retry.
    code=$(curl -L -f -r "$start-" --connect-timeout 30 --speed-limit 1024 --speed-time 60 \
                -D "$HDRS" -o "$CHUNK" -w '%{http_code}' "$URL" 2>>"$LOG")
    rc=$?
    got=$(size "$CHUNK")
    # The 206 must start exactly at the offset we asked for (last response if there were redirects).
    range=$(tr -d '\r' < "$HDRS" 2>/dev/null | grep -i '^content-range:' | tail -1 | sed 's/.*bytes \([0-9]*\)-.*/\1/')
    if [ "$code" = "206" ] && [ "$range" = "$start" ] && [ "$got" -gt 0 ]; then
      cat "$CHUNK" >> "$PART"
      say "Try $try: HTTP 206 from $range, kept $got bytes (curl exit $rc); tail.part now $(size "$PART") of $NEED"
    else
      say "Try $try: discarded $got bytes (HTTP ${code:-none}, Content-Range start ${range:-none}, curl exit $rc)"
    fi
    rm -f "$CHUNK" "$HDRS"
    [ "$(size "$PART")" -eq "$NEED" ] || sleep 10
  done

  say "tail.part is exactly $NEED bytes; appending to the zip"
  cat "$PART" >> "$ZIP" || { say "FAIL: append failed"; exit 1; }
  if [ "$(size "$ZIP")" = "$WANT" ]; then rm -f "$PART"
  else say "FAIL: zip is $(size "$ZIP") bytes after append, expected $WANT. tail.part kept."; exit 1; fi
fi

FINAL=$(size "$ZIP")
say "Final zip size: $FINAL bytes (expected $WANT)"
[ "$FINAL" = "$WANT" ] || { say "SIZE MISMATCH"; exit 1; }

say "SIZE OK. Checking md5 (takes a minute or two)..."
want_md5="$(sed 's/^md5://' "$RAW/checksum.txt" | tr -d '\r\n')"
got_md5="$(md5sum "$ZIP" | cut -d' ' -f1)"
if [ "$got_md5" = "$want_md5" ]; then say "MD5 OK ($got_md5). Download complete."
else say "MD5 MISMATCH: got $got_md5, want $want_md5"; exit 1; fi
