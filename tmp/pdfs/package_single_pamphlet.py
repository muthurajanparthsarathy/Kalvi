"""Copy an unchanged PNG pamphlet and package it as a centered A5 PDF."""

from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

from PIL import Image
from pypdf import PdfReader
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parents[2]
PAGE_WIDTH, PAGE_HEIGHT = 148 * mm, 210 * mm


def inspect_png(path: Path) -> tuple[int, int]:
    with Image.open(path) as image:
        if image.format != "PNG":
            raise ValueError(f"Expected PNG, received {image.format}: {path}")
        image.verify()
    with Image.open(path) as image:
        width, height = image.size
        if width <= 0 or height <= 0:
            raise ValueError(f"Invalid image dimensions: {path}")
        return width, height


def validate_pdf(path: Path) -> None:
    reader = PdfReader(path)
    if len(reader.pages) != 1:
        raise ValueError(f"Expected one page: {path}")
    page = reader.pages[0]
    if abs(float(page.mediabox.width) - PAGE_WIDTH) >= 0.01:
        raise ValueError(f"Incorrect A5 page width: {path}")
    if abs(float(page.mediabox.height) - PAGE_HEIGHT) >= 0.01:
        raise ValueError(f"Incorrect A5 page height: {path}")
    resources = page.get("/Resources").get_object()
    xobjects = resources.get("/XObject")
    if not xobjects or not any(
        item.get_object().get("/Subtype") == "/Image"
        for item in xobjects.get_object().values()
    ):
        raise ValueError(f"No embedded image in PDF: {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source_png", type=Path, metavar="SOURCE_PNG")
    parser.add_argument("output_stem", metavar="OUTPUT_STEM")
    arguments = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", arguments.output_stem):
        parser.error("OUTPUT_STEM must use only letters, digits, hyphens and underscores")

    source = arguments.source_png.resolve(strict=True)
    pixels = inspect_png(source)
    image_dir = ROOT / "output" / "imagegen"
    pdf_dir = ROOT / "output" / "pdf"
    image_dir.mkdir(parents=True, exist_ok=True)
    pdf_dir.mkdir(parents=True, exist_ok=True)
    image_path = image_dir / f"{arguments.output_stem}.png"
    pdf_path = pdf_dir / f"{arguments.output_stem}-A5.pdf"
    if source != image_path.resolve():
        shutil.copy2(source, image_path)
    if inspect_png(image_path) != pixels:
        raise ValueError("Copied PNG dimensions changed")

    scale = min(PAGE_WIDTH / pixels[0], PAGE_HEIGHT / pixels[1])
    width, height = pixels[0] * scale, pixels[1] * scale
    x, y = (PAGE_WIDTH - width) / 2, (PAGE_HEIGHT - height) / 2
    document = canvas.Canvas(
        str(pdf_path), pagesize=(PAGE_WIDTH, PAGE_HEIGHT), pageCompression=1
    )
    document.setTitle("V. Muthusamy Silks, Sirumugai - Tamil Recruitment Pamphlet")
    document.setAuthor("V. Muthusamy Silks")
    document.setSubject("Tamil recruitment pamphlet with VM logo - A5 portrait")
    document.setFillColorRGB(1, 1, 1)
    document.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, fill=1, stroke=0)
    document.drawImage(str(image_path), x, y, width=width, height=height, mask="auto")
    document.showPage()
    document.save()
    validate_pdf(pdf_path)
    print(json.dumps({
        "png": str(image_path),
        "pdf": str(pdf_path),
        "pixels": pixels,
        "page_mm": [148, 210],
        "verified": "PNG valid; one A5 PDF page with embedded image, aspect preserved",
    }, indent=2))


if __name__ == "__main__":
    main()
