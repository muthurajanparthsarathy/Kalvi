from pathlib import Path
import shutil
from PIL import Image
from pypdf import PdfReader
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm

ROOT = Path(r'C:\WorkSpace\Kalvi11.11.26')
SOURCE = Path(r'C:\Users\1404\.codex\generated_images\01a1f79b-7291-77a0-9905-526e4f36c9ca\exec-72474689-e806-4458-be78-6dd991a76948.png')
PNG = ROOT / 'output/imagegen/muthusamy-silks-sirumugai-recruitment-tamil.png'
PDF = ROOT / 'output/pdf/muthusamy-silks-sirumugai-recruitment-tamil-A5.pdf'

shutil.copy2(SOURCE, PNG)
with Image.open(PNG) as image:
    image.verify()

width, height = 148 * mm, 210 * mm
document = canvas.Canvas(str(PDF), pagesize=(width, height), pageCompression=1)
document.setTitle('V. Muthusamy Silks, Sirumugai - Tamil Recruitment Pamphlet')
document.setSubject('Corrected Tamil recruitment pamphlet - A5 portrait')
document.setAuthor('V. Muthusamy Silks')
document.drawImage(str(PNG), 0, 0, width=width, height=height)
document.showPage()
document.save()

reader = PdfReader(PDF)
assert len(reader.pages) == 1
page = reader.pages[0]
assert abs(float(page.mediabox.width) - width) < 0.01
assert abs(float(page.mediabox.height) - height) < 0.01
print('Verified: PNG readable; PDF 1 page, A5 148 x 210 mm')
print(PNG)
print(PDF)
