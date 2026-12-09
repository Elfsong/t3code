#!/usr/bin/env python3
"""Render the T4 placeholder app icons (fork-only).

The upstream icons are exported from Icon Composer projects that carry the
T3 mark, which this fork must not ship (see TRADEMARK.md). Until T4 has real
artwork, this script draws a plain geometric "T4" on a rounded square and
writes every tracked icon file in place, at the size and format upstream uses.

Run from the repository root:  python3 fork/generate-placeholder-icons.py
Requires Pillow.
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SS = 4  # supersampling factor for smooth edges

# Glyph geometry in a 100 x 60 unit box. fork/t4-mark.svg and the web
# wordmark component use the same shapes.
T4_POLYGONS = [
    [(0, 0), (44, 0), (44, 12), (0, 12)],  # T bar
    [(16, 12), (28, 12), (28, 60), (16, 60)],  # T stem
    [(76, 0), (88, 0), (88, 60), (76, 60)],  # 4 stem
    [(50, 36), (100, 36), (100, 48), (50, 48)],  # 4 crossbar
    [(74, 0), (88, 0), (63, 36), (50, 36)],  # 4 diagonal
]

VARIANTS = {
    # brand dir: (file prefix map, background, foreground)
    "prod": ("#111111", "#ffffff"),
    "dev": ("#1d4ed8", "#ffffff"),
    "nightly": ("#6d28d9", "#ffffff"),
}

FILES = {
    "prod": {
        "ios": "black-ios-1024.png",
        "macos": "black-macos-1024.png",
        "universal": "black-universal-1024.png",
        "web": "t3-black-web-{}",
        "windows": "t3-black-windows.ico",
    },
    "dev": {
        "ios": "blueprint-ios-1024.png",
        "macos": "blueprint-macos-1024.png",
        "universal": "blueprint-universal-1024.png",
        "web": "blueprint-web-{}",
        "windows": "blueprint-windows.ico",
    },
    "nightly": {
        "ios": "nightly-ios-1024.png",
        "macos": "nightly-macos-1024.png",
        "universal": "nightly-universal-1024.png",
        "web": "nightly-web-{}",
        "windows": "nightly-windows.ico",
    },
}

ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def render(size, bg, fg, *, inset=0, radius_ratio=0.225, full_bleed=False):
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    body = s - 2 * inset * SS
    x0 = y0 = inset * SS
    if full_bleed:
        draw.rectangle([0, 0, s, s], fill=bg)
    else:
        draw.rounded_rectangle(
            [x0, y0, x0 + body - 1, y0 + body - 1], radius=body * radius_ratio, fill=bg
        )
    # Glyph spans 62% of the body width, centred.
    scale = body * 0.62 / 100
    gx = x0 + (body - 100 * scale) / 2
    gy = y0 + (body - 60 * scale) / 2
    for poly in T4_POLYGONS:
        draw.polygon([(gx + x * scale, gy + y * scale) for x, y in poly], fill=fg)
    return img.resize((size, size), Image.LANCZOS)


def main():
    written = []
    for brand, (bg, fg) in VARIANTS.items():
        d = ROOT / "assets" / brand
        f = FILES[brand]
        outputs = {
            f["ios"]: render(1024, bg, fg, full_bleed=True),
            f["universal"]: render(1024, bg, fg),
            f["macos"]: render(1024, bg, fg, inset=100),
            f["web"].format("apple-touch-180.png"): render(180, bg, fg, full_bleed=True),
            f["web"].format("favicon-16x16.png"): render(16, bg, fg),
            f["web"].format("favicon-32x32.png"): render(32, bg, fg),
            f["web"].format("icon-192x192.png"): render(192, bg, fg),
            f["web"].format("icon-512x512.png"): render(512, bg, fg),
        }
        for name, img in outputs.items():
            img.save(d / name, optimize=True)
            written.append(d / name)
        big = render(256, bg, fg)
        for name in (f["windows"], f["web"].format("favicon.ico")):
            big.save(d / name, sizes=ICO_SIZES)
            written.append(d / name)

    # apps/web/public carries copies of the development web icons.
    dev = ROOT / "assets" / "dev"
    public = ROOT / "apps" / "web" / "public"
    for src, dst in {
        "blueprint-web-favicon.ico": "favicon.ico",
        "blueprint-web-favicon-16x16.png": "favicon-16x16.png",
        "blueprint-web-favicon-32x32.png": "favicon-32x32.png",
        "blueprint-web-apple-touch-180.png": "apple-touch-icon.png",
        "blueprint-web-icon-192x192.png": "icon-192x192.png",
        "blueprint-web-icon-512x512.png": "icon-512x512.png",
    }.items():
        (public / dst).write_bytes((dev / src).read_bytes())
        written.append(public / dst)

    for p in written:
        print(p.relative_to(ROOT))


if __name__ == "__main__":
    main()
