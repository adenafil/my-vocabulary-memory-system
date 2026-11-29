#!/usr/bin/env python3
"""Render the Wordkeep brand marks and install identity from procedural geometry.

Wordspark: a bloom of ten seeded, tapered petals radiating from the center —
each petal a "word encounter", with the north petal slightly longer to echo
the old bookmark. Sakura: five notched petals around a center, the mark for the
Sakura skin and its install identity. Geometry is computed once here and
shared by every asset (PNG, SVG, favicon, manifest, and the TSX modules). The
palettes mirror the CSS tokens and are checked for minimum tile contrast.

Run from the repository root:

    python3 apps/web/scripts/generate-icons.py

Outputs (all under apps/web/public unless noted):
  icons/wordkeep-mark.svg          — default tile mark (Album light)
  favicon.svg                      — default simplified Wordspark favicon
  favicon.ico                      — 48/32/16, simplified at small sizes
  icons/pwa/wordkeep-{skin}-{mode}-{192,512}.png — per-theme install icons
  icons/pwa/wordkeep-{skin}-{mode}-maskable-512.png
  icons/pwa/apple-touch-{skin}-{mode}.png
  icons/icon-192.png, icon-512.png — legacy default PWA icons (Album)
  icons/maskable-512.png           — legacy full-bleed safe-zone icon
  icons/apple-touch-icon.png       — legacy 180 full-bleed Album light
  icons/favicon-{skin}-{mode}.svg  — per-skin favicon for theme sync
  icons/favicon-{skin}-{mode}.png  — per-skin 32px alternate favicon
  manifests/{skin}-{mode}.webmanifest — per-theme install manifests
  manifest.webmanifest             — default Album light manifest
  ../src/components/brand/wordspark-paths.ts — Wordspark path and tile data
  ../src/components/brand/sakura-paths.ts — Sakura path and center data
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "public" / "icons"
PUBLIC = OUT.parent
PWA_ICONS = OUT / "pwa"
MANIFESTS = PUBLIC / "manifests"
TSX = Path(__file__).resolve().parents[1] / "src" / "components" / "brand" / "wordspark-paths.ts"
SAKURA_TSX = Path(__file__).resolve().parents[1] / "src" / "components" / "brand" / "sakura-paths.ts"
CSS = Path(__file__).resolve().parents[1] / "src" / "styles" / "globals.css"

# Tile geometry in the 512 design space.
TILE = (20, 20, 492, 492)
TILE_RADIUS = 136
SAKURA_CENTER_RADIUS = 16.0

# Per-skin ink + spark bloom, mirrored from src/styles/globals.css. The bloom
# is `--spark-bloom` where defined (dark blocks inherit the light block's value),
# otherwise `--primary`. The default (icon set, favicon.svg, wordkeep-mark.svg)
# is the Album skin.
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
        "light": ((0x00, 0x00, 0x00, 255), (0xFF, 0xD2, 0x3F, 255)),
        "dark": ((0x00, 0x00, 0x00, 255), (0xFF, 0xD2, 0x3F, 255)),
    },
    "broadsheet": {
        "light": ((0x12, 0x12, 0x12, 255), (0xF2, 0xF2, 0xF2, 255)),
        "dark": ((0x12, 0x12, 0x12, 255), (0x9A, 0xB8, 0xD8, 255)),
    },
    "cinema": {
        "light": ((0x2B, 0x1B, 0x11, 255), (0xE0, 0xA6, 0x4F, 255)),
        "dark": ((0x09, 0x06, 0x04, 255), (0xF0, 0xBD, 0x6E, 255)),
    },
    "midnight": {
        "light": ((0x0D, 0x14, 0x12, 255), (0xB8, 0xE6, 0x3A, 255)),
        "dark": ((0x07, 0x09, 0x09, 255), (0xC8, 0xF3, 0x1E, 255)),
    },
    "sakura": {
        "light": ((0x3A, 0x2F, 0x35, 255), (0xD9, 0x8F, 0xA3, 255)),
        "dark": ((0x14, 0x0F, 0x1C, 255), (0xE9, 0xB3, 0xC1, 255)),
    },
}
DEFAULT_SKIN = "album"
SKIN_ORDER = ("sakura", "studio", "terminal", "album", "broadsheet", "cinema", "midnight")
MODE_ORDER = ("light", "dark")
CSS_SELECTORS = {
    ("terminal", "light"): ":root",
    ("terminal", "dark"): ".dark",
    ("album", "light"): '[data-skin="album"]',
    ("album", "dark"): '[data-skin="album"].dark',
    ("broadsheet", "light"): '[data-skin="broadsheet"]',
    ("broadsheet", "dark"): '[data-skin="broadsheet"].dark',
    ("studio", "light"): '[data-skin="studio"]',
    ("studio", "dark"): '[data-skin="studio"].dark',
    ("cinema", "light"): '[data-skin="cinema"]',
    ("cinema", "dark"): '[data-skin="cinema"].dark',
    ("midnight", "light"): '[data-skin="midnight"]',
    ("midnight", "dark"): '[data-skin="midnight"].dark',
    ("sakura", "light"): '[data-skin="sakura"]',
    ("sakura", "dark"): '[data-skin="sakura"].dark',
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


def sakura_petal(length: float, r0: float, valley: float, notch_depth: float,
                 notch_width: float) -> list[tuple[float, float]]:
    """One five-petal sakura petal along +x, from the center to a notched rim.

    The outer edge is a broad lobe that falls into a valley at ±36°, so five
    petals meet without seams; the Gaussian dip at the middle of the lobe is
    the sakura notch. A narrow base closes the petal around the center.
    """
    points: list[tuple[float, float]] = []
    steps = 48
    for index in range(steps + 1):
        u = -1.0 + 2.0 * index / steps
        angle = math.radians(u * 36.0)
        outer = valley + (1.0 - valley) * math.cos(u * math.pi / 2.0) ** 0.7
        dip = notch_depth * math.exp(-((u / notch_width) ** 2))
        radius = length * outer - dip
        points.append((radius * math.cos(angle), radius * math.sin(angle)))
    for index in range(13):
        angle = math.radians(36.0 - 72.0 * index / 12.0)
        points.append((r0 * math.cos(angle), r0 * math.sin(angle)))
    return points


# Broadsheet's install identity is a blackletter W, not the Wordspark bloom.
# The outline is the "W" from UnifrakturMaguntia (SIL OFL 1.1), flattened into
# this 512 design space and embedded so icon generation stays Pillow-only.
BROADSHEET_W_PATH = (
    "M148.0 252.2Q168.5 251.3 181.9 262.9Q184.7 265.5 186.7 263.9Q188.8 262.3 186.8 260.1Q169.8 243.6 151.1 244.3Q127.3 244.8 112.3 260.4Q97.2 276.0 97.1 301.5Q95.7 327.8 117.3 347.6Q138.9 367.3 170.2 367.3Q204.9 367.3 226.6 344.2Q228.8 342.2 230.4 344.5Q245.3 367.9 255.0 368.3Q264.6 368.7 280.8 346.5Q282.4 344.2 284.6 346.0Q287.6 349.1 289.3 350.6Q311.3 370.7 341.5 367.9Q371.7 365.1 385.4 338.3Q389.5 329.8 391.7 321.9Q393.9 314.1 401.5 309.6Q405.7 307.1 405.7 305.0Q405.7 302.9 403.0 302.3Q392.8 300.0 383.1 293.6Q372.7 282.6 376.5 273.0Q380.3 263.3 396.5 251.9Q417.0 236.9 414.8 215.3Q412.6 193.7 389.8 171.8Q360.9 143.8 335.8 143.7Q310.7 143.5 290.6 164.5Q280.6 174.8 268.6 166.6Q235.7 140.9 214.1 145.3Q192.4 149.6 178.0 169.7Q154.6 201.9 127.8 185.3Q124.3 182.9 122.5 185.0Q120.8 187.0 123.4 189.3Q144.7 207.8 160.0 212.4Q175.2 217.0 187.1 212.7Q188.9 212.1 189.8 213.3Q201.5 226.5 208.6 243.4Q215.7 260.3 214.8 279.0Q213.7 298.6 197.3 318.9Q180.9 339.2 153.3 336.9Q136.9 335.4 123.2 324.5Q109.4 313.5 108.5 295.7Q108.3 277.9 118.8 265.5Q129.3 253.0 148.0 252.2Z"
    "M368.6 293.3Q358.9 300.4 354.1 309.6Q349.3 318.7 344.8 328.1Q335.0 347.4 319.8 352.7Q304.6 358.1 294.6 347.1Q284.4 336.0 284.8 321.8Q285.2 307.6 300.2 287.1Q317.1 263.3 318.8 244.1Q320.4 224.9 306.3 204.8Q305.2 203.4 305.5 202.4Q305.8 201.3 307.8 201.0Q314.4 199.3 323.2 191.7Q346.6 166.0 361.3 165.0Q375.9 164.0 384.6 175.0Q391.0 183.1 389.7 193.8Q388.4 204.6 363.8 224.6Q330.0 251.3 354.5 276.3Q361.9 283.7 368.8 289.2Q369.7 290.1 369.7 291.2Q369.7 292.4 368.6 293.3Z"
    "M234.1 334.6Q249.0 310.8 242.9 279.3Q239.2 260.4 225.0 243.0Q210.7 225.5 195.6 211.9Q193.6 209.7 195.9 208.0Q202.9 203.3 212.0 193.2Q227.1 175.9 241.6 170.4Q256.1 165.0 275.7 181.8Q294.4 197.8 289.7 217.1Q285.0 236.4 271.0 256.6Q255.4 279.3 258.3 299.2Q261.1 319.1 275.9 336.9Q277.3 338.3 275.9 340.1Q264.0 353.0 254.5 352.6Q245.0 352.1 234.1 337.4Q233.2 336.0 234.1 334.6Z"
)

SAKURA_FULL_SPEC = (214.0, 14.0, 0.66, 10.0, 0.08)
SAKURA_SIMPLE_SPEC = (210.0, 13.0, 0.64, 12.0, 0.09)
SAKURA_ANGLES = [-90.0 + index * 72.0 for index in range(5)]


def sakura_rays(spec: tuple[float, float, float, float, float]) -> list[list[tuple[float, float]]]:
    return [rotate(sakura_petal(*spec), angle, (256.0, 256.0)) for angle in SAKURA_ANGLES]


SAKURA_FULL_RAYS = sakura_rays(SAKURA_FULL_SPEC)
SAKURA_SIMPLE_RAYS = sakura_rays(SAKURA_SIMPLE_SPEC)


def parse_svg_path(path: str) -> list[list[tuple[float, float]]]:
    """Flatten an M/Q/Z outline into polygons. The embedded W uses only those
    commands, so a full SVG path parser would be dead weight."""
    contours: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    cursor = (0.0, 0.0)
    for command, raw in re.findall(r"([MQZ])([^MQZ]*)", path):
        values = [float(value) for value in re.findall(r"-?\d+(?:\.\d+)?", raw)]
        if command == "M":
            if current:
                contours.append(current)
            cursor = (values[0], values[1])
            current = [cursor]
        elif command == "Q":
            for index in range(0, len(values), 4):
                control_x, control_y, end_x, end_y = values[index:index + 4]
                start_x, start_y = cursor
                for step in range(1, 11):
                    t = step / 10
                    inverse = 1 - t
                    current.append((
                        inverse * inverse * start_x + 2 * inverse * t * control_x + t * t * end_x,
                        inverse * inverse * start_y + 2 * inverse * t * control_y + t * t * end_y,
                    ))
                cursor = (end_x, end_y)
        elif command == "Z" and current:
            contours.append(current)
            current = []
    if current:
        contours.append(current)
    return contours


BROADSHEET_W_CONTOURS = parse_svg_path(BROADSHEET_W_PATH)


def mark_reach(contours: list[list[tuple[float, float]]]) -> float:
    """Farthest outline point from the 512-space center."""
    return max(math.hypot(x - 256.0, y - 256.0) for contour in contours for x, y in contour)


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


def check_center_contrast(blocks: dict[tuple[str, str], str]) -> None:
    """The blossom heart must stay readable against the bloom (3:1 minimum)."""
    for mode in MODE_ORDER:
        bloom = PALETTES["sakura"][mode][1]
        center = hex_to_rgba(center_color(blocks, "sakura", mode))
        ratio = contrast_ratio(center, bloom)
        if ratio < 3.0:
            raise SystemExit(f"sakura/{mode}: heart contrast {ratio:.2f}:1 is below the 3:1 minimum")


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


def read_css_blocks() -> dict[tuple[str, str], str]:
    css = re.sub(r"/\*.*?\*/", "", CSS.read_text(encoding="utf-8"), flags=re.DOTALL)
    return {key: css_block(css, selector) for key, selector in CSS_SELECTORS.items()}


def check_css_palette(blocks: dict[tuple[str, str], str]) -> None:
    """Keep PALETTES and the skin token blocks from drifting apart."""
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


def manifest_colors(blocks: dict[tuple[str, str], str], skin: str, mode: str) -> tuple[str, str]:
    """Manifest theme/background colors, read from the same token block as the
    app so an install never disagrees with the first painted frame."""
    block = blocks[(skin, mode)]
    background = css_color(block, "--background")
    if background is None:
        raise SystemExit(f"globals.css: {CSS_SELECTORS[(skin, mode)]} is missing --background")
    return background, background


def center_color(blocks: dict[tuple[str, str], str], skin: str, mode: str) -> str:
    """Sakura's center uses the primary ink so the blossom keeps a readable
    heart in both registers; the signal tones were too close to the bloom."""
    center = css_color(blocks[(skin, mode)], "--primary-foreground")
    if center is None:
        raise SystemExit(f"globals.css: {CSS_SELECTORS[(skin, mode)]} is missing --primary-foreground")
    return center


def bloom_reach(rays: list[list[tuple[float, float]]]) -> float:
    """Longest petal reach from the bloom center in the 512 design space."""
    return max(math.hypot(x - 256.0, y - 256.0) for ray in rays for x, y in ray)


def render_bloom(px: int, rays: list[list[tuple[float, float]]], accent: tuple[int, ...],
                 ink: tuple[int, ...] | None = None, bleed: bool = False, inset: int = 0,
                 center: tuple[int, ...] | None = None,
                 center_radius: float = SAKURA_CENTER_RADIUS) -> Image.Image:
    """Render the mark at `px`. With `ink` a tile is drawn (rounded for the
    transparent tile icons, square-edge full-bleed for platform icons).
    Tile renders scale the 512 design one-to-one; full-bleed renders grow the
    bloom to fill `inset`-padded inner box instead. A `center` dot completes
    the sakura blossom without changing the Wordspark mark."""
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

    center_px = base / 2.0
    scale = ((base - 2 * inset * supersample) / 2 * 0.92 / bloom_reach(rays)
             if bleed else s)
    for ray in rays:
        scaled = [(center_px + (x - 256) * scale, center_px + (y - 256) * scale) for x, y in ray]
        draw.polygon(scaled, fill=accent)
    if center is not None:
        radius = center_radius * scale
        draw.ellipse((center_px - radius, center_px - radius, center_px + radius, center_px + radius), fill=center)
    return img.resize((px, px), Image.LANCZOS)


def render_letter(px: int, contours: list[list[tuple[float, float]]], accent: tuple[int, ...],
                  ink: tuple[int, ...] | None = None, bleed: bool = False,
                  inset: int = 0) -> Image.Image:
    """Render an outlined letter with the same tile/bleed grammar as the
    blooms. Contours are combined even-odd so counters stay open."""
    supersample = 4 if px >= 64 else 8
    base = px * supersample
    img = Image.new("RGBA", (base, base), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if ink is not None:
        if bleed:
            draw.rectangle((0, 0, base, base), fill=ink)
        else:
            x0, y0, x1, y1 = (value * (base / 512.0) for value in TILE)
            draw.rounded_rectangle((x0, y0, x1, y1), radius=TILE_RADIUS * (base / 512.0), fill=ink)

    center_px = base / 2.0
    scale = ((base - 2 * inset * supersample) / 2 * 0.92 / mark_reach(contours)
             if bleed else base / 512.0)
    mask = Image.new("L", (base, base), 0)
    for contour in contours:
        layer = Image.new("L", (base, base), 0)
        ImageDraw.Draw(layer).polygon(
            [(center_px + (x - 256) * scale, center_px + (y - 256) * scale) for x, y in contour],
            fill=255,
        )
        mask = ImageChops.difference(mask, layer)
    img.paste(Image.new("RGBA", (base, base), accent), (0, 0), mask)
    return img.resize((px, px), Image.LANCZOS)


def save(path: Path, image: Image.Image) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    print(f"wrote {path} ({image.size[0]}x{image.size[1]})")


def write_svg(path: Path, rays: list[list[tuple[float, float]]], ink_hex: str,
              accent_hex: str, aria: str, bleed: bool,
              center_hex: str | None = None,
              center_radius: float = SAKURA_CENTER_RADIUS) -> None:
    x0, y0, x1, y1 = TILE
    body = (f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" rx="{TILE_RADIUS}" fill="{ink_hex}"/>'
            if not bleed else f'<rect width="512" height="512" fill="{ink_hex}"/>')
    center = (f'  <circle cx="256" cy="256" r="{center_radius:g}" fill="{center_hex}"/>\n'
              if center_hex is not None else "")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="{aria}">\n'
           f'  {body}\n'
           f'  <path d="{path_data(rays)}" fill="{accent_hex}"/>\n'
           f'{center}'
           f'</svg>\n')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(svg)
    print(f"wrote {path} ({len(svg)} bytes)")


def write_broadsheet_svg(path: Path, ink_hex: str, accent_hex: str, aria: str,
                         bleed: bool) -> None:
    x0, y0, x1, y1 = TILE
    body = (f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" rx="{TILE_RADIUS}" fill="{ink_hex}"/>'
            if not bleed else f'<rect width="512" height="512" fill="{ink_hex}"/>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="{aria}">\n'
           f'  {body}\n'
           f'  <path d="{BROADSHEET_W_PATH}" fill="{accent_hex}" fill-rule="evenodd"/>\n'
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


def write_sakura_tsx(full_path: str) -> None:
    SAKURA_TSX.parent.mkdir(parents=True, exist_ok=True)
    x0, y0, x1, y1 = TILE
    tile = f'{{ x: {x0}, y: {y0}, width: {x1 - x0}, height: {y1 - y0}, rx: {TILE_RADIUS} }}'
    lines = [
        "// AUTO-GENERATED by apps/web/scripts/generate-icons.py — do not edit by hand.",
        "// Sakura blossom geometry: five notched petals and a center. Shared by the",
        "// React mark, favicons, and install icons. Coordinates live in a 512 design space.",
        f'export const SAKURA_PATH_FULL = "{full_path}";',
        "",
        f"export const SAKURA_TILE = {tile} as const;",
        f"export const SAKURA_CENTER_RADIUS = {SAKURA_CENTER_RADIUS:g};",
        "",
    ]
    SAKURA_TSX.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {SAKURA_TSX}")


def write_manifest(skin: str, mode: str, blocks: dict[tuple[str, str], str]) -> None:
    """Write one install manifest per skin/register. `id`, `start_url`, and
    `scope` never change, so switching themes updates the install identity
    instead of creating a second app."""
    background, theme = manifest_colors(blocks, skin, mode)
    data = {
        "name": "Wordkeep",
        "short_name": "Wordkeep",
        "description": "Your personal language archive. Save screenshots now, curate them later.",
        "id": "/",
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "orientation": "any",
        "theme_color": theme,
        "background_color": background,
        "icons": [
            {
                "src": f"/icons/pwa/wordkeep-{skin}-{mode}-192.png",
                "sizes": "192x192",
                "type": "image/png",
            },
            {
                "src": f"/icons/pwa/wordkeep-{skin}-{mode}-512.png",
                "sizes": "512x512",
                "type": "image/png",
            },
            {
                "src": f"/icons/pwa/wordkeep-{skin}-{mode}-maskable-512.png",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "maskable",
            },
        ],
        "share_target": {
            "action": "/share",
            "method": "POST",
            "enctype": "multipart/form-data",
            "params": {
                "title": "title",
                "text": "text",
                "url": "url",
                "files": [
                    {
                        "name": "image",
                        "accept": ["image/jpeg", "image/png", "image/webp"],
                    }
                ],
            },
        },
    }
    MANIFESTS.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    (MANIFESTS / f"{skin}-{mode}.webmanifest").write_text(payload, encoding="utf-8")
    print(f"wrote {MANIFESTS / f'{skin}-{mode}.webmanifest'}")
    if skin == DEFAULT_SKIN and mode == "light":
        (PUBLIC / "manifest.webmanifest").write_text(payload, encoding="utf-8")
        print(f"wrote {PUBLIC / 'manifest.webmanifest'}")


def mark_for(skin: str, full: bool = True) -> tuple[list[list[tuple[float, float]]], bool]:
    """Sakura owns the blossom mark; every other skin keeps Wordspark."""
    if skin == "sakura":
        return (SAKURA_FULL_RAYS if full else SAKURA_SIMPLE_RAYS), True
    return (FULL_RAYS if full else SIMPLE_RAYS), False


def main() -> None:
    blocks = read_css_blocks()
    check_css_palette(blocks)
    check_palette_contrast()
    check_center_contrast(blocks)
    default_ink, default_accent = PALETTES[DEFAULT_SKIN]["light"]
    default_rays, default_has_center = mark_for(DEFAULT_SKIN)
    default_center_hex = center_color(blocks, DEFAULT_SKIN, "light") if default_has_center else None
    default_center = hex_to_rgba(default_center_hex) if default_center_hex else None
    full_path = path_data(FULL_RAYS)
    write_tsx(full_path)
    write_sakura_tsx(path_data(SAKURA_FULL_RAYS))

    # Brand tile SVGs (default skin, full blossom).
    write_svg(OUT / "wordkeep-mark.svg", default_rays, hex_color(default_ink),
              hex_color(default_accent), "Wordkeep mark", bleed=False,
              center_hex=default_center_hex)

    # Favicon SVG prefers the simplified blossom for tab-size clarity.
    default_simple, default_simple_center = mark_for(DEFAULT_SKIN, full=False)
    default_simple_center_hex = center_color(blocks, DEFAULT_SKIN, "light") if default_simple_center else None
    write_svg(PUBLIC / "favicon.svg", default_simple, hex_color(default_ink),
              hex_color(default_accent), "Wordkeep favicon", bleed=False,
              center_hex=default_simple_center_hex)
    for skin in SKIN_ORDER:
        for mode in MODE_ORDER:
            ink, accent = PALETTES[skin][mode]
            if skin == "broadsheet":
                write_broadsheet_svg(OUT / f"favicon-{skin}-{mode}.svg",
                                     hex_color(ink), hex_color(accent), "Wordkeep favicon", bleed=False)
                save(OUT / f"favicon-{skin}-{mode}.png",
                     render_letter(32, BROADSHEET_W_CONTOURS, accent, ink))
                continue
            rays, has_center = mark_for(skin, full=False)
            center_hex = center_color(blocks, skin, mode) if has_center else None
            center = hex_to_rgba(center_hex) if center_hex else None
            write_svg(OUT / f"favicon-{skin}-{mode}.svg", rays,
                      hex_color(ink), hex_color(accent), "Wordkeep favicon", bleed=False,
                      center_hex=center_hex)
            save(OUT / f"favicon-{skin}-{mode}.png",
                 render_bloom(32, rays, accent, ink, center=center))

    # Per-skin, per-register install icons. The manifest and the icon always
    # agree, so installing while a skin is active captures that identity.
    for skin in SKIN_ORDER:
        for mode in MODE_ORDER:
            ink, accent = PALETTES[skin][mode]
            if skin == "broadsheet":
                for px in (192, 512):
                    save(PWA_ICONS / f"wordkeep-{skin}-{mode}-{px}.png",
                         render_letter(px, BROADSHEET_W_CONTOURS, accent, ink))
                save(PWA_ICONS / f"wordkeep-{skin}-{mode}-maskable-512.png",
                     render_letter(512, BROADSHEET_W_CONTOURS, accent, ink, bleed=True, inset=104))
                save(PWA_ICONS / f"apple-touch-{skin}-{mode}.png",
                     render_letter(180, BROADSHEET_W_CONTOURS, accent, ink, bleed=True, inset=20))
                continue
            rays, has_center = mark_for(skin)
            center_hex = center_color(blocks, skin, mode) if has_center else None
            center = hex_to_rgba(center_hex) if center_hex else None
            for px in (192, 512):
                save(PWA_ICONS / f"wordkeep-{skin}-{mode}-{px}.png",
                     render_bloom(px, rays, accent, ink, center=center))
            save(PWA_ICONS / f"wordkeep-{skin}-{mode}-maskable-512.png",
                 render_bloom(512, rays, accent, ink, bleed=True, inset=104, center=center))
            save(PWA_ICONS / f"apple-touch-{skin}-{mode}.png",
                 render_bloom(180, rays, accent, ink, bleed=True, inset=20, center=center))

    # Legacy default paths stay valid for older manifests/notifications.
    for px in (192, 512):
        save(OUT / f"icon-{px}.png",
             render_bloom(px, default_rays, default_accent, default_ink, center=default_center))
    save(OUT / "maskable-512.png",
         render_bloom(512, default_rays, default_accent, default_ink, bleed=True, inset=104,
                      center=default_center))
    save(OUT / "apple-touch-icon.png",
         render_bloom(180, default_rays, default_accent, default_ink, bleed=True, inset=20,
                      center=default_center))

    # Multi-size favicon: full blossom at 48, simplified at 16 and 32.
    base = render_bloom(48, default_rays, default_accent, default_ink, center=default_center)
    simple_rays, simple_center = mark_for(DEFAULT_SKIN, full=False)
    simple_center_hex = center_color(blocks, DEFAULT_SKIN, "light") if simple_center else None
    simple_center_color = hex_to_rgba(simple_center_hex) if simple_center_hex else None
    mid = render_bloom(32, simple_rays, default_accent, default_ink, center=simple_center_color)
    small = render_bloom(16, simple_rays, default_accent, default_ink, center=simple_center_color)
    target = PUBLIC / "favicon.ico"
    try:
        base.save(target, format="ICO", append_images=[mid, small],
                  sizes=[(48, 48), (32, 32), (16, 16)])
    except Exception as error:  # Old Pillow without ICO append_images.
        print(f"append_images unsupported ({error}); scaling one source instead")
        base.save(target, sizes=[(48, 48), (32, 32), (16, 16)])
    print(f"wrote {target} (16/32/48)")

    for skin in SKIN_ORDER:
        for mode in MODE_ORDER:
            write_manifest(skin, mode, blocks)


if __name__ == "__main__":
    main()
