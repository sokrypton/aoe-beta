# The Wizard's three action cursors, drawn here in the look of the others (those: tools/import-cursors.py), 34x34:
# cursors/convert.png, his staff with its light lit purple (WIZ_LIGHT, js/render-wizard.js), cursors/heal.png, a heart,
# and cursors/relic.png, an open hand (a relic picked up).
# Run: python3 tools/build-cursors.py. Hotspots live in js/input.js (ACT_CURSORS).
import os
from PIL import Image, ImageDraw
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'cursors')
S=8;N=34
def shade(layers):
    """layers: list of (colour, drawfn) painted in order on a 34 grid by majority; then a 2-px dark outline, as the others have"""
    px=[[None]*N for _ in range(N)]
    for col,fn in layers:
        m=Image.new('L',(N*S,N*S),0); fn(ImageDraw.Draw(m)); m=m.resize((N,N),Image.BOX)
        for y in range(N):
            for x in range(N):
                if m.getpixel((x,y))>=128: px[y][x]=col
    im=Image.new('RGBA',(N,N))
    for y in range(N):
        for x in range(N):
            if px[y][x]: im.putpixel((x,y),tuple(int(px[y][x][i:i+2],16) for i in(1,3,5))+(255,))
            elif any(0<=y+b<N and 0<=x+a<N and px[y+b][x+a] for a in(-2,-1,0,1,2) for b in(-2,-1,0,1,2) if a*a+b*b<=4): im.putpixel((x,y),(16,10,14,255))
    return im
def E(x,y,r,ry=None): ry=ry or r; return lambda d:d.ellipse([(x-r)*S,(y-ry)*S,(x+r)*S,(y+ry)*S],fill=255)
def P(*p): return lambda d:d.polygon([(a*S,b*S) for a,b in p],fill=255)
def L(w,*p):
    def f(d):
        for a,b in zip(p,p[1:]): d.line([a[0]*S,a[1]*S,b[0]*S,b[1]*S],fill=255,width=int(w*S))
        for a in p: d.ellipse([(a[0]-w/2)*S,(a[1]-w/2)*S,(a[0]+w/2)*S,(a[1]+w/2)*S],fill=255)
    return f
def orb(x,y,r,d,m,l): return [(d,E(x,y,r)),(m,E(x-r*.14,y-r*.14,r*.78)),(l,E(x-r*.3,y-r*.32,r*.4)),('#ffffff',E(x-r*.38,y-r*.42,r*.2))]
PU=('#6a2fb8','#a05cf0','#d2a8ff'); GR=('#1f8a3a','#4cc85a','#a8f0a0')
hook=[(17.5,4.6),(12,3.8),(7,6),(4.8,10.5),(6.5,15),(11,18),(29.5,30.5)]
def staff(c): return [('#6b4226',L(3.6,*hook)),('#a8703c',L(2,*[(a-.5,b-.5) for a,b in hook])),('#d9a565',L(.9,*[(a-1,b-1) for a,b in hook[4:]]))]+orb(14,10.6,4.6,*c)
def save(name, layers): shade(layers).save(os.path.join(OUT, name + '.png'))
save('convert', staff(PU))
def heart(k,dx=0,dy=0): return lambda d:[E(11+dx,12.3+dy,7.2*k)(d),E(23+dx,12.3+dy,7.2*k)(d),P((17+dx-13.2*k,15.8+dy),(17+dx+13.2*k,15.8+dy),(17+dx,30.5*k+dy+(1-k)*14))(d)]
SK=('#c98a5c','#f0bd90','#ffdcb8'); fingers=[(9.5,9),(14.3,5.6),(19.2,5.6),(23.8,8.4)]
def finger(w,x,y,dx,dy): return L(w,(x-dx,y-dy),(x*.9+1.8-dx,17))
save('relic', [('#2f55a4',P((11,28),(25,28),(26,33),(10,33))),('#f4cd4a',P((10.4,26.6),(25.4,26.6),(25.6,28.8),(10.4,28.8))),
    (SK[0],P((7.8,14),(26,14),(26.4,21),(23.5,27),(12.5,27),(8,21))),(SK[0],L(4.6,(5,17.5),(10,23)))]+[(SK[0],finger(4.6,x,y,0,0)) for x,y in fingers]
    +[(SK[1],P((8.6,15),(23.6,15),(24,21),(21.5,25.5),(13,25.5),(9,21))),(SK[1],L(3,(4.8,17),(10,22.4)))]+[(SK[1],finger(3,x,y,.5,.3)) for x,y in fingers]
    +[(SK[2],L(1.1,(x-1,y-.6),(x-1,y+3))) for x,y in fingers])
save('heal', [(GR[0],heart(1)),(GR[1],heart(.86,-.7,-.7)),(GR[2],E(9.5,10.5,2.4)),('#ffffff',P((15,11.5),(19,11.5),(19,23.5),(15,23.5))),('#ffffff',P((11,15.5),(23,15.5),(23,19.5),(11,19.5)))])
