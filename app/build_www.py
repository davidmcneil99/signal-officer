"""Assemble the offline copy of the game that the phone app carries: writes app/www.
    python app/build_www.py     (run from the project folder)"""
import os, re, shutil
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, 'app', 'www')
if os.path.isdir(WWW): shutil.rmtree(WWW)
os.makedirs(WWW)
for d in ('src', 'lib', 'licences'): shutil.copytree(os.path.join(ROOT, d), os.path.join(WWW, d))
shutil.copy(os.path.join(ROOT, 'index.html'), os.path.join(WWW, 'index.html'))
html = open(os.path.join(WWW, 'index.html'), encoding='utf8').read()
assert 'https://' not in html and 'http://' not in html, 'the page still names an outside address'
for d, _, fs in os.walk(os.path.join(WWW, 'src')):
    for f in fs:
        js = open(os.path.join(d, f), encoding='utf8').read()
        assert not re.search(r"from\s+'https?://", js), f + ' imports from the internet'
total = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(WWW) for f in fs)
print('www: %d files, %.2f MB' % (sum(len(fs) for _, _, fs in os.walk(WWW)), total / 1e6))
