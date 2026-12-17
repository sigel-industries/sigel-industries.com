#!/usr/bin/env python3
"""Render report pages for a case study into static/assets/case/<slug>/pN.webp.

Usage: python3 tools/case_images.py <report.pdf> <slug> <page> [<page> ...]
Pages are 1-based. Output width 1100 px, WebP q82, empty paper below the content trimmed. Reference them in the
study YAML as /assets/case/<slug>/pN.webp.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def trim_bottom(img, margin=48):
    """Cut the empty paper below the last content row (keeps the page top and width)."""
    footer = 110  # page footer ("SIGEL · Automatizovaný vizuální audit  1 / 24") is ignored and cut
    gray = img.convert('L').crop((0, 0, img.width, img.height - footer)).point(lambda v: 255 if v < 238 else 0)
    box = gray.getbbox()
    if not box:
        return img
    bottom = min(img.height, box[3] + margin)
    return img.crop((0, 0, img.width, bottom)) if bottom < img.height - 60 else img


def main():
    if len(sys.argv) < 4:
        raise SystemExit(__doc__)
    pdf, slug, pages = Path(sys.argv[1]), sys.argv[2], [int(p) for p in sys.argv[3:]]
    out = ROOT / 'static' / 'assets' / 'case' / slug
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for n in pages:
            base = Path(tmp) / f'p{n}'
            subprocess.run(['pdftoppm', '-f', str(n), '-l', str(n), '-r', '150', '-png', '-singlefile', str(pdf), str(base)], check=True)
            img = Image.open(f'{base}.png').convert('RGB')
            img = img.resize((1100, round(img.height * 1100 / img.width)), Image.LANCZOS)
            img = trim_bottom(img)
            dest = out / f'p{n}.webp'
            img.save(dest, 'WEBP', quality=82, method=6)
            print(f'{dest.relative_to(ROOT)} {img.width}x{img.height} {dest.stat().st_size // 1024} kB')


if __name__ == '__main__':
    main()
