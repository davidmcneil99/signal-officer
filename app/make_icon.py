"""Draws the launcher icon: a telegraph key knob under S O in morse. Writes app/android/res/mipmap-xxxhdpi/ic_launcher.png"""
import os
from PIL import Image, ImageDraw
S = 768
im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.rounded_rectangle([24, 24, S - 24, S - 24], radius=150, fill=(31, 58, 45, 255), outline=(206, 170, 92, 255), width=14)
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
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'android', 'res', 'mipmap-xxxhdpi', 'ic_launcher.png')
im.resize((192, 192), Image.LANCZOS).save(out)
print('icon', out)
