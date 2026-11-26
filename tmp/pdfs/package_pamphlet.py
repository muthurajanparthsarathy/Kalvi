from pathlib import Path
import shutil
from PIL import Image
from pypdf import PdfReader
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm

ROOT = Path(r'C:\WorkSpace\Kalvi11.11.26')
SOURCE = Path(r'C:\Users\1404\.codex\generated_images\01a1f79b-7291-77a0-9905-526e4f36c9ca\exec-a8b1636d-6fbe-40ed-b2dc-bccb80c5d9d1.png')
PNG = ROOT / 'output/imagegen/muthukumar-silks-recruitment-tamil.png'
PDF = ROOT / 'output/pdf/muthukumar-silks-recruitment-tamil-A5.pdf'

shutil.copy2(SOURCE, PNG)
with Image.open(PNG) as image:
    image.verify()
with Image.open(PNG) as image:
    print(f'PNG: {image.width} x {image.height} pixels')

page_width, page_height = 148 * mm, 210 * mm
document = canvas.Canvas(str(PDF), pagesize=(page_width, page_height), pageCompression=1)
document.setTitle('Muthukumar Silks - Tamil Recruitment Pamphlet')
document.setSubject('Tamil recruitment pamphlet - A5 portrait')
document.setAuthor('V. Muthukumar Silks')
document.drawImage(str(PNG), 0, 0, width=page_width, height=page_height)
document.showPage()
document.save()

reader = PdfReader(PDF)
assert len(reader.pages) == 1
page = reader.pages[0]
assert abs(float(page.mediabox.width) - page_width) < 0.01
assert abs(float(page.mediabox.height) - page_height) < 0.01
print('PDF verified: 1 page, 148 x 210 mm')
print(PNG)
print(PDF)
