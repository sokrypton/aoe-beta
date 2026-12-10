# Cut an AI-generated cursor sheet into the action cursors, pixel for pixel. The sheet is big-pixel art on flat magenta
# in a grid of cells: its pixel pitch and phase are found from the image's own edges, each big pixel read back as ONE
# pixel (the median of its middle, past JPEG noise), the magenta keyed out, near-identical colours merged, and each
# cell's icon centred, an extra black ring round it, in 34x34 as cursors/<name>.png. Nothing is resized.
#   python3 tools/import-cursors.py sheet.jpeg [cols rows name1,name2,...]
import os, sys
import numpy as np
from PIL import Image
sheet = sys.argv[1]
cols, rows = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (4, 2)
names = (sys.argv[4] if len(sys.argv) > 4 else 'chop,mine,build,attack,forage,fish,board,drop').split(',')
N = 34   # (the cursor's size: a 32-px icon and its extra outline ring)
RING_ALPHA = 255   # (the ring's strength: 130 a soft one)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'cursors'); os.makedirs(OUT, exist_ok=True)
im = np.asarray(Image.open(sheet).convert('RGB')).astype(int); H, W, _ = im.shape

def fit(g, n):   # the grid's pitch and phase: where its edges line up best
    best = None
    for p in np.arange(8, 64, 0.01):
        if n / p > 200: continue
        for ph in np.arange(0, p, 0.5):
            idx = np.round(ph + np.arange(0, n / p) * p).astype(int); idx = idx[idx < len(g)]
            sc = g[idx].mean()
            if best is None or sc > best[0]: best = (sc, p, ph)
    # (a multiple of the pitch lines up as well: take the finest that fits nearly as well)
    sc, p, ph = best
    while p / 2 >= 8:
        h = max(((g[np.round(q + np.arange(0, n / (p / 2)) * (p / 2)).astype(int)[np.round(q + np.arange(0, n / (p / 2)) * (p / 2)).astype(int) < len(g)]].mean(), q) for q in np.arange(0, p / 2, 0.5)))
        if h[0] < 0.8 * sc: break
        p, ph, sc = p / 2, h[1], h[0]
    return p, ph
gx = np.abs(np.diff(im, axis=1)).sum(2).sum(0).astype(float); gy = np.abs(np.diff(im, axis=0)).sum(2).sum(1).astype(float)
px, phx = fit(gx, W); py, phy = fit(gy, H)
# block k: between edges k-1 and k (an edge at diff index i lies at i + 0.5)
xs = [phx + 0.5 + k * px for k in range(-1, int(W / px) + 2)]; ys = [phy + 0.5 + k * py for k in range(-1, int(H / py) + 2)]
xs = [x for x in xs if -px < x < W]; ys = [y for y in ys if -py < y < H]
NX, NY = len(xs) - 1, len(ys) - 1
grid = np.zeros((NY, NX, 3), int)
for j in range(NY):
    for i in range(NX):
        x0, x1, y0, y1 = xs[i], xs[i + 1], ys[j], ys[j + 1]
        q = im[max(0, int(y0 + (y1 - y0) * 0.3)):min(H, int(y1 - (y1 - y0) * 0.3)) + 1, max(0, int(x0 + (x1 - x0) * 0.3)):min(W, int(x1 - (x1 - x0) * 0.3)) + 1]
        grid[j, i] = np.median(q.reshape(-1, 3), 0) if q.size else (255, 0, 255)
r, g, b = grid[..., 0], grid[..., 1], grid[..., 2]
bg = (r > 150) & (b > 150) & (g < 110) & (np.abs(r - b) < 90)
print(f'pitch {px:.2f}x{py:.2f} px -> {NX}x{NY} pixels')
for n, name in enumerate(names[:cols * rows]):
    cx0, cx1 = round(n % cols * NX / cols), round((n % cols + 1) * NX / cols); cy0, cy1 = round(n // cols * NY / rows), round((n // cols + 1) * NY / rows)
    m = ~bg[cy0:cy1, cx0:cx1]; c = grid[cy0:cy1, cx0:cx1]
    yy, xx = np.nonzero(m)
    if not len(xx): print(name, 'empty'); continue
    m, c = m[yy.min():yy.max() + 1, xx.min():xx.max() + 1], c[yy.min():yy.max() + 1, xx.min():xx.max() + 1]
    h, w = m.shape
    if w > 32 or h > 32: print(f'{name}: {w}x{h} — bigger than 32, cropped to its middle')
    # merge colours that JPEG split (within ~14 of a commoner one): the art's own palette back
    cols_ = {}
    for p in c[m]: cols_[tuple(p)] = cols_.get(tuple(p), 0) + 1
    pal = []
    for p, k in sorted(cols_.items(), key=lambda t: -t[1]):
        if not any(sum((a - b) ** 2 for a, b in zip(p, q)) < 14 ** 2 for q in pal): pal.append(p)
    snap = lambda p: min(pal, key=lambda q: sum((a - b) ** 2 for a, b in zip(p, q)))
    out = Image.new('RGBA', (N, N), (0, 0, 0, 0)); op = out.load(); ox, oy = (N - w) // 2, (N - h) // 2
    for y in range(h):
        for x in range(w):
            if m[y, x] and 0 <= ox + x < N and 0 <= oy + y < N: op[ox + x, oy + y] = snap(tuple(c[y, x])) + (255,)
    # an extra ring of black round the whole icon (its straight sides only — with the corners too it reads heavy)
    ring = [(x, y) for y in range(N) for x in range(N) if not op[x, y][3] and any(0 <= x + dx < N and 0 <= y + dy < N and op[x + dx, y + dy][3] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    for x, y in ring: op[x, y] = (20, 16, 12, RING_ALPHA)
    out.save(os.path.join(OUT, name + '.png')); print(f'{name}: {w}x{h}, {len(pal)} colours')
