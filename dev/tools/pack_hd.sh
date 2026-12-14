#!/bin/bash
# High-detail set (default in the game). From dev/: ./tools/pack_hd.sh
# Most districts: per-object simplification with error = min(0.2% of the object's size, 3 cm),
# road paint and lettering untouched (tools/simplify_hd.mjs), then merged + meshopt-compressed.
# Station (13) and gardens (12), seen mostly from the bridge, use gltfpack's own simplifier.
set -e
GP=node_modules/.bin/gltfpack; OUT=${OUT:-../assets-hd}; TMP=${TMP:-build/hd}; mkdir -p "$OUT" "$TMP"
for k in 01 02 04 05 06 07 08 10 14 15 16; do
  ABS=0.03 node --max-old-space-size=6000 tools/simplify_hd.mjs build/raw_$k.glb "$TMP/m_$k.glb" 0.002
  $GP -i "$TMP/m_$k.glb" -o "$OUT/city_$k.glb" -cc -mi -ke -vp 16 -v | grep "draw calls" | tail -1 | sed "s/^/$k /"
done
for k in 12 13; do
  $GP -i build/raw_$k.glb -o "$TMP/s_$k.glb" -kn -si 0.01 -se 0.001 -noq -ke > /dev/null
  $GP -i "$TMP/s_$k.glb" -o "$OUT/city_$k.glb" -cc -mi -ke -vp 16 -v | grep "draw calls" | tail -1 | sed "s/^/$k /"
done
python3 - "$OUT" <<'PY'
import json, os, sys
out = sys.argv[1]
chunks = [{'file': 'assets-hd/' + f, 'bytes': os.path.getsize(os.path.join(out, f))} for f in sorted(os.listdir(out)) if f.startswith('city_')]
json.dump({'chunks': chunks, 'collision': {'file': 'assets/collision.glb', 'bytes': os.path.getsize(os.path.join(out, '..', 'assets', 'collision.glb'))},
           'textures': 'tex2k/textures.json'}, open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
PY
