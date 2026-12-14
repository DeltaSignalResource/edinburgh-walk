#!/bin/bash
# Simplify + meshopt-compress each district GLB from build/ into ../assets and write ../assets/manifest.json
# usage (from dev/): ./tools/pack.sh
set -e
GP=node_modules/.bin/gltfpack; OUT=${OUT:-../assets}; mkdir -p "$OUT"
declare -A SI=( [01]=0.3 [02]=0.25 [04]=0.25 [05]=0.3 [06]=0.4 [07]=0.2 [08]=0.2 [10]=0.3 [12]=0.08 [13]=0.1 [14]=0.4 [15]=0.2 [16]=0.3 )
declare -A SE=( [01]=0.004 [02]=0.005 [04]=0.005 [05]=0.004 [06]=0.004 [07]=0.005 [08]=0.005 [10]=0.005 [12]=0.012 [13]=0.008 [14]=0.005 [15]=0.006 [16]=0.006 )
for k in $(printf '%s\n' "${!SI[@]}" | sort); do
  $GP -i build/raw_$k.glb -o "$OUT/city_$k.glb" -cc -si ${SI[$k]} -se ${SE[$k]} -mi -ke -vp 16 -v | grep "draw calls" | tail -1 | sed "s/^/$k /"
done
$GP -i build/raw_collision.glb -o "$OUT/collision.glb" -cc -kn -si 0.1 -se 0.003 -vp 16 -v | grep "draw calls" | tail -1 | sed "s/^/collision /"
python3 - "$OUT" <<'PY'
import json, os, sys
out = sys.argv[1]
chunks = [{'file': 'assets/' + f, 'bytes': os.path.getsize(os.path.join(out, f))} for f in sorted(os.listdir(out)) if f.startswith('city_')]
json.dump({'chunks': chunks, 'collision': {'file': 'assets/collision.glb', 'bytes': os.path.getsize(os.path.join(out, 'collision.glb'))}},
          open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
PY
