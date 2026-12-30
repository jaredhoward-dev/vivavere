# The Viva Vere mark, a microgreens bunch (run: python3 brand/sprout.py).
# Fixed random seeds, so a rerun gives the same file.
# Microgreens bunch: pale stems fanning from one base, paired round seed
# leaves in three greens, back sprouts darker for depth. viewBox 200x200.
import sys, math, random, pathlib
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).parent)

DEFS = '''<defs>
<linearGradient id="g1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4F7A3A"/><stop offset="1" stop-color="#86B05C"/></linearGradient>
<linearGradient id="g2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5E8C42"/><stop offset="1" stop-color="#A2C878"/></linearGradient>
<linearGradient id="g3" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3F6534"/><stop offset="1" stop-color="#6F9A4C"/></linearGradient>
<linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".35"/><stop offset=".55" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
</defs>'''
LEAF = 'M0 0C3 -9 15 -14 25 -10C32 -7 33 1 29 5C21 11 6 9 0 0Z'

def bunch(seed, n, base, spread, hmin, hmax, scale):
    rnd = random.Random(seed)
    bx, by = base
    sprouts = []
    for i in range(n):
        t = (i + rnd.uniform(-.35, .35)) / (n - 1) - .5          # -0.5..0.5 left to right
        ang = t * spread + rnd.uniform(-6, 6)                     # degrees off vertical
        h = rnd.uniform(hmin, hmax) * (1 - abs(t) * .45)
        depth = rnd.random()                                      # 0 back, 1 front
        sprouts.append((depth, ang, h, t))
    sprouts.sort()
    back, front = [], []
    for depth, ang, h, t in sprouts:
        a = math.radians(ang)
        sx = bx + rnd.uniform(-5, 5)
        tx = sx + math.sin(a) * h
        ty = by - math.cos(a) * h
        bend = rnd.uniform(-.16, .16) * h
        c1 = (sx + math.sin(a) * h * .15 + bend * .2, by - h * .35)
        c2 = (tx - math.sin(a) * h * .25 + bend, ty + h * .25)
        d = f'M{sx:.1f} {by}C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {tx:.1f} {ty:.1f}'
        w = (2.6 + depth * 1.2) * scale
        dark = depth < .35
        s = (f'<path d="{d}" stroke="{"#6F8A55" if dark else "#7E9A62"}" stroke-width="{w+1.2:.2f}" stroke-linecap="round"/>'
             f'<path d="{d}" stroke="{"#A3B983" if dark else "#C2D3A0"}" stroke-width="{w:.2f}" stroke-linecap="round"/>')
        # direction at the tip, for the leaf pair
        tip = math.degrees(math.atan2(ty - c2[1], tx - c2[0]))
        spreadl = rnd.uniform(48, 72)
        k = rnd.uniform(.75, 1.05) * scale * (.8 + depth * .3)
        grads = ['g3'] * 2 if dark else rnd.sample(['g1', 'g2', 'g1'], 2)
        for side, g in zip((-1, 1), grads):
            la = tip + side * spreadl + rnd.uniform(-8, 8)
            kk = k * rnd.uniform(.85, 1.1)
            s += (f'<g transform="translate({tx:.1f} {ty:.1f}) rotate({la:.1f}) scale({kk:.2f} {kk*side:.2f})">'
                  f'<path d="{LEAF}" fill="url(#{g})"/><path d="{LEAF}" fill="url(#sheen)"/>'
                  f'<path d="M2 0C10 -2 18 -2 27 -2" stroke="#2F4D2A" stroke-opacity=".35" stroke-width=".9" stroke-linecap="round"/></g>')
        (back if dark else front).append(s)
    return ''.join(back + front)

marks = {
 'sprout':  bunch(3, 9, (100, 180), 70, 96, 132, 1.12),
}
for name, body in marks.items():
    (out / f'{name}.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="none">' + DEFS + '<g transform="translate(100 104) scale(.9) translate(-100 -100)">' + body + '</g></svg>\n')
