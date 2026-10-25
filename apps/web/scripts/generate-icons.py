#!/usr/bin/env python3
"""Render the Wordkeep "Wordspark" brand mark from one procedural geometry.

Wordspark: a bloom of ten seeded, tapered petals radiating from the center —
each petal a "word encounter", with the north petal slightly longer to echo
the old bookmark. Geometry is computed once here and shared by every asset
(PNG, SVG, favicon, and the TSX module). The palettes mirror the CSS tokens
and are checked for minimum tile contrast.

Run from the repository root:

    python3 apps/web/scripts/generate-icons.py

Outputs (all under apps/web/public unless noted):
  icons/wordkeep-mark.svg          — default tile mark (Studio light)
  favicon.svg                      — default simplified-bloom favicon
  favicon.ico                      — 48/32/16, simplified at small sizes
  icons/icon-192.png, icon-512.png — default skin PWA icons
  icons/maskable-512.png           — full-bleed safe-zone icon
  icons/apple-touch-icon.png       — 180 full-bleed Studio light
  icons/favicon-{skin}-{mode}.svg  — per-skin favicon for theme sync
  icons/favicon-{skin}-{mode}.png  — per-skin 32px alternate favicon
  ../src/components/brand/wordspark-paths.ts — path and tile data for the React mark
"""

from __future__ import annotations

import math
import re
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "public" / "icons"
PUBLIC = OUT.parent
TSX = Path(__file__).resolve().parents[1] / "src" / "components" / "brand" / "wordspark-paths.ts"
CSS = Path(__file__).resolve().parents[1] / "src" / "styles" / "globals.css"

# Tile geometry in the 512 design space.
TILE = (20, 20, 492, 492)
TILE_RADIUS = 136

# Per-skin ink + spark bloom, mirrored from src/styles/globals.css. The bloom
# is `--spark-bloom` where defined (dark blocks inherit the light block's value),
# otherwise `--primary`. The default (icon set, favicon.svg, wordkeep-mark.svg)
# is the Studio skin.
# skin → {mode → (ink, bloom)}
PALETTES: dict[str, dict[str, tuple[tuple[int, ...], tuple[int, ...]]]] = {
    "studio": {
        "light": ((0x2B, 0x3A, 0x30, 255), (0xB4, 0xD0, 0xAE, 255)),
        "dark": ((0x0F, 0x13, 0x0E, 255), (0xB4, 0xD0, 0xAE, 255)),
    },
    "terminal": {
        "light": ((0x12, 0x20, 0x16, 255), (0xA3, 0xE6, 0x35, 255)),
        "dark": ((0x1B, 0x2A, 0x20, 255), (0xB7, 0xFF, 0x3C, 255)),
    },
    "album": {
        "light": ((0x1B, 0x17, 0x13, 255), (0xFF, 0xD4, 0x3B, 255)),
        "dark": ((0x5A, 0x51, 0x42, 255), (0xFF, 0xD4, 0x3B, 255)),
    },
    "garden": {
        "light": ((0x15, 0x32, 0x38, 255), (0x5D, 0xB8, 0xE6, 255)),
        "dark": ((0x0B, 0x20, 0x29, 255), (0x7F, 0xD0, 0xF5, 255)),
    },
    "editorial": {
        "light": ((0x22, 0x22, 0x22, 255), (0x42, 0x63, 0xEB, 255)),
        "dark": ((0x1F, 0x1D, 0x19, 255), (0x8E, 0xA1, 0xFF, 255)),
    },
    "cinema": {
        "light": ((0x2B, 0x1B, 0x11, 255), (0xE0, 0xA6, 0x4F, 255)),
        "dark": ((0x09, 0x06, 0x04, 255), (0xF0, 0xBD, 0x6E, 255)),
    },
    "midnight": {
        "light": ((0x0D, 0x14, 0x12, 255), (0xB8, 0xE6, 0x3A, 255)),
        "dark": ((0x07, 0x09, 0x09, 255), (0xC8, 0xF3, 0x1E, 255)),
    },
}
DEFAULT_SKIN = "studio"
SKIN_ORDER = ("studio", "terminal", "album", "garden", "editorial", "cinema", "midnight")
MODE_ORDER = ("light", "dark")
CSS_SELECTORS = {
    ("terminal", "light"): ":root",
    ("terminal", "dark"): ".dark",
    ("album", "light"): '[data-skin="album"]',
    ("album", "dark"): '[data-skin="album"].dark',
    ("garden", "light"): '[data-skin="garden"]',
    ("garden", "dark"): '[data-skin="garden"].dark',
    ("editorial", "light"): '[data-skin="editorial"]',
    ("editorial", "dark"): '[data-skin="editorial"].dark',
    ("studio", "light"): '[data-skin="studio"]',
    ("studio", "dark"): '[data-skin="studio"].dark',
    ("cinema", "light"): '[data-skin="cinema"]',
    ("cinema", "dark"): '[data-skin="cinema"].dark',
    ("midnight", "light"): '[data-skin="midnight"]',
    ("midnight", "dark"): '[data-skin="midnight"].dark',
}


