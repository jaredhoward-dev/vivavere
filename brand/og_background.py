# Writes brand/og.svg, the 1200x630 social card (run: python3 brand/og_background.py).
#
# Cream ground, leafy sprigs at both sides and layered sage hills along the
# bottom, in the style of the owner's reference lockup background (drawn at
# 1280x720 and fitted to 1200x630 here), then the microgreens tuft from
# brand/sprout.svg on its pastel blue tile, and the card's live text.
# No randomness, so a rerun gives the same file. Edit this script, not og.svg.
import math
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).parent
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "og.svg"

W, H = 1200, 630
SX, SY = W / 1280, H / 720  # the reference's 1280x720 coordinates, fitted


def pt(x, y):
    return (x * SX, y * SY)


def hill_y(y):
    # The hills are squashed into the bottom 104px so the tagline clears them.
    return H - (720 - y) * 0.65


def bez(p, t):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = p
    m = 1 - t
    x = m**3 * x0 + 3 * m * m * t * x1 + 3 * m * t * t * x2 + t**3 * x3
    y = m**3 * y0 + 3 * m * m * t * y1 + 3 * m * t * t * y2 + t**3 * y3
    dx = 3 * m * m * (x1 - x0) + 6 * m * t * (x2 - x1) + 3 * t * t * (x3 - x2)
    dy = 3 * m * m * (y1 - y0) + 6 * m * t * (y2 - y1) + 3 * t * t * (y3 - y2)
    return x, y, math.degrees(math.atan2(dy, dx))


LEAF = "M0 0C24 -16 66 -20 100 0C66 20 24 16 0 0Z"


def sprig(ref, n, size, opacity, grad):
    p = [pt(*q) for q in ref]
    size *= SY
    s = (
        f'<g opacity="{opacity}"><path d="M{p[0][0]:.1f} {p[0][1]:.1f}C{p[1][0]:.1f} {p[1][1]:.1f} '
        f'{p[2][0]:.1f} {p[2][1]:.1f} {p[3][0]:.1f} {p[3][1]:.1f}" stroke="#7E9A6C" stroke-width="3" '
        f'stroke-linecap="round" fill="none"/>'
    )
    for i in range(n):
        t = 0.12 + 0.82 * i / (n - 1)
        x, y, a = bez(p, t)
        side = 1 if i % 2 else -1
        k = size * (1.05 - 0.45 * t) / 100
        s += (
            f'<g transform="translate({x:.1f} {y:.1f}) rotate({a + side * 48:.1f}) scale({k:.3f})">'
            f'<path d="{LEAF}" fill="url(#{grad})"/><path d="M4 0C40 -2 70 -2 96 0" stroke="#FFFFFF" '
            f'stroke-opacity=".3" stroke-width="2.2" fill="none"/></g>'
        )
    x, y, a = bez(p, 1)
    k = size * 0.55 / 100
    s += f'<g transform="translate({x:.1f} {y:.1f}) rotate({a:.1f}) scale({k:.3f})"><path d="{LEAF}" fill="url(#{grad})"/></g>'
    return s + "</g>"


def hill(d):
    # d is a reference path "M x y C ... V720H0Z"; scale x, squash y.
    out, cmds = [], re.findall(r"[MCVHZ]|-?\d+(?:\.\d+)?", d)
    i = 0
    while i < len(cmds):
        c = cmds[i]
        if c in ("M", "C"):
            out.append(c)
            i += 1
            pts = []
            while i < len(cmds) and cmds[i] not in "MCVHZ":
                pts.append(float(cmds[i]))
                i += 1
            pairs = [f"{x * SX:.1f} {hill_y(y):.1f}" for x, y in zip(pts[::2], pts[1::2])]
            out.append(" ".join(pairs))
        elif c == "V":
            out.append(f"V{H}")
            i += 2
        elif c == "H":
            out.append("H0")
            i += 2
        else:
            out.append(c)
            i += 1
    return "".join(out)


def mark():
    """brand/sprout.svg's shapes, with its gradient ids prefixed "m-"."""
    src = (HERE / "sprout.svg").read_text().strip()
    inner = re.sub(r"^<svg[^>]*>", "", src)
    inner = re.sub(r"</svg>$", "", inner)
    for gid in ("sheen", "g1", "g2", "g3"):
        inner = inner.replace(f'id="{gid}"', f'id="m-{gid}"').replace(f"url(#{gid})", f"url(#m-{gid})")
    return inner


TILE = 176  # px; the tile is centred on x=600, its top 40px from the edge
TX, TY = (W - TILE) / 2, 40

