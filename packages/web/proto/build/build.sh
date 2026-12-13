#!/bin/sh
# Rebuild the prototype's data and images from data/<host>/. Read-only on data/.
# Order matters: extract -> insights -> folio -> proto. Specimen images are rendered separately (see README).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${BL_WORK:-$HERE/../work}"
mkdir -p "$WORK/atlas" "$WORK/folio"
python3 -I "$HERE/extract.py"
python3 -I "$HERE/insights.py" > /dev/null
python3 -I "$HERE/folio_data.py"
python3 -I "$HERE/proto_data.py"
# the preset books go back on the shelf beside this computer's own (runner/presets.mjs)
node "$HERE/../runner/presets.mjs"
