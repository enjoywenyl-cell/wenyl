# Génère extension/icons/icon-{16,32,48,128}.png : disque vinyle noir, macaron bleu Wenyl, sillons.
from PIL import Image, ImageDraw

def icon(size):
    S = 1024  # dessin en grand puis réduction (anticrénelage)
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = S / 2
    circle = lambda r, **kw: d.ellipse((c - r, c - r, c + r, c + r), **kw)
    circle(500, fill='#101318')
    if size >= 32:  # sillons, illisibles en 16 px
        for r in (440, 390, 340):
            circle(r, outline='#2A2F38', width=10)
    circle(250, fill='#1660D8')
    d.pieslice((c - 250, c - 250, c + 250, c + 250), 200, 250, fill='#4C8DF0')  # reflet
    circle(250, outline='#1660D8', width=1)
    circle(42, fill='#FFFFFF')
    return im.resize((size, size), Image.LANCZOS)

for s in (16, 32, 48, 128):
    icon(s).save(f'extension/icons/icon-{s}.png')
