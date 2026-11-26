"""Package three unchanged flyer rasters as individual and combined A5 PDFs."""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

from PIL import Image
from pypdf import PdfReader
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parents[2]
IMAGE_DIR = ROOT / "output" / "imagegen"
PDF_DIR = ROOT / "output" / "pdf"
PAGE_SIZE = (148 * mm, 210 * mm)
DESIGNS = (
    ("01-navy-gold", "Navy and Gold"),
    ("02-emerald-ivory", "Emerald and Ivory"),
    ("03-ivory-terracotta", "Ivory and Terracotta"),
)


def inspect_image(path: Path) -> tuple[int, int]:
    with Image.open(path) as image:
        if image.format != "PNG":
            raise ValueError(f"Expected a PNG image, received {image.format}: {path}")
        image.verify()
    with Image.open(path) as image:
        width, height = image.size
        if width <= 0 or height <= 0:
            raise ValueError(f"Invalid image dimensions: {path}")
        return width, height


def paint_page(document: canvas.Canvas, image_path: Path, pixels: tuple[int, int]) -> None:
    page_width, page_height = PAGE_SIZE
    image_width, image_height = pixels
    scale = min(page_width / image_width, page_height / image_height)
    width, height = image_width * scale, image_height * scale
    x, y = (page_width - width) / 2, (page_height - height) / 2
    document.setFillColorRGB(1, 1, 1)
    document.rect(0, 0, page_width, page_height, fill=1, stroke=0)
    document.drawImage(str(image_path), x, y, width=width, height=height, mask="auto")
    document.showPage()


def validate_pdf(path: Path, expected_pages: int) -> None:
    reader = PdfReader(path)
    if len(reader.pages) != expected_pages:
        raise ValueError(f"Incorrect page count in {path}: {len(reader.pages)}")
    for index, page in enumerate(reader.pages, start=1):
        if abs(float(page.mediabox.width) - PAGE_SIZE[0]) >= 0.01:
            raise ValueError(f"Incorrect A5 width in {path}, page {index}")
        if abs(float(page.mediabox.height) - PAGE_SIZE[1]) >= 0.01:
            raise ValueError(f"Incorrect A5 height in {path}, page {index}")
        resources = page.get("/Resources").get_object()
        xobjects = resources.get("/XObject")
        if not xobjects or not any(
            item.get_object().get("/Subtype") == "/Image"
            for item in xobjects.get_object().values()
        ):
            raise ValueError(f"No image found in {path}, page {index}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs=3, type=Path, metavar="SOURCE_PNG")
    arguments = parser.parse_args()
    sources = [source.resolve(strict=True) for source in arguments.sources]
    dimensions = [inspect_image(source) for source in sources]
    IMAGE_DIR.mkdir(parents=True, exist_ok=True)
    PDF_DIR.mkdir(parents=True, exist_ok=True)
    prepared = []
    for source, pixels, (slug, label) in zip(sources, dimensions, DESIGNS):
        stem = f"muthusamy-silks-design-{slug}"
        image_path = IMAGE_DIR / f"{stem}.png"
        pdf_path = PDF_DIR / f"{stem}-A5.pdf"
        if source != image_path.resolve():
            shutil.copy2(source, image_path)
        if inspect_image(image_path) != pixels:
            raise ValueError(f"Copied PNG dimensions changed: {image_path}")
        document = canvas.Canvas(str(pdf_path), pagesize=PAGE_SIZE, pageCompression=1)
        document.setTitle(f"V. Muthusamy Silks, Sirumugai - {label} Recruitment Pamphlet")
        document.setAuthor("V. Muthusamy Silks")
        document.setSubject("Tamil recruitment pamphlet with VM logo - A5")
        paint_page(document, image_path, pixels)
        document.save()
        validate_pdf(pdf_path, 1)
        prepared.append({"design": label, "png": str(image_path), "pdf": str(pdf_path), "pixels": pixels})

    combined_path = PDF_DIR / "muthusamy-silks-three-designs-A5.pdf"
    document = canvas.Canvas(str(combined_path), pagesize=PAGE_SIZE, pageCompression=1)
    document.setTitle("V. Muthusamy Silks, Sirumugai - Three Tamil Recruitment Designs")
    document.setAuthor("V. Muthusamy Silks")
    document.setSubject("Three alternative recruitment pamphlets with VM logo - A5")
    for item in prepared:
        paint_page(document, Path(item["png"]), item["pixels"])
    document.save()
    validate_pdf(combined_path, 3)
    print(json.dumps({"designs": prepared, "combined_pdf": str(combined_path), "verified": "All PNGs valid; four PDFs have correct page counts, A5 size, and embedded images."}, indent=2))


if __name__ == "__main__":
    main()
