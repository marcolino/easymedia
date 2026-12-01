
#!/usr/bin/env python3
"""
Generate all EasyMedia application icons from a master PNG.

Usage:
    python3 scripts/generate-icons.py
    python3 scripts/generate-icons.py /path/to/new-logo.png

Dependency:
    sudo apt install python3-pil
"""

import base64
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent.parent
LOGOS = ROOT / "assets" / "logos"
MASTER = LOGOS / "easymedia-1024.png"

ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]


def prepare_master(source):
    with Image.open(source) as image:
        image = image.convert("RGBA")

    # Remove unnecessary transparent margins.
    bbox = image.getbbox()

    if bbox is None:
        raise ValueError("The source image is empty.")

    image = image.crop(bbox)

    # Preserve proportions and leave a small margin.
    image = ImageOps.contain(
        image,
        (960, 960),
        Image.Resampling.LANCZOS
    )

    canvas = Image.new("RGBA", (1024, 1024))

    x = (1024 - image.width) // 2
    y = (1024 - image.height) // 2

    canvas.paste(image, (x, y))

    return canvas


def save_png(image, filename, size):
    target = LOGOS / filename

    image.resize(
        (size, size),
        Image.Resampling.LANCZOS
    ).save(target, optimize=True)

    print(f"Generated {target.name} ({size}x{size})")


def generate_icons(source):
    LOGOS.mkdir(parents=True, exist_ok=True)

    if not source.is_file():
        raise FileNotFoundError(source)

    image = prepare_master(source)

    # Master image.
    save_png(image, "easymedia-1024.png", 1024)

    # Application and Linux desktop icons.
    save_png(image, "easymedia.png", 256)
    save_png(image, "easymedia-512.png", 512)
    save_png(image, "easymedia-tray.png", 32)
    save_png(image, "256x256.png", 256)
    save_png(image, "512x512.png", 512)

    # Windows multiresolution icon.
    image.save(
        LOGOS / "easymedia.ico",
        format="ICO",
        sizes=[(size, size) for size in ICO_SIZES]
    )

    print("Generated easymedia.ico")

    # macOS multiresolution icon.
    image.save(
        LOGOS / "easymedia.icns",
        format="ICNS"
    )

    print("Generated easymedia.icns")

    # SVG wrapper containing the master PNG.
    encoded = base64.b64encode(
        MASTER.read_bytes()
    ).decode("ascii")

    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg"\n'
        '     width="1024" height="1024"\n'
        '     viewBox="0 0 1024 1024">\n'
        '  <image width="1024" height="1024"\n'
        f'         href="data:image/png;base64,{encoded}"/>\n'
        '</svg>\n'
    )

    (LOGOS / "easymedia.svg").write_text(
        svg,
        encoding="utf-8"
    )

    print("Generated easymedia.svg")

    # Preserve legacy EasyTV filenames.
    for suffix in (
        ".png",
        "-512.png",
        "-tray.png",
        ".ico",
        ".svg"
    ):
        shutil.copyfile(
            LOGOS / f"easymedia{suffix}",
            LOGOS / f"easytv{suffix}"
        )

        print(f"Generated easytv{suffix}")

    print("\nAll EasyMedia icons successfully generated.")


if __name__ == "__main__":
    try:
        source = (
            Path(sys.argv[1]).expanduser().resolve()
            if len(sys.argv) > 1
            else MASTER
        )

        generate_icons(source)

    except Exception as error:
        print(f"Error: {error}", file=sys.stderr)
        sys.exit(1)
