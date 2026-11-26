from pathlib import Path
import shutil
import sys
from PIL import Image
from pypdf import PdfReader
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm

ROOT = Path(r'C:\WorkSpace\Kalvi11.11.26')
SOURCE = Path(sys.argv[1])
PNG = ROOT / 'output/imagegen/muthusamy-silks-sirumugai-premium-v2.png'
PDF = ROOT / 'output/pdf/muthusamy-silks-sirumugai-premium-v2-A5.pdf'

shutil.copy2(SOURCE, PNG)
with Image.open(PNG) as image:
    image.verify()
with Image.open(PNG) as image:
    print(f'PNG verified: {image.width} x {image.height} px')

width, height = 148 * mm, 210 * mm
document = canvas.Canvas(str(PDF), pagesize=(width, height), pageCompression=1)
document.setTitle('V. Muthusamy Silks, Sirumugai - Premium Tamil Recruitment Pamphlet')
document.setSubject('Reference-inspired recruitment design with VM logo - A5')
document.setAuthor('V. Muthusamy Silks')
document.drawImage(str(PNG), 0, 0, width=width, height=height)
document.showPage()
document.save()

reader = PdfReader(PDF)
assert len(reader.pages) == 1
page = reader.pages[0]
assert abs(float(page.mediabox.width) - width) < 0.01
assert abs(float(page.mediabox.height) - height) < 0.01
print('PDF verified: 1 page, A5 148 x 210 mm')
print(PNG)
print(PDF)