SERIF = "'Cormorant Garamond', Garamond, 'Noto Serif Display', Georgia, serif"
SERIF_MEDIUM = "'Cormorant Garamond Medium', 'Cormorant Garamond', Garamond, 'Noto Serif Display', Georgia, serif"
SANS = "'Plus Jakarta Sans SemiBold', 'Plus Jakarta Sans', 'Noto Sans', 'DejaVu Sans', sans-serif"

svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" fill="none">
  <title>Viva Vere: Nutrition &amp; Wellness Coaching</title>
  <!--
    Social card, 1200x630. Written by brand/og_background.py: edit that, not
    this file. build_brand.sh renders it to static/og.png with the brand
    fonts, and the PNG is what the site serves. Nothing but the sprigs and
    hills sits within 60px of an edge. The tile and tuft match icon.svg.
    Font families are the names inside the static @fontsource files: the 500
    and 600 weights are their own families ("... Medium", "... SemiBold").
    build_brand.sh loads exactly the three faces used here; add a face to its
    FACES list when you use a new weight or style.
  -->
  <defs>
    <linearGradient id="la" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6F8F5E"/><stop offset="1" stop-color="#A9C08F"/></linearGradient>
    <linearGradient id="lb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7F9C6E"/><stop offset="1" stop-color="#BDD0A6"/></linearGradient>
    <linearGradient id="h1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D3DCC3"/><stop offset="1" stop-color="#C2CFB0"/></linearGradient>
    <linearGradient id="h2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9DB28E"/><stop offset=".6" stop-color="#8FA884"/><stop offset="1" stop-color="#A7BCB4"/></linearGradient>
    <linearGradient id="h3" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7E9873"/><stop offset="1" stop-color="#86A08C"/></linearGradient>
    <radialGradient id="glow" cx=".5" cy=".42" r=".6"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".7"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
  </defs>

  <rect width="{W}" height="{H}" fill="#F6F4E8"/>
  <rect width="{W}" height="{H}" fill="url(#glow)"/>
  {sprig([(-20, 600), (40, 460), (30, 250), (120, 40)], 11, 120, .9, 'la')}
  {sprig([(-40, 520), (60, 430), (110, 330), (190, 300)], 6, 90, .7, 'lb')}
  {sprig([(1300, 560), (1200, 420), (1260, 200), (1150, -10)], 11, 125, .9, 'la')}
  {sprig([(1310, 250), (1220, 170), (1100, 110), (980, 60)], 7, 95, .75, 'lb')}
  <path d="{hill('M0 560C180 520 360 540 520 580C700 625 900 600 1080 560C1160 545 1230 548 1280 556V720H0Z')}" fill="url(#h1)"/>
  <path d="{hill('M0 610C220 570 420 600 620 640C820 680 1040 620 1280 590V720H0Z')}" fill="url(#h2)" fill-opacity=".85"/>
  <path d="{hill('M0 668C240 640 480 660 720 690C900 712 1100 690 1280 668V720H0Z')}" fill="url(#h3)"/>

  <!-- The tuft on its pastel blue tile, {TILE}px, centred on x=600 -->
  <rect x="{TX:g}" y="{TY:g}" width="{TILE}" height="{TILE}" rx="{TILE * 17 / 64:.1f}" fill="#D8E8EE" stroke="#7C9082" stroke-opacity=".2" stroke-width="2"/>
  <svg x="{TX:g}" y="{TY:g}" width="{TILE}" height="{TILE}" viewBox="0 0 200 200">
    <g transform="translate(100 98) scale(1.08) translate(-100 -100)">{mark()}</g>
  </svg>

  <g text-anchor="middle">
    <text x="600" y="330" font-family="{SERIF}" font-size="112" font-weight="700" letter-spacing="-1.5" fill="#2F4D2A">Viva Vere</text>
    <!-- x is nudged right by half the tracking so the tracked line stays optically centred -->
    <text x="603" y="380" font-family="{SANS}" font-size="21" font-weight="600" letter-spacing="6" fill="#3F5244">NUTRITION &amp; WELLNESS COACHING</text>
    <text x="600" y="466" font-family="{SERIF_MEDIUM}" font-size="46" font-style="italic" font-weight="500" fill="#3F5244">Living in Complete Alignment</text>
  </g>
  <path d="M568 412h64" stroke="#7E9A6C" stroke-width="2" stroke-linecap="round" stroke-opacity=".8"/>
</svg>
"""
out.write_text(svg)
