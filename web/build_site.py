#!/usr/bin/env python3
"""Build the website: the game as a page of its own, in the folder docs/ that GitHub Pages serves.

    python web/build_site.py           (run from the project folder)

It is the same game as index.html at the top of the project, with three differences:
  - it can be added to a phone's home screen, where it opens full screen like an app (manifest, icons);
  - it stores itself on the device and then opens without a connection (sw.js);
  - it has the shared leaderboard, if web/site.json names one under "board" (a Firebase project and a collection).
The game already carries its 3D engine (lib/), so it needs nothing from other sites.
Its address, name and description are in web/site.json. The address is only used for the picture and text
that a messaging app shows when the link is shared: everything else is relative, so the folder works at any path."""
import hashlib, json, os, re, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, 'web'); DOCS = os.path.join(ROOT, 'docs')
INK = '#0b0806'

def main():
    site = json.load(open(os.path.join(WEB, 'site.json'), encoding='utf8'))
    url = site['url'].rstrip('/') + '/'; name = site['name']; desc = site['description']
    esc = lambda s: s.replace('&', '&amp;').replace('"', '&quot;').replace('<', '&lt;')
    if os.path.isdir(DOCS): shutil.rmtree(DOCS)
    os.makedirs(DOCS)
    for d in ('src', 'lib', 'licences'): shutil.copytree(os.path.join(ROOT, d), os.path.join(DOCS, d))
    shutil.copytree(os.path.join(WEB, 'static'), DOCS, dirs_exist_ok=True)   # icons and the picture for shared links
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf8').read()
    assert 'https://' not in html and 'http://' not in html, 'the page names an outside address'
    for d, _, fs in os.walk(os.path.join(DOCS, 'src')):
        for f in fs:
            assert not re.search(r"from\s+'https?://", open(os.path.join(d, f), encoding='utf8').read()), f + ' imports from the internet'
    head = '\n'.join([
        '<title>%s</title>' % esc(name),
        '<meta name="description" content="%s">' % esc(desc),
        '<meta name="theme-color" content="%s">' % INK,
        '<link rel="manifest" href="manifest.webmanifest">',
        '<link rel="icon" type="image/png" sizes="32x32" href="icons/favicon-32.png">',
        '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">',
        '<meta name="mobile-web-app-capable" content="yes">',
        '<meta name="apple-mobile-web-app-capable" content="yes">',
        '<meta name="apple-mobile-web-app-status-bar-style" content="black">',
        '<meta name="apple-mobile-web-app-title" content="%s">' % esc(name),
        '<meta property="og:type" content="website">',
        '<meta property="og:site_name" content="%s">' % esc(name),
        '<meta property="og:title" content="%s">' % esc(name),
        '<meta property="og:description" content="%s">' % esc(desc),
        '<meta property="og:url" content="%s">' % esc(url),
        '<meta property="og:image" content="%sog.jpg">' % esc(url),
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        '<meta name="twitter:card" content="summary_large_image">',
    ])
    board = site.get('board') or {}
    if board.get('project'):   # the game reads this (boardConfig in src/board.js); a page without it has no shared board
        project, collection = board['project'], board.get('collection', '')
        assert re.fullmatch(r'[a-z][a-z0-9-]{4,28}[a-z0-9]', project), 'site.json: not a Firebase project id: %r' % project
        assert re.fullmatch(r'[a-z_]{3,40}', collection), 'site.json: not a collection name: %r' % collection
        head += '\n<script>window.SO_BOARD = %s;</script>' % json.dumps({'project': project, 'collection': collection})
    html, k1 = re.subn(r'<title>[^<]*</title>', lambda m: head, html)
    worker = ("<script>\n// keeps a copy of the game on this device, so that it opens without a connection after the first visit\n"
              "if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });\n</script>\n</body>")
    html, k2 = re.subn(r'</body>', lambda m: worker, html)
    assert (k1, k2) == (1, 1), (k1, k2)
    open(os.path.join(DOCS, 'index.html'), 'w', encoding='utf8', newline='\n').write(html)
    json.dump({
        'name': name, 'short_name': name, 'description': desc,
        'start_url': './', 'scope': './', 'display': 'fullscreen', 'display_override': ['fullscreen', 'standalone'],
        'orientation': 'landscape', 'background_color': INK, 'theme_color': INK, 'categories': ['games'],
        'icons': [
            {'src': 'icons/icon-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'any'},
            {'src': 'icons/icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'},
            {'src': 'icons/icon-maskable-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'},
        ],
    }, open(os.path.join(DOCS, 'manifest.webmanifest'), 'w', encoding='utf8', newline='\n'), indent=2)
    # GitHub Pages would otherwise run the folder through Jekyll, which is not wanted here
    open(os.path.join(DOCS, '.nojekyll'), 'w').close()
    # the list of files to keep on the device, and a version that changes when any of them does
    files, digest, total = [], hashlib.sha256(), 0
    for d, _, fs in sorted(os.walk(DOCS)):
        for f in sorted(fs):
            p = os.path.join(d, f); rel = os.path.relpath(p, DOCS).replace(os.sep, '/'); total += os.path.getsize(p)
            if rel in ('sw.js', '.nojekyll', 'og.jpg') or rel.startswith('licences/'): continue
            files.append(rel); digest.update(rel.encode()); digest.update(open(p, 'rb').read())
    sw = open(os.path.join(WEB, 'sw.template.js'), encoding='utf8').read()
    version = digest.hexdigest()[:12]
    sw = sw.replace('__VERSION__', version).replace('__FILES__', json.dumps(['./'] + files, indent=1))
    open(os.path.join(DOCS, 'sw.js'), 'w', encoding='utf8', newline='\n').write(sw)
    print('docs: %.2f MB, %d files kept on the device, version %s' % (total / 1e6, len(files) + 1, version))
    print('leaderboard: %s' % ('on, %s / %s' % (board['project'], board['collection']) if board.get('project') else 'off'))

if __name__ == '__main__': main()
