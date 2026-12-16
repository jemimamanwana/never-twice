#!/usr/bin/env bash
# Download the Public Jira Dataset (Montgomery, Lüders, Maalej, MSR 2022; CC BY 4.0) from Zenodo:
# concept DOI 10.5281/zenodo.5882881, version 2025-06-23 (record 15719919), 5.8 GB.
# Fetches Zenodo's md5 into data/pjd-raw/checksum.txt, then hands over to finish-download.sh, which
# downloads in verified byte ranges (resumable: stop and re-run at any time) and checks the md5.
#
# Run from Git Bash or any POSIX shell:   bash scripts/evidence/pjd/download.sh
# Next step:                               bash scripts/evidence/pjd/restore-all.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
RAW="$ROOT/data/pjd-raw"
RECORD=15719919
FILE="2025-06-23 ThePublicJiraDataset.zip"
mkdir -p "$RAW" "$ROOT/data/logs"

if [ ! -s "$RAW/checksum.txt" ]; then
  curl -sSf "https://zenodo.org/api/records/$RECORD" \
    | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const f=JSON.parse(s).files.find(f=>f.key===process.argv[1]);if(!f)process.exit(1);process.stdout.write(f.checksum)})" "$FILE" \
    > "$RAW/checksum.txt"
  echo "Zenodo checksum: $(cat "$RAW/checksum.txt")"
fi

# finish-download.sh appends missing byte ranges to an existing file; start it from zero bytes.
[ -f "$RAW/ThePublicJiraDataset.zip" ] || : > "$RAW/ThePublicJiraDataset.zip"
exec bash "$(dirname "$0")/finish-download.sh"
