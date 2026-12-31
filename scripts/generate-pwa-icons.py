#!/usr/bin/env python3
"""Generate Kaio PWA PNG icons from the existing mark (E5).

Source of truth is public/kaio-icon.svg, which embeds the wide blue
"Kaio" wordmark as a base64 PNG. This script extracts that mark —
it never redraws or recolours it — centres it on an opaque paper
background (apple-touch / maskable icons must not be transparent,
and the blue mark needs a light ground), and writes:

  public/kaio-icon-180.png           apple-touch-icon
  public/kaio-icon-192.png           manifest, purpose any
  public/kaio-icon-512.png           manifest, purpose any
  public/kaio-icon-maskable-192.png  manifest, purpose maskable
  public/kaio-icon-maskable-512.png  manifest, purpose maskable

Maskable variants keep the whole mark inside the central safe zone
(a circle of 80% diameter): the wide mark is scaled to 68% of the
canvas width so its corners stay inside that circle under any mask
shape. Any-purpose variants use 88% width.

Maintainer tool only (not part of the build): requires Pillow
(`pip install pillow`). Re-run after the mark changes, then commit
the PNGs; vite.config.ts references them in the PWA manifest.
"""
import base64
import io
import pathlib
import re
import sys

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    sys.exit("Pillow is required: pip install pillow")

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
BACKGROUND = (246, 247, 240, 255)  # paper #f6f7f0, matches app surface


def load_mark() -> Image.Image:
    svg = (PUBLIC / "kaio-icon.svg").read_text(encoding="utf-8")
    match = re.search(r"data:image/png;base64,([A-Za-z0-9+/=]+)", svg)
    if not match:
        sys.exit("No embedded PNG mark found in public/kaio-icon.svg")
    mark = Image.open(io.BytesIO(base64.b64decode(match.group(1)))).convert("RGBA")
    # Trim fully-transparent borders so centring/scaling is exact.
    bbox = mark.getchannel("A").getbbox()
    return mark.crop(bbox) if bbox else mark


def render(mark: Image.Image, size: int, width_fraction: float) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), BACKGROUND)
    target_w = max(1, round(size * width_fraction))
    target_h = max(1, round(mark.height * target_w / mark.width))
    # Render at 4x then downscale for clean edges at small sizes.
    scale = 4
    big = Image.new("RGBA", (size * scale, size * scale), BACKGROUND)
    resized = mark.resize((target_w * scale, target_h * scale), Image.LANCZOS)
    big.alpha_composite(
        resized,
        ((size * scale - target_w * scale) // 2, (size * scale - target_h * scale) // 2),
    )
    canvas = big.resize((size, size), Image.LANCZOS)
    return canvas.convert("RGB")  # opaque: no alpha channel to go black on iOS


def main() -> None:
    mark = load_mark()
    outputs = [
        ("kaio-icon-180.png", 180, 0.88),
        ("kaio-icon-192.png", 192, 0.88),
        ("kaio-icon-512.png", 512, 0.88),
        ("kaio-icon-maskable-192.png", 192, 0.68),
        ("kaio-icon-maskable-512.png", 512, 0.68),
    ]
    for name, size, fraction in outputs:
        icon = render(mark, size, fraction)
        icon.save(PUBLIC / name, format="PNG", optimize=True)
        print(f"{name}: {size}x{size}")


if __name__ == "__main__":
    main()
