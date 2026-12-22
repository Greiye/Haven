#!/usr/bin/env python3
"""Download the CC0 Poly Haven models Haven uses and write two web-ready LODs per model to assets/models/.

  <key>.glb       full detail, textures resized to WebP
  <key>_lod1.glb  ~12% of the triangles, 512 px textures (used past the near range)

Needs the gltf-transform CLI (npm i -g @gltf-transform/cli, or pass --gt path/to/gltf-transform).
Source: https://polyhaven.com (all assets CC0).
"""
import argparse, json, os, subprocess, sys, tempfile, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'models')
# key -> (Poly Haven id, source resolution, texture size for LOD0)
MODELS = {
    'rocks1': ('rock_moss_set_01', '2k', 2048), 'rocks2': ('rock_moss_set_02', '2k', 2048),
    'log': ('dead_tree_trunk_02', '2k', 2048), 'fern': ('fern_02', '1k', 1024),
}

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'haven-asset-fetch/1.0'})
    with urllib.request.urlopen(req, timeout=300) as r: return r.read()

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--gt', default='gltf-transform'); ap.add_argument('--only', default='')
    a = ap.parse_args(); os.makedirs(OUT, exist_ok=True)
    for key, (aid, res, tsize) in MODELS.items():
        if a.only and key not in a.only.split(','): continue
        files = json.loads(get(f'https://api.polyhaven.com/files/{aid}'))['gltf'][res]['gltf']
        with tempfile.TemporaryDirectory() as tmp:
            src = os.path.join(tmp, os.path.basename(files['url']))
            open(src, 'wb').write(get(files['url']))
            for rel, inc in files['include'].items():
                p = os.path.join(tmp, rel); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(get(inc['url']))
            gt = lambda *args: subprocess.run([a.gt, *args], check=True, stdout=subprocess.DEVNULL)
            base = os.path.join(tmp, 'base.glb'); gt('copy', src, base)
            gt('weld', base, base)
            l0 = os.path.join(OUT, f'{key}.glb'); gt('resize', base, l0, '--width', str(tsize), '--height', str(tsize)); gt('webp', l0, l0, '--quality', '85')
            l1 = os.path.join(OUT, f'{key}_lod1.glb'); gt('simplify', base, l1, '--ratio', '0.12', '--error', '0.05')
            gt('resize', l1, l1, '--width', '512', '--height', '512'); gt('webp', l1, l1, '--quality', '80')
        print(key, aid, os.path.getsize(l0), os.path.getsize(l1), file=sys.stderr)
    with open(os.path.join(OUT, 'CREDITS.md'), 'w') as f:
        f.write('# Model credits\n\nAll models are from [Poly Haven](https://polyhaven.com) and are CC0 (public domain).\n\n')
        for k, (v, _, _) in MODELS.items(): f.write(f'- `{k}`: [{v}](https://polyhaven.com/a/{v})\n')

if __name__ == '__main__': main()
