#!/usr/bin/env python3
"""Render Wordkeep brand icons from geometric primitives.

Reproduces public/icons/wordkeep-mark.svg with PIL so every PNG stays in
sync without font dependencies. Run from the repository root:

    python3 apps/web/scripts/generate-icons.py

Outputs (all under apps/web/public/icons unless noted):
  icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png (180),
  ../favicon.ico (16/32/48 multi-size).
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

INK = (31, 33, 48, 255)
PRIMARY = (59, 91, 254, 255)
PAPER = (244, 245, 247, 255)

OUT = Path(__file__).resolve().parents[1] / "public" / "icons"
PUBLIC = OUT.parent


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def draw_mark(draw: ImageDraw.ImageDraw, size: int, pad: int) -> None:
    """Draw the Wordkeep mark scaled into a `size`px canvas with `pad`px margin."""
    inner = size - 2 * pad
    s = inner / 512.0
    ox, oy = pad, pad

    def pt(x: float, y: float) -> tuple[float, float]:
        return (ox + x * s, oy + y * s)

    def box(x0: float, y0: float, x1: float, y1: float):
        return (ox + x0 * s, oy + y0 * s, ox + x1 * s, oy + y1 * s)

    border = max(2, round(36 * s))
    # Tile.
    draw.rounded_rectangle(box(34, 34, 478, 478), radius=round(118 * s), fill=PRIMARY, outline=INK, width=border)
    # Bookmark ribbon (paper fill, ink outline drawn as a closed loop).
    ribbon = [pt(181, 148), pt(331, 148), pt(331, 372), pt(256, 308), pt(181, 372)]
    draw.polygon(ribbon, fill=PAPER)
    outline_w = max(2, round(26 * s))
    draw.line(ribbon + ribbon[:1], fill=INK, width=outline_w, joint="curve")
    # W letterform.
    w = [pt(207, 208), pt(227, 292), pt(256, 242), pt(285, 292), pt(305, 208)]
    draw.line(w, fill=INK, width=max(2, round(30 * s)), joint="curve")


def save(path: Path, image: Image.Image) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    print(f"wrote {path} ({image.size[0]}x{image.size[1]})")


def main() -> None:
    # Standard PWA icons keep transparency outside the tile.
    for px in (192, 512):
        img = Image.new("RGBA", (px, px), (0, 0, 0, 0))
        draw_mark(ImageDraw.Draw(img), px, round(px * 0.03))
        save(OUT / f"icon-{px}.png", img)

    # Maskable icon: full-bleed background, mark inside the ~80% safe zone.
    maskable = Image.new("RGBA", (512, 512), PRIMARY)
    draw_mark(ImageDraw.Draw(maskable), 512, 106)
    save(OUT / "maskable-512.png", maskable)

    # Apple touch icon: full-bleed background, no transparency.
    apple = Image.new("RGBA", (180, 180), PRIMARY)
    draw_mark(ImageDraw.Draw(apple), 180, 22)
    save(OUT / "apple-touch-icon.png", apple)

    # Multi-size favicon for older browsers; modern browsers use favicon.svg.
    base = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    draw_mark(ImageDraw.Draw(base), 512, round(512 * 0.03))
    base.save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    print(f"wrote {PUBLIC / 'favicon.ico'} (16/32/48)")


if __name__ == "__main__":
    main()
