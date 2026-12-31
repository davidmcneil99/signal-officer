"""Draws the website's icons (the same telegraph key under S O in morse as the app's launcher icon).
    python web/make_icons.py     writes web/static/icons/"""
import os
from PIL import Image, ImageDraw
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'static', 'icons')
S = 768
def draw(maskable=False):
    im = Image.new('RGBA', (S, S), (31, 58, 45, 255) if maskable else (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if not maskable: d.rounded_rectangle([24, 24, S - 24, S - 24], radius=150, fill=(31, 58, 45, 255), outline=(206, 170, 92, 255), width=14)
    d.ellipse([110, 110, S - 110, S - 110], fill=(233, 220, 184, 255), outline=(40, 30, 22, 255), width=10)
    ink = (29, 24, 18, 255)
    x = 300
    for _ in range(3): d.ellipse([x, 216, x + 40, 256], fill=ink); x += 64
    x = 222
    for _ in range(3): d.rounded_rectangle([x, 290, x + 96, 330], radius=10, fill=ink); x += 114
    d.rounded_rectangle([356, 372, 412, 600], radius=20, fill=(169, 165, 155, 255), outline=ink, width=8)
    d.ellipse([264, 470, 504, 640], fill=(20, 18, 16, 255))
    d.ellipse([304, 486, 464, 596], fill=(60, 56, 52, 255))
    d.ellipse([330, 498, 410, 546], fill=(120, 114, 106, 255))
    if maskable:  # keep the drawing inside the safe middle of the square
        inner = im.resize((int(S * 0.86), int(S * 0.86)), Image.LANCZOS); im = Image.new('RGBA', (S, S), (31, 58, 45, 255)); im.paste(inner, ((S - inner.width) // 2, (S - inner.height) // 2))
    return im
os.makedirs(OUT, exist_ok=True)
plain, mask = draw(), draw(True)
for name, src, size in (('icon-512.png', plain, 512), ('icon-192.png', plain, 192), ('favicon-32.png', plain, 32), ('icon-maskable-512.png', mask, 512), ('apple-touch-icon.png', mask, 180)):
    src.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name)); print('icon', name)
