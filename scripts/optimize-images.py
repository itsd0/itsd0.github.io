#!/usr/bin/env python3
"""Resize question images to max 600px wide and write WebP + JPEG plus data/images.json."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DST = ROOT / "images"
META = ROOT / "data" / "images.json"
MAX_W = 600
RAWGEEK = "https://github.com/Rawgeek/thai-driving-test.git"

# Map original bank filenames (as stored in questions.json) to stems.
def stem_of(name: str) -> str:
    return re.sub(r"\.(png|jpe?g|webp)$", "", name, flags=re.I)


def find_source_dir() -> Path | None:
    for candidate in (
        Path("/tmp/edriver-images-original"),
        ROOT / "images-src",
        Path("/tmp/tdt/web/images/sd"),
    ):
        if candidate.is_dir() and any(candidate.iterdir()):
            return candidate
    return None


def fetch_rawgeek(dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        shutil.rmtree(dest)
    subprocess.check_call(["git", "clone", "--depth", "1", RAWGEEK, str(dest)])
    return dest / "web" / "images" / "sd"


def optimize(src_dir: Path) -> dict:
    DST.mkdir(parents=True, exist_ok=True)
    # remove leftover unoptimized originals from the destination
    for p in list(DST.iterdir()):
        if p.suffix.lower() in {".png"} or p.name.endswith("-scaled.jpg") and not (DST / (stem_of(p.name) + ".webp")).exists():
            pass  # cleaned after write
    dims = {}
    files = [
        p
        for p in sorted(src_dir.iterdir())
        if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    ]
    for p in files:
        im = Image.open(p)
        if im.mode in ("P", "LA"):
            im = im.convert("RGBA")
        if getattr(im, "is_animated", False):
            im.seek(0)
            im = im.copy()
        w, h = im.size
        if w > MAX_W:
            h = max(1, round(h * MAX_W / w))
            w = MAX_W
            im = im.resize((w, h), Image.Resampling.LANCZOS)
        stem = stem_of(p.name)
        rgb = im.convert("RGB")
        jpg_path = DST / f"{stem}.jpg"
        rgb.save(jpg_path, "JPEG", quality=80, optimize=True, progressive=True)
        webp_path = DST / f"{stem}.webp"
        save_im = im if im.mode in ("RGB", "RGBA") else rgb
        save_im.save(webp_path, "WEBP", quality=78, method=4)
        dims[p.name] = {"w": w, "h": h, "stem": stem}
    META.parent.mkdir(parents=True, exist_ok=True)
    META.write_text(json.dumps(dims, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    print(f"optimized {len(dims)} images -> {DST} + {META}")
    return dims


def main() -> int:
    src = find_source_dir()
    tmp = None
    if src is None:
        tmp = Path(tempfile.mkdtemp(prefix="tdt-"))
        src = fetch_rawgeek(tmp / "repo")
    try:
        optimize(src)
    finally:
        if tmp and tmp.exists():
            shutil.rmtree(tmp, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
