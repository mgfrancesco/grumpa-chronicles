"""Embed the label font in every SVG under art/, so maps and diagrams look the same on every device.

SVGs shown through <img> cannot use the page's fonts or fetch font files, so each one carries its
own copy of TeX Gyre Pagella (a Palatino-metric face, GUST Font License, see GUST-FONT-LICENSE.txt),
cut down to the characters that file uses. Without it, a computer with no Iowan or Palatino falls
back to Georgia, which is wider, and labels overrun each other.

Run after adding or editing any label:  python3 tools/fonts/embed_font.py
Needs fonttools and brotli (pip install fonttools brotli). Safe to run repeatedly.
"""
import base64, io, pathlib, re
from fontTools import subset
from fontTools.ttLib import TTFont

HERE = pathlib.Path(__file__).resolve().parent
ART = HERE.parent.parent / 'art'
FAMILY = 'Chronicle Serif'
STACK = f'{FAMILY}, Iowan Old Style, Palatino, Georgia, serif'
FACES = [('regular', 'normal', 400), ('italic', 'italic', 400), ('bold', 'normal', 700), ('bolditalic', 'italic', 700)]
BLOCK = re.compile(r'\n?<style id="embedded-font">.*?</style>', re.S)


def woff2(face, text):
    font = TTFont(HERE / f'texgyrepagella-{face}.otf')
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['kern', 'liga']
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(font)
    buf = io.BytesIO()
    font.flavor = 'woff2'
    font.save(buf)
    return base64.b64encode(buf.getvalue()).decode()


def embed(path):
    svg = BLOCK.sub('', path.read_text())
    texts = re.findall(r'<text[^>]*>(.*?)</text>', svg, re.S) + re.findall(r'<tspan[^>]*>(.*?)</tspan>', svg, re.S)
    chars = ''.join(re.sub(r'<[^>]+>', '', t) for t in texts)
    chars = chars.replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&#39;', "'").replace('&quot;', '"')
    if not chars.strip():
        return False
    chars = ''.join(sorted(set(chars + ' ')))
    css = ''.join(
        f"@font-face{{font-family:'{FAMILY}';font-style:{style};font-weight:{weight};"
        f"src:url(data:font/woff2;base64,{woff2(face, chars)}) format('woff2')}}"
        for face, style, weight in FACES)
    svg = re.sub(r'font-family="[^"]*"', f'font-family="{STACK}"', svg)
    svg = re.sub(r'(<svg\b[^>]*>)', lambda m: m.group(1) + f'\n<style id="embedded-font">{css}</style>', svg, count=1)
    path.write_text(svg)
    return True


if __name__ == '__main__':
    for p in sorted(ART.rglob('*.svg')):
        if embed(p):
            print(f'{p.relative_to(ART.parent)}: {p.stat().st_size // 1024} KB')
