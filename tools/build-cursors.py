# The action cursors (desktop): 16x16 pixel art, each a grid of palette letters, outlined black (4-neighbour) and saved
# at 2x as cursors/<action>.png. Edit a grid, run: python3 tools/build-cursors.py. Hotspots live in js/input.js (ACT_CURSORS).
import os
# 16x16 pixel-art action cursors: shapes painted on a grid, then a black outline pass (4-neighbour)
from PIL import Image
P = dict(K=(20,16,12), w=(197,138,75), d=(138,90,43), s=(226,231,236), g=(160,168,178), G=(98,106,116), y=(232,185,15), Y=(170,125,10),
         b=(222,170,96), B=(156,107,46), r=(214,52,68), R=(140,24,40), f=(170,190,204), F=(110,135,155), e=(240,246,248), t=(214,187,138), T=(160,128,80), L=(110,190,60), n=(60,44,30))
def icon(rows):
    rows = [r.ljust(16, '.') for r in rows] + ['.' * 16] * (16 - len(rows))
    im = Image.new('RGBA', (16, 16), (0, 0, 0, 0)); px = im.load()
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            if c != '.': px[x, y] = P[c] + (255,)
    # outline: transparent pixels touching paint (4-neighbour) turn black
    out = im.copy(); po = out.load()
    for y in range(16):
        for x in range(16):
            if px[x, y][3]: continue
            if any(0 <= x+dx < 16 and 0 <= y+dy < 16 and px[x+dx, y+dy][3] and px[x+dx,y+dy][:3] != P['K'] for dx, dy in ((1,0),(-1,0),(0,1),(0,-1))):
                po[x, y] = P['K'] + (255,)
    return out
ICONS = {
 'chop': [
  '................',
  '.....gG.........',
  '....sgGG........',
  '...ssgGG........',
  '.sssggG.........',
  'sssgg.wd........',
  'ssgg...wd.......',
  '.sg.....wd......',
  '.........wd.....',
  '..........wd....',
  '...........wd...',
  '............wd..',
  '.............wd.',
  '..............w.',
 ],
 'mine': [
  '................',
  '................',
  '......sssgg.....',
  '....sssgG.......',
  '...swGGG........',
  '...sGGG.........',
  '..ssGGwd........',
  '..sgG.wwd.......',
  '..sG...wwd......',
  '..g.....wwd.....',
  '..g......wwd....',
  '..........wwd...',
  '...........wwd..',
  '............wwd.',
  '.............w..',
 ],
 'forage': [  # basket of berries
  '................',
  '....bBBBBb......',
  '...b......b.....',
  '..rRrrRrrrRr....',
  '.rrRrrrRrRrrr...',
  '.bbBbbBbbBbbB...',
  '.bBbbBbbBbbBb...',
  '..bbBbbBbbBb....',
  '..BbbBbbBbbB....',
  '...BBBBBBBB.....',
 ],
 'fish': [
  '................',
  '................',
  '................',
  '...........F....',
  '...ffff...FF....',
  '..ffffffFFF.....',
  '.efnfffffFF.....',
  '.eeeeffffFF.....',
  '..eeeeeeFFF.....',
  '...eeee...FF....',
  '...........F....',
 ],
 'build': [
  '................',
  '....ss..........',
  '...ssgg.........',
  '..ssggG.........',
  '.ssggG..........',
  '.sggGwd.........',
  '..gG..wd........',
  '.......wd.......',
  '........wd......',
  '.........wd.....',
  '..........wd....',
  '...........wd...',
  '............wd..',
  '.............wd.',
  '..............w.',
 ],
 'attack': [  # sword, point up-left
  's...............',
  '.ss.............',
  '.sss............',
  '..sss...........',
  '...ssg..........',
  '....ssg.........',
  '.....ssg........',
  '......ssg.yY....',
  '.......sgyY.....',
  '........yY......',
  '.......yYdd.....',
  '......yY..dd....',
  '...........dd...',
  '............yY..',
 ],
 'board': [  # an anchor
  '.....gG.........',
  '....g..G........',
  '.....gG.........',
  '..gggsgggG......',
  '.....sG.........',
  '.....sG.........',
  '.....sG.........',
  '.s...sG...G.....',
  '.ss..sG..GG.....',
  '..sssssgGG......',
  '....ssgG........',
 ],
}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'cursors')
os.makedirs(OUT, exist_ok=True)
for k, rows in ICONS.items():
    icon(rows).resize((32, 32), Image.NEAREST).save(os.path.join(OUT, k + '.png'))
