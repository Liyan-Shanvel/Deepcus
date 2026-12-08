"""Draw the Focus mark from his logo picture (build/logo-original.png: the tile on a white page).
Cuts the 600 px tile out, rounds its corners to transparent, then writes build/focusos.ico (16-256 px)
and ui/logo.png (512 px). Run: py build/make_icon.py
(Before 1.10.0 the mark was drawn in code: "steps", and before that "the dive". Both are in git history.)"""
import math
import os

from PIL import Image, ImageChops, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "build", "logo-original.png")
BOX = (301, 201, 898, 798)                  # the tile in the picture, minus its 1 px soft edge
RADIUS = 0.19                              # corner, as a share of the tile's side (fits his tile's curve)
EYES = ((150.5, 306.5), (256.5, 282.5))    # eye centres in the 512 px logo (white r 44, pupil r 16); ui/chat.js uses the same


def tile():
    t = Image.open(SRC).convert("RGB").crop(BOX)
    n = t.width * 4                         # draw the mask big, shrink once: smooth corners
    m = Image.new("L", (n, n), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * RADIUS), fill=255)
    m = m.resize(t.size, Image.LANCZOS)
    # the page's white shows in the corners where his curve is rounder than the mask: clear it too
    g = t.convert("L")
    page = Image.new("L", t.size, 255)
    for c in ((0, 0), (t.width - 1, 0), (0, t.height - 1), (t.width - 1, t.height - 1)):
        if g.getpixel(c) >= 249:
            ImageDraw.floodfill(g, c, 0, thresh=6)
    page.paste(0, mask=g.point(lambda v: 255 if v == 0 else 0))
    out = t.convert("RGBA")
    out.putalpha(ImageChops.darker(m, page))
    return out


def mark(px, src=None):
    return (src or tile()).resize((px, px), Image.LANCZOS)


if __name__ == "__main__":
    src = tile()
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    big = mark(256, src)
    big.save(os.path.join(ROOT, "build", "focusos.ico"), sizes=[(s, s) for s in sizes],
             append_images=[mark(s, src) for s in sizes[:-1]])
    logo = mark(512, src)
    logo.save(os.path.join(ROOT, "ui", "logo.png"))
    # the AI button draws its own moving eyes (ui/chat.js), so it needs the body with the eyes painted out
    body = logo.copy()
    d = ImageDraw.Draw(body)
    for cx, cy in EYES:      # each eye takes the body's own shade just outside it (the body has a soft gradient)
        ring = [logo.getpixel((int(cx + 54 * math.cos(a / 10)), int(cy + 54 * math.sin(a / 10)))) for a in range(63)]
        ring = [p for p in ring if p[0] < 60]
        d.ellipse([cx - 47, cy - 47, cx + 47, cy + 47], fill=tuple(sum(c) // len(ring) for c in zip(*ring)))
    body.save(os.path.join(ROOT, "ui", "logo-body.png"))
    print("icon written")
