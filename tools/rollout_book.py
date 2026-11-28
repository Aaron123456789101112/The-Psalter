"""Make the book design (the test pages) the live site. Aaron, 28 Nov 2026: "roll out all the ui changes to the main
site. EVERYTHING."

  python3 tools/rollout_book.py            (run from the repo root, after tools/make_book.py index.html book-test.html)

1. Keeps the old design as an archive: index.html -> index-classic.html, and <dir>/index.html -> <dir>/index-classic.html
   (they still work if opened directly; nothing links to them).
2. Installs the book pages as the live pages: book-test.html -> index.html, <dir>/book-test.html -> <dir>/index.html,
   with the frames pointed at the live pages instead of the test copies.
3. The new gilt-lyre icon (icon-test/) becomes the site's icon: every size is copied over the old ones in the root.
4. The old test addresses (book-test.html, <dir>/book-test.html) now just forward to the live pages, so bookmarks work.

After this the live pages are edited directly (new tracks go in their TRACKS lists as before). make_book.py reads the
classic pages; to rebuild the book design from scratch, run it on the index-classic.html copies.
"""
import os, re, shutil
DIRS = ["revelation", "judges", "mighty", "prayers", "matthew", "proverbs", "prophets"]

def redirect(to):
    return ('<!doctype html><meta charset="utf-8"><title>The Psalter</title>\n'
            f'<meta http-equiv="refresh" content="0; url={to}">\n'
            f'<script>location.replace("{to}" + location.hash)</script>\n'
            f'<p><a href="{to}">The Psalter has moved here.</a></p>\n')

# 1 + 2: the top page
shutil.copyfile("index.html", "index-classic.html")
s = open("book-test.html", encoding="utf-8").read()
s, n = re.subn(r'src: "([a-z]+)/book-test\.html\?v=(\d+)"', r'src: "\1/index.html?v=\2"', s)
assert n == len(DIRS), n
s = s.replace('href="icon-test/apple-touch-icon.png"', 'href="apple-touch-icon.png"')
s = s.replace('href="icon-test/favicon-48.png"', 'href="favicon-48.png"').replace('href="icon-test/icon-192.png"', 'href="icon-192.png"')
assert "book-test" not in s and "icon-test" not in s, [m.start() for m in re.finditer("book-test|icon-test", s)][:5]
open("index.html", "w", encoding="utf-8").write(s)
open("book-test.html", "w", encoding="utf-8").write(redirect("index.html"))
print("index.html is now the book")

# each collection
for d in DIRS:
    shutil.copyfile(f"{d}/index.html", f"{d}/index-classic.html")
    b = open(f"{d}/book-test.html", encoding="utf-8").read()
    assert "book-test" not in b, d
    open(f"{d}/index.html", "w", encoding="utf-8").write(b)
    open(f"{d}/book-test.html", "w", encoding="utf-8").write(redirect("index.html"))
    print(d + "/index.html is now the book")

# 3: the icon
for f in os.listdir("icon-test"):
    shutil.copyfile(os.path.join("icon-test", f), f)
    print("icon", f)