def petal(r0: float, w0: float, length: float, wtip: float) -> list[tuple[float, float]]:
    """Points for one petal along +x from the bloom origin: a tapered wedge
    with a rounded outer cap and a soft inner cap."""
    points: list[tuple[float, float]] = []
    shoulder = length - wtip
    # Inner cap: semicircle around (r0, 0), bulging back toward the center.
    for deg in range(90, 271, 15):
        phi = math.radians(deg)
        points.append((r0 + w0 * math.cos(phi), w0 * math.sin(phi)))
    # Outer cap: semicircle around (shoulder, 0), radius wtip, facing out.
    for deg in range(-90, 91, 15):
        phi = math.radians(deg)
        points.append((shoulder + wtip * math.cos(phi), wtip * math.sin(phi)))
    return points


def rotate(points: list[tuple[float, float]], theta_deg: float, center: tuple[float, float]) -> list[tuple[float, float]]:
    theta = math.radians(theta_deg)
    cos, sin = math.cos(theta), math.sin(theta)
    cx, cy = center
    return [(cx + x * cos - y * sin, cy + x * sin + y * cos) for x, y in points]


# Ten seeded petals. Index 0 is the north (bookmark-echo) petal: longest and
# perfectly vertical. Lengths swing between 156 and 216 of a ~236 tile radius
# and everything drifts by small fixed offsets, so the bloom reads organic
# rather than machined — deterministic, no PRNG.
FULL_PETALS = [(r0, w0, length, wtip) for r0, w0, length, wtip in zip(
    (9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.0),
    (12.0, 9.0, 10.0, 12.0, 9.0, 11.0, 10.0, 12.0, 9.0, 10.0),
    (216.0, 168.0, 196.0, 158.0, 186.0, 172.0, 198.0, 156.0, 192.0, 178.0),
    (30.0, 24.0, 28.0, 23.0, 27.0, 31.0, 25.0, 29.0, 24.0, 28.0),
)]
FULL_ANGLES = [
    -90.0 + i * 36.0 + jitter
    for i, jitter in enumerate((0.0, -6.0, 5.0, -4.0, 7.0, -5.0, 4.0, -7.0, 6.0, -3.0))
]

# Simplified six-petal bloom for tiny canvases (favicon 16/32).
SIMPLE_PETALS = [(r0, w0, length, wtip) for r0, w0, length, wtip in zip(
    (6.0, 6.0, 6.0, 6.0, 6.0, 6.0),
    (14.0, 13.0, 14.0, 12.0, 14.0, 13.0),
    (208.0, 150.0, 176.0, 148.0, 170.0, 152.0),
    (34.0, 30.0, 33.0, 29.0, 32.0, 31.0),
)]
SIMPLE_ANGLES = [-90.0 + i * 60.0 + jitter for i, jitter in enumerate((0.0, -4.0, 3.0, -2.0, 4.0, -3.0))]


def petals_xy(petal_defs, angles) -> list[list[tuple[float, float]]]:
    """All petal polygons in 512 design space, centered at (256, 256)."""
    return [rotate(petal(r0, w0, length, wtip), angle, (256.0, 256.0))
            for (r0, w0, length, wtip), angle in zip(petal_defs, angles)]


FULL_RAYS = petals_xy(FULL_PETALS, FULL_ANGLES)
SIMPLE_RAYS = petals_xy(SIMPLE_PETALS, SIMPLE_ANGLES)


def path_data(rays: list[list[tuple[float, float]]]) -> str:
    """One <path> d string for the whole bloom; every petal a closed subpath."""
    parts = []
    for ray in rays:
        commands = [f"M {ray[0][0]:.1f} {ray[0][1]:.1f}"]
        commands += [f"L {x:.1f} {y:.1f}" for x, y in ray[1:]]
        commands.append("Z")
        parts.append(" ".join(commands))
    return " ".join(parts)


def hex_color(rgb: tuple[int, ...]) -> str:
    return "#{:02x}{:02x}{:02x}".format(*rgb[:3])


def relative_luminance(rgb: tuple[int, ...]) -> float:
    channels = []
    for value in rgb[:3]:
        channel = value / 255
        channels.append(
            channel / 12.92 if channel <= 0.03928 else ((channel + 0.055) / 1.055) ** 2.4
        )
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]


