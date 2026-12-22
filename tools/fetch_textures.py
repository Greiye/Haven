#!/usr/bin/env python3
"""Download the CC0 Poly Haven texture sets Haven uses and pack them for the web.

For each set it writes three 2048 px WebP files to assets/tex/:
  <key>_c.webp  colour (sRGB)
  <key>_n.webp  normal (OpenGL, +Y)
  <key>_m.webp  R = ambient occlusion, G = roughness, B = height (displacement)

Run from anywhere:  python3 tools/fetch_textures.py [--size 2k] [--only key,key]
Source: https://polyhaven.com (all assets CC0).
"""
import argparse, io, json, os, sys, urllib.request
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'tex')
# key in the game -> Poly Haven asset id
SETS = {
    # terrain layers (order matters: it is the texture-array layer index in src/main.js)
    'grass': 'leafy_grass', 'forest': 'forest_ground_04', 'path': 'rocky_trail', 'rock': 'mossy_rock',
    'cobble': 'cobblestone_floor_08', 'mud': 'brown_mud_02', 'snow': 'snow_02',
    # buildings, props, trees
    'stone': 'castle_wall_slates', 'plaster': 'plastered_wall', 'beam': 'weathered_planks', 'planks': 'old_planks_02',
    'slate': 'roof_slates_02', 'clay': 'clay_roof_tiles_02', 'oakbark': 'bark_brown_02', 'pinebark': 'pine_bark',
}

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'haven-asset-fetch/1.0'})
    with urllib.request.urlopen(req, timeout=120) as r: return r.read()

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--size', default='2k'); ap.add_argument('--only', default=''); ap.add_argument('--q', type=int, default=82)
    a = ap.parse_args(); os.makedirs(OUT, exist_ok=True)
    keys = [k for k in SETS if not a.only or k in a.only.split(',')]
    for key in keys:
        aid = SETS[key]; files = json.loads(get(f'https://api.polyhaven.com/files/{aid}'))
        def img(kind):
            u = files[kind][a.size]['jpg']['url']; return Image.open(io.BytesIO(get(u)))
        col = img('Diffuse').convert('RGB'); nor = img('nor_gl').convert('RGB')
        ao = img('AO').convert('L') if 'AO' in files else Image.new('L', col.size, 255)
        rough = img('Rough').convert('L'); disp = img('Displacement').convert('L')
        sz = col.size; ao, rough, disp, nor = [im.resize(sz, Image.LANCZOS) if im.size != sz else im for im in (ao, rough, disp, nor)]
        col.save(os.path.join(OUT, f'{key}_c.webp'), quality=a.q, method=4)
        nor.save(os.path.join(OUT, f'{key}_n.webp'), quality=min(95, a.q + 8), method=4)
        Image.merge('RGB', (ao, rough, disp)).save(os.path.join(OUT, f'{key}_m.webp'), quality=a.q, method=4)
        print(key, aid, sz, file=sys.stderr)
    with open(os.path.join(OUT, 'CREDITS.md'), 'w') as f:
        f.write('# Texture credits\n\nAll textures are from [Poly Haven](https://polyhaven.com) and are CC0 (public domain).\n\n')
        for k, v in SETS.items(): f.write(f'- `{k}`: [{v}](https://polyhaven.com/a/{v})\n')

if __name__ == '__main__': main()
