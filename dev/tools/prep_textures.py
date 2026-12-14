"""Downsample the Poly Haven scans for the browser and record their mean colours.

Usage: python prep_textures.py <repo_root> <site_dir>
Writes <site>/tex/<key>_d.jpg (sRGB diffuse), <key>_n.jpg (OpenGL normal) and
<site>/tex/textures.json {key: {d, n, mean:[r,g,b] linear}} plus <site>/sky.hdr.
"""
import json, sys
from pathlib import Path
import numpy as np
import cv2
from PIL import Image

ROOT = Path(sys.argv[1]); SITE = Path(sys.argv[2])
SIZE = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
TEXDIR = 'tex' if SIZE == 1024 else f'tex{SIZE // 1024}k'
OUT = SITE / TEXDIR; OUT.mkdir(parents=True, exist_ok=True)
info = {}

def srgb_to_lin(a):
    a = a / 255.
    return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)

def save(src, dst, quality):
    im = Image.open(src).convert('RGB')
    im = im.resize((SIZE, SIZE), Image.LANCZOS)
    im.save(dst, quality=quality)
    return im

folders = [p for p in (ROOT / 'materials').iterdir() if p.is_dir() and p.name not in ('sky', 'type')]
for f in sorted(folders):
    diff = next(iter(sorted(f.glob('Diffuse_*'))), None) or next(iter(f.glob('*_Diffuse.jpg')), None)
    nor = next(iter(sorted(f.glob('nor_gl_*'))), None) or next(iter(f.glob('*_nor_gl.jpg')), None)
    if diff is None:
        continue
    key = 'pavement' if f.name == 'ground' else f.name
    im = save(diff, OUT / f'{key}_d.jpg', 84 if SIZE == 1024 else 78)
    mean = srgb_to_lin(np.asarray(im, 'f4')).reshape(-1, 3).mean(0)
    entry = {'d': f'{TEXDIR}/{key}_d.jpg', 'mean': [round(float(x), 4) for x in mean]}
    if nor is not None:
        save(nor, OUT / f'{key}_n.jpg', 88 if SIZE == 1024 else 80)
        entry['n'] = f'{TEXDIR}/{key}_n.jpg'
    info[key] = entry
    print(key, entry)
(OUT / 'textures.json').write_text(json.dumps(info, indent=1))

if SIZE != 1024: sys.exit(0)
hdr = cv2.imread(str(ROOT / 'materials/sky/kloofendal_overcast_puresky_2k.hdr'), cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)
hdr = cv2.resize(hdr, (1024, 512), interpolation=cv2.INTER_AREA)
cv2.imwrite(str(SITE / 'sky.hdr'), hdr)
print('sky', hdr.shape, hdr.max())