def contrast_ratio(a: tuple[int, ...], b: tuple[int, ...]) -> float:
    high, low = sorted((relative_luminance(a), relative_luminance(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def check_palette_contrast() -> None:
    """Fail loudly if a bloom stops reading against its tile (3:1 minimum)."""
    for skin in SKIN_ORDER:
        for mode in MODE_ORDER:
            ink, bloom = PALETTES[skin][mode]
            ratio = contrast_ratio(bloom, ink)
            if ratio < 3.0:
                raise SystemExit(f"{skin}/{mode}: tile contrast {ratio:.2f}:1 is below the 3:1 minimum")


HEX_COLOR = re.compile(r"#[0-9a-fA-F]{3,8}")


def hex_to_rgba(value: str) -> tuple[int, int, int, int]:
    digits = value.strip().lstrip("#")
    if len(digits) in (3, 4):
        digits = "".join(digit * 2 for digit in digits)
    if len(digits) == 6:
        digits += "ff"
    if len(digits) != 8 or not HEX_COLOR.fullmatch(f"#{digits}"):
        raise SystemExit(f"globals.css: {value!r} is not a hex color")
    red, green, blue, alpha = (int(digits[i:i + 2], 16) for i in range(0, 8, 2))
    return red, green, blue, alpha


def css_block(css: str, selector: str) -> str:
    """The declarations inside the first top-level `selector { … }` block."""
    match = re.search(rf"^{re.escape(selector)}\s*\{{", css, re.MULTILINE)
    if match is None:
        raise SystemExit(f"globals.css: missing {selector} token block")
    depth = 0
    for index in range(match.end() - 1, len(css)):
        if css[index] == "{":
            depth += 1
        elif css[index] == "}":
            depth -= 1
            if depth == 0:
                return css[match.end():index]
    raise SystemExit(f"globals.css: unterminated {selector} token block")


def css_color(block: str, name: str) -> str | None:
    match = re.search(rf"^\s*{re.escape(name)}\s*:\s*(#[0-9a-fA-F]{{3,8}})\s*;", block, re.MULTILINE)
    return match.group(1) if match else None


def check_css_palette() -> None:
    """Keep PALETTES and the skin token blocks from drifting apart."""
    css = re.sub(r"/\*.*?\*/", "", CSS.read_text(encoding="utf-8"), flags=re.DOTALL)
    blocks = {key: css_block(css, selector) for key, selector in CSS_SELECTORS.items()}
    mismatches = []
    for (skin, mode), selector in CSS_SELECTORS.items():
        block = blocks[(skin, mode)]
        ink = css_color(block, "--ink")
        primary = css_color(block, "--primary")
        bloom = css_color(block, "--spark-bloom")
        if bloom is None:
            # A dark block inherits --spark-bloom from its skin's light block:
            # both selectors match the same root element.
            bloom = css_color(blocks[(skin, "light")], "--spark-bloom")
        bloom = bloom or primary
        if ink is None or bloom is None:
            missing = ", ".join(name for name, value in (("--ink", ink), ("--primary", primary)) if value is None)
            raise SystemExit(f"globals.css: {selector} is missing {missing}")
        actual = (hex_to_rgba(ink), hex_to_rgba(bloom))
        if actual != PALETTES[skin][mode]:
            expected_ink, expected_bloom = PALETTES[skin][mode]
            mismatches.append(
                f"  {skin}/{mode} ({selector}): css {ink}/{bloom} "
                f"!= PALETTES {hex_color(expected_ink)}/{hex_color(expected_bloom)}"
            )
    if mismatches:
        raise SystemExit("globals.css and PALETTES disagree:\n" + "\n".join(mismatches))


def bloom_reach(rays: list[list[tuple[float, float]]]) -> float:
    """Longest petal reach from the bloom center in the 512 design space."""
    return max(math.hypot(x - 256.0, y - 256.0) for ray in rays for x, y in ray)


def render_bloom(px: int, rays: list[list[tuple[float, float]]], accent: tuple[int, ...],
                 ink: tuple[int, ...] | None = None, bleed: bool = False, inset: int = 0) -> Image.Image:
    """Render the mark at `px`. With `ink` a tile is drawn (rounded for the
    transparent tile icons, square-edge full-bleed for platform icons).
    Tile renders scale the 512 design one-to-one; full-bleed renders grow the
    bloom to fill `inset`-padded inner box instead."""
    supersample = 4 if px >= 64 else 8
    base = px * supersample
    img = Image.new("RGBA", (base, base), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    s = base / 512.0

    if ink is not None:
        if bleed:
            draw.rectangle((0, 0, base, base), fill=ink)
        else:
            x0, y0, x1, y1 = (value * s for value in TILE)
            draw.rounded_rectangle((x0, y0, x1, y1), radius=TILE_RADIUS * s, fill=ink)

    center = base / 2.0
    scale = ((base - 2 * inset * supersample) / 2 * 0.92 / bloom_reach(rays)
             if bleed else s)
    for ray in rays:
        scaled = [(center + (x - 256) * scale, center + (y - 256) * scale) for x, y in ray]
        draw.polygon(scaled, fill=accent)
    return img.resize((px, px), Image.LANCZOS)


def save(path: Path, image: Image.Image) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    print(f"wrote {path} ({image.size[0]}x{image.size[1]})")


def write_svg(path: Path, rays: list[list[tuple[float, float]]], ink_hex: str,
              accent_hex: str, aria: str, bleed: bool) -> None:
    x0, y0, x1, y1 = TILE
    body = (f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" rx="{TILE_RADIUS}" fill="{ink_hex}"/>'
            if not bleed else f'<rect width="512" height="512" fill="{ink_hex}"/>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="{aria}">\n'
           f'  {body}\n'
           f'  <path d="{path_data(rays)}" fill="{accent_hex}"/>\n'
           f'</svg>\n')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(svg)
    print(f"wrote {path} ({len(svg)} bytes)")


def write_tsx(full_path: str) -> None:
    TSX.parent.mkdir(parents=True, exist_ok=True)
    x0, y0, x1, y1 = TILE
    tile = f'{{ x: {x0}, y: {y0}, width: {x1 - x0}, height: {y1 - y0}, rx: {TILE_RADIUS} }}'
    lines = [
        "// AUTO-GENERATED by apps/web/scripts/generate-icons.py — do not edit by hand.",
        "// Wordspark bloom and tile geometry, shared by the SVG favicons and the",
        "// React mark so every surface stays in sync. Coordinates live in a 512 design space.",
        f'export const WORDSPARK_PATH_FULL = "{full_path}";',
        "",
        f"export const WORDSPARK_TILE = {tile} as const;",
        "",
    ]
    TSX.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {TSX}")


def main() -> None:
    check_css_palette()
    check_palette_contrast()
    default_ink, default_accent = PALETTES[DEFAULT_SKIN]["light"]
    full_path = path_data(FULL_RAYS)
    write_tsx(full_path)

    # Brand tile SVGs (default skin, full bloom).
    write_svg(OUT / "wordkeep-mark.svg", FULL_RAYS, hex_color(default_ink),
              hex_color(default_accent), "Wordkeep mark", bleed=False)

    # Favicon SVG prefers the simplified bloom for tab-size clarity.
    write_svg(PUBLIC / "favicon.svg", SIMPLE_RAYS, hex_color(default_ink),
              hex_color(default_accent), "Wordkeep favicon", bleed=False)
    for skin in SKIN_ORDER:
        for mode in MODE_ORDER:
            ink, accent = PALETTES[skin][mode]
            write_svg(OUT / f"favicon-{skin}-{mode}.svg", SIMPLE_RAYS,
                      hex_color(ink), hex_color(accent), "Wordkeep favicon", bleed=False)
            save(OUT / f"favicon-{skin}-{mode}.png",
                 render_bloom(32, SIMPLE_RAYS, accent, ink))

    # Standard PWA icons keep transparency outside the tile (its margin is
    # part of the 512 design); supersampling handles the anti-aliasing.
    for px in (192, 512):
        save(OUT / f"icon-{px}.png",
             render_bloom(px, FULL_RAYS, default_accent, default_ink))

    # Maskable icon: full-bleed background, bloom inside the ~80% safe zone.
    save(OUT / "maskable-512.png",
         render_bloom(512, FULL_RAYS, default_accent, default_ink, bleed=True, inset=104))

    # Apple touch icon: full-bleed background, no transparency.
    save(OUT / "apple-touch-icon.png",
         render_bloom(180, FULL_RAYS, default_accent, default_ink, bleed=True, inset=20))

    # Multi-size favicon: full bloom at 48, simplified at 16 and 32.
    base = render_bloom(48, FULL_RAYS, default_accent, default_ink)
    mid = render_bloom(32, SIMPLE_RAYS, default_accent, default_ink)
    small = render_bloom(16, SIMPLE_RAYS, default_accent, default_ink)
    target = PUBLIC / "favicon.ico"
    try:
        base.save(target, format="ICO", append_images=[mid, small],
                  sizes=[(48, 48), (32, 32), (16, 16)])
    except Exception as error:  # Old Pillow without ICO append_images.
        print(f"append_images unsupported ({error}); scaling one source instead")
        base.save(target, sizes=[(48, 48), (32, 32), (16, 16)])
    print(f"wrote {target} (16/32/48)")


if __name__ == "__main__":
    main()
