"""Draw the Source Desk objects as SVG in the parchment style. Run: python3 tools/desk/draw.py
Then run tools/fonts/embed_font.py so the letters look the same on every device.
Draw only what the edition or facsimile shows; layout facts we could not see are left out and said to be ours."""
import pathlib, html
ART = pathlib.Path(__file__).resolve().parent.parent.parent / 'art' / 'desk'
FONT = 'Chronicle Serif, Iowan Old Style, Palatino, Georgia, serif'
INK, SOFT, ACC, PAPER, STONE = '#3a2a1e', '#5b5047', '#9b2d20', '#f1e7cf', '#d8ccb0'
e = html.escape


def barbatus(lines, spans, mark_after=None, aria='', foot=''):
    """The four cut lines in the stone's layout, measured off Sandys' facsimile: spans gives each line's
    [x start, x end] in this 760 frame. An overview of the layout; the text itself is given in type below the
    drawing. Then line 4's start enlarged. mark_after: (line, text) after which the facsimile shows a damaged mark;
    a space is left there and the mark drawn in it."""
    W, H = 760, 470
    rows = ''
    for i, l in enumerate(lines[:3]):
        x0, x1 = spans[i]
        rows += f'<text x="{x0}" y="{74 + i * 34}" font-size="15" textLength="{x1 - x0}" lengthAdjust="spacingAndGlyphs">{e(l)}</text>'
    # Line 4 is set in fixed pieces so the box round SAMNIO and the damaged mark after LOVCANA fall exactly.
    l4 = lines[3]
    x0, x1 = spans[3]
    y = 74 + 3 * 34
    a = l4[:6]                                   # SAMNIO
    cut = l4.index(mark_after[1]) + len(mark_after[1])
    b_, c_ = l4[6:cut], l4[cut:]                  # ·CEPIT—…LOVCANA | ·OPSIDESQVE·ABDOVCIT
    gap = 16
    per = (x1 - x0 - gap - 2) / (len(a) + len(b_) + len(c_))
    xa1 = x0 + len(a) * per
    xb0, xb1 = xa1 + 1, xa1 + 1 + len(b_) * per
    xc0 = xb1 + gap
    for s, s0, s1 in ((a, x0, xa1), (b_, xb0, xb1), (c_, xc0, x1)):
        rows += f'<text x="{s0:.1f}" y="{y}" font-size="15" textLength="{s1 - s0:.1f}" lengthAdjust="spacingAndGlyphs">{e(s)}</text>'
    mx = xb1 + gap / 2
    rows += f'<path d="M{mx - 1.5:.1f} {y - 11}l3 4l-2.5 3l3 4" stroke="{SOFT}" stroke-width="1.6" fill="none"/>'
    box = (x0 - 5, xa1 + 2)
    l4y = 74 + 3 * 34
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="{FONT}" role="img" aria-label="{e(aria)}">
  <rect width="{W}" height="{H}" fill="{PAPER}"/>
  <!-- the cut face: four lines placed as measured on Sandys' facsimile (line 1 set in and flush right with line 2; line 4 shorter); letter forms are ours -->
  <rect x="16" y="34" width="728" height="150" rx="6" fill="{STONE}" stroke="#a8977a" stroke-width="2"/>
  <g fill="{INK}">{rows}</g>
  <rect x="{box[0]:.0f}" y="{l4y - 16}" width="{box[1] - box[0]:.0f}" height="22" fill="none" stroke="{ACC}" stroke-width="2.5" rx="3"/>
  <text x="20" y="24" font-size="19" fill="{SOFT}">The four cut lines</text>
  <path d="M{(box[0] + box[1]) / 2:.0f} {l4y + 7} L{(box[0] + box[1]) / 2:.0f} 236" stroke="{ACC}" stroke-width="2" fill="none"/>
  <text x="{box[1] + 16:.0f}" y="226" font-size="19" fill="{SOFT}">Line 4, enlarged</text>
  <rect x="16" y="236" width="728" height="150" rx="6" fill="{STONE}" stroke="#a8977a" stroke-width="2"/>
  <text x="50" y="336" font-size="72" fill="{INK}" textLength="300" lengthAdjust="spacingAndGlyphs">SAMNIO</text>
  <rect x="362" y="268" width="40" height="82" fill="none" stroke="{ACC}" stroke-width="3" stroke-dasharray="7 5" rx="4"/>
  <text x="414" y="336" font-size="72" fill="{SOFT}" textLength="290" lengthAdjust="spacingAndGlyphs">·CEPIT</text>
  <text x="382" y="376" text-anchor="middle" font-size="19" fill="{ACC}">no letter cut here</text>
  <text x="380" y="430" text-anchor="middle" font-size="19" font-style="italic" fill="{SOFT}">{e(foot)}</text>
</svg>'''


def legend(text_shown, supplied_index=0, foot='', aria=''):
    """A coin legend on its own, in plain capitals; a supplied letter is drawn outlined and dashed."""
    W, H = 760, 330
    letters = ''
    x0, step = 380 - (len(text_shown) - 1) * 45, 90
    for i, ch in enumerate(text_shown):
        x = x0 + i * step
        if i == supplied_index:
            letters += f'<text x="{x}" y="190" text-anchor="middle" font-size="110" fill="none" stroke="{SOFT}" stroke-width="2" stroke-dasharray="6 5">{e(ch)}</text>'
        else:
            letters += f'<text x="{x}" y="190" text-anchor="middle" font-size="110" fill="{INK}">{e(ch)}</text>'
    end_x = x0 + (len(text_shown) - 1) * step + 70
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="{FONT}" role="img" aria-label="{e(aria)}">
  <rect width="{W}" height="{H}" fill="{PAPER}"/>
  <!-- the legend only: the record gives no place, direction or letter forms on the coin, so the coin is not drawn -->
  <rect x="16" y="40" width="728" height="200" rx="100" fill="#e6d3a6" stroke="#b89a5e" stroke-width="3"/>
  {letters}
  <rect x="{end_x - 26}" y="92" width="52" height="118" fill="none" stroke="{ACC}" stroke-width="3" stroke-dasharray="7 5" rx="4"/>
  <text x="{end_x}" y="268" text-anchor="middle" font-size="19" fill="{ACC}">nothing after the O</text>
  <text x="{x0}" y="268" text-anchor="middle" font-size="19" fill="{SOFT}">supplied</text>
  <text x="380" y="312" text-anchor="middle" font-size="19" font-style="italic" fill="{SOFT}">{e(foot)}</text>
</svg>'''


if __name__ == '__main__':
    import json, sys
    spec = json.load(open(sys.argv[1]))
    for name, kw in spec.items():
        fn = barbatus if kw.pop('kind') == 'inscription' else legend
        (ART / f'{name}.svg').write_text(fn(**kw))
        print('wrote', name)
