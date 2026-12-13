"""Gwanghwamun from the plaza. Run with Blender 4.5 in background, see gate.md.

Source coordinates are metres, +y toward the palace interior, +z up. glTF's
+Y is up and +Z looks back towards the square. Local zero is on the ground.
"""
import bpy
from math import pi, cos, sin, sqrt
from mathutils import Vector as V
from pathlib import Path
from random import Random
from collections import defaultdict
import sys
from urllib.request import urlretrieve

ROOT = Path(__file__).resolve().parents[2]
TMP = ROOT / '.work/city'
TMP.mkdir(parents=True, exist_ok=True)
stone_file = TMP / 'white_plaster_02.jpg'
if not stone_file.exists():
    urlretrieve('https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/white_plaster_02/white_plaster_02_diff_1k.jpg',stone_file)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
rng=Random(1908)
U=rng.uniform
TAU=2*pi
def rgb(s):
    return tuple(((int(s[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4))
def mod(c,m):
    return tuple(min(1, v*m) for v in c)
def vary(c,f=.1):
    return mod(c,U(1-f,1+f))
G = rgb('f4f9ff')      # white-granite masonry, multiplied by the mineral grain map
W = rgb('fcf3e0')      # white lime
T = rgb('3e4550')      # fired roof tile
H = rgb('242835')
J = rgb('33735b')      # dancheong
K = rgb('165144')
P = rgb('65a68c')
R = rgb('9e3830')
RR= rgb('6a211d')
A = rgb('dcaf5d')
B = rgb('346472')
I = rgb('191517')
group='Granite'
parts=defaultdict(lambda: [[],[],[]])

def face(ps,c):
    vs,fs,cs=parts[group]
    j=len(vs)
    vs.extend(ps)
    fs.append(tuple(range(j,j+len(ps))))
    cs.append(c)
def box(x,y,z,a,b,h,c):
    a*=.5;b*=.5;h*=.5
    pts=[(x+i*a,y+j*b,z+k*h) for k in (-1,1) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
    for ids in ((0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)):
        face([pts[i] for i in ids],c)
def quad(a,b,c,d,color):
    face((a,b,c,d),color)
def rect(x,y,z,w,h,c):
    quad((x-w/2,y,z-h/2),(x+w/2,y,z-h/2),(x+w/2,y,z+h/2),(x-w/2,y,z+h/2),c)
def floor(x,y,z,w,d,c):
    quad((x-w/2,y-d/2,z),(x+w/2,y-d/2,z),(x+w/2,y+d/2,z),(x-w/2,y+d/2,z),c)
def ring(x,y,z,rs,c,n=8):
    prev=None
    for radius,height in rs:
        curr=[(x+cos(i*TAU/n)*radius,y+sin(i*TAU/n)*radius,z+height) for i in range(n)]
        if prev:
            for i in range(n):
                quad(prev[i-1],prev[i],curr[i],curr[i-1],c)
        else: face(curr[::-1],c)
        prev=curr
    face(prev,c)
def strut(a,b,r,c,n=5,cap=True):
    a,b=V(a),V(b); axis=(b-a).normalized()
    t=axis.cross(V((0,0,1)))
    if t.length<.001:t=V((1,0,0))
    t.normalize()
    u=axis.cross(t)
    st=[a+r*(cos(i*TAU/n)*t+sin(i*TAU/n)*u) for i in range(n)]
    en=[p+(b-a) for p in st]
    for i in range(n):
        quad(st[i-1],st[i],en[i],en[i-1],c)
    if cap:
        face(st[::-1],c); face(en,c)
def orb(x,y,z,a,b,h,c,n=7,m=4):
    for i in range(m):
        def v(j,i):
            t=j*TAU/n; p=(i/m-.5)*pi
            return (x+a*cos(t)*cos(p),y+b*sin(t)*cos(p),z+h*sin(p))
        for j in range(n):
            q=[v(j,i),v(j+1,i),v(j+1,i+1),v(j,i+1)]
            face(q[1:] if i==0 else q[:3] if i==m-1 else q,c)
def line(a,b,w,c):
    start,end=V(a),V(b)
    vec=(end-start).normalized().cross(V((0,-1,0)))*w*.5
    face([start+vec,end+vec,end-vec,start-vec],c)
def layer_strip(start,end,y,z,h,size,col):
    n=max(1,round((end-start)/size))
    for i in range(n):
        a=start+(end-start)*i/n
        b=start+(end-start)*(i+1)/n
        rect((a+b)/2,y,z,b-a-.017,h-.017,vary(col,.085))

# Arches with separate ashlar courses, wedge-shaped voussoirs, full intrados
# and stepped inner sill. Dimensions from the restoration measurements.
base=.75
top=base+7
depth=7.35
arches=[(-8.85,2.243,4.95),(0,2.785,5.414),(8.85,2.243,4.95)]
def stone_gate():
    # Vertical piers and the foundation underneath the inner path.
    box(0,0,.335,34.8,2*depth,.79,mod(G,.76))
    for left,right,h in [(-17.4,-11.093,top),(-6.607,-2.785,top),(2.785,6.607,top),(11.093,17.4,top)]:
        box((left+right)/2,0,(top+base)*.5,right-left,depth*2,top-base,mod(G,.68))
    for cx,r,h in arches:
        spring=base+h-r
        n=28
        def arch(index,y,radius):
            theta=index*pi/n
            return (cx+radius*cos(theta),y,spring+radius*sin(theta))
        for j in range(n):
            a,b=arch(j,-depth,r),arch(j+1,-depth,r)
            d,c=arch(j,depth,r),arch(j+1,depth,r)
            quad(b,a,(a[0],-depth,top),(b[0],-depth,top),mod(G,.7))
            quad(d,c,(c[0],depth,top),(d[0],depth,top),mod(G,.7))
            quad(b,c,d,a,vary(G,.22))
        # Applied ring with tight reveals at each joint.
        for i in range(21):
            a=(i+.009)*n/21;b=(i+.991)*n/21
            radius=r+(.7 if i==10 else .61)
            y=-depth-.067-(.035 if i==10 else 0)
            quad(arch(b,y,r),arch(a,y,r),arch(a,y,radius),arch(b,y,radius),vary(G,.088))
            quad(arch(a,y,r),arch(b,y,r),arch(b,-depth,r),arch(a,-depth,r),mod(G,.65))
        for s in [-1,1]:
            for i in range(5):
                dh=(spring-base)/5
                rect(cx+s*(r+.3),-depth-.05,base+(i+.5)*dh,.6,dh-.019,vary(G,.085))
            # Doors folded back against the inside of the passage.
            box(cx+s*(r-.065),.95,base+1.87,.13,1.92,3.74,RR)
            for z in [1.15,2.36,3.8]:
                box(cx+s*(r-.155),.95,z,.05,1.92,.102,I)
        ring(cx,-depth-.12,base+h+.27,[(.085,0),(.15,.13),(.095,.34)],G)
    floor(0,0,top+.015,34.8,depth*2,G)
    # Near the openings split each horizontal band where the ring intersects
    # it. Shrinking the width slightly lets the stones run under the arch rim.
    dz=(top-base)/16
    for j in range(16):
        low=base+j*dz
        high=low+dz
        sections=[-17.4]
        for cx,r,h in arches:
            excess=low-(base+h-r)
            if excess>=r+.59: continue
            def span(z):
                rise=max(0,z-(base+h-r))
                return sqrt(max(0,(r+.55)**2-rise*rise))
            width=span(low)
            sections.extend([cx-width,cx+width])
            if excess>-.5:
                w=span(high)
                for side in [-1,1]:
                    a=cx+side*width; b=cx+side*w
                    if abs(a-b) > .002:
                        face([(a,-depth-.016,low),(b,-depth-.016,high),(a,-depth-.016,high)],vary(G))
        sections.append(17.4)
        for lo,hi in zip(sections[::2],sections[1::2]):
            layer_strip(lo,hi,-depth-.021,(low+high)*.5,dz,U(1.18,1.66),G)
    for s in [-1,1]:
        box(17.18*s,0,top+.03,.55,14.85,.17,G)
    # Stone joints on the gate flanks. Add stylized guardian carvings.
    for side in [-1,1]:
        sx=side*17.425
        for row in range(18):
            dh=top/18
            for j in range(11):
                yy=-depth+2*depth*j/11
                lo,hi=yy+.011,yy+2*depth/11-.011
                z0,z1=row*dh+.009,(row+1)*dh-.009
                quad((sx,lo,z0),(sx,hi,z0),(sx,hi,z1),(sx,lo,z1),vary(G))
        guardian(side*16.16,-6.61,top+.04,side)
    for x in [-11.9,-7.0,-3.25,3.25,7,11.9]:
        box(x,-depth-.26,top-.48,.33,.65,.29,G)
        box(x,-depth-.59,top-.48,.17,.014,.10,mod(G,.25))
    # Decorative parapet, alternating carved blocks and pierced charcoal panels.
    global group
    group='Balustrade'
    box(0,0,top+.5,30.1,13.8,1.0,rgb('4a4546'))
    box(0,0,top+1.01,30.25,13.93,.096,rgb('c4b49d'))
    for i in range(-6,7):
        x=i*2.24
        rect(x,-6.92,top+.5,1,.931,rgb('b09b84'))
        rect(x,-6.925,top+.5,.93,.826,rgb('d5c5aa'))
        if i%4==0:
            for k in range(-2,3):
                rect(x+k*.164,-6.941,top+.5,.036,.78,rgb('726c62'))
            for k in range(-1,2):rect(x,-6.942,top+.5,.88,.035,rgb('756959'))
        else:
            for k in range(8):
                t=k*TAU/8
                line((x+.1*cos(t),-6.95,top+.5+.1*sin(t)),(x+.285*cos(t),-6.95,top+.5+.285*sin(t)),.157,W)
            rect(x,-6.96,top+.5,.17,.17,A)
        for k in [-1,1]:
            rect(x+.52*k,-6.953,top+.5,.04,.96,I)
    for s in [-1,1]:
        box(14.84*s,0,top+.57,.47,14.05,1.12,rgb('bdbcaf'))
        box(14.84*s,-6.9,top+1.18,.68,.74,.18,W)

def palace_wall():
    global group
    group='Granite'
    for s in (-1,1):
        for i in range(13):
            span=(140-17.4)/13
            cx=s*(17.4+span*(i+.5))
            h=4.35+max(0,5-i)*.36
            box(cx,0,h/2,span,3.3,h,mod(G,.66))
            n=int(h/.35)
            for j in range(n):
                layer_strip(cx-span/2,cx+span/2,-1.668,h*(j+.5)/n,h/n,U(.61,1.04),mod(G,.94))
            group='Wall tile'
            box(cx,0,h+.155,span+.034,3.63,.3,rgb('8a7d70'))
            box(cx,0,h+.345,span+.1,3.85,.135,H)
            box(cx,0,h+.51,span+.12,4.12,.21,T)
            box(cx,-2.04,h+.385,span+.11,.105,.085,rgb('533c31'))
            for k in range(34):
                x=cx+(k-16.5)*span/34
                quad((x-.139,-2.07,h+.56),(x+.139,-2.07,h+.56),
                     (x+.139,0,h+1.12),(x-.139,0,h+1.12),vary(T,.19))
                if i<6:
                    strut((x,-2.08,h+.62),(x,0,h+1.16),.064,mod(T,1.4),4,False)
                    rect(x,-2.082,h+.61,.123,.123,rgb('67656a'))
            quad((cx+span/2,2.07,h+.56),(cx-span/2,2.07,h+.56),
                 (cx-span/2,0,h+1.12),(cx+span/2,0,h+1.12),T)
            box(cx,0,h+1.165,span+.16,.39,.21,mod(T,1.32))
            group='Granite'

def guardian(x,y,z,s):
    # A stylized seosu at the foot of the stair.
    box(x,y,z+.065,.66,1.32,.13,G)
    orb(x,y,z+.354,.3,.63,.258,mod(G,.85),9,5)
    orb(x,y-.37,z+.589,.323,.31,.294,G,14,9)
    orb(x,y-.598,z+.504,.213,.151,.112,mod(G,.77),10,5)
    # The carved seosu has a short muzzle, a brow and rounded mane.
    orb(x,y-.707,z+.571,.13,.070,.067,mod(G,.6),9,5)
    orb(x,y-.705,z+.452,.156,.035,.032,mod(G,.36))
    for j in range(9):
        theta=TAU*j/12-pi*.166
        orb(x+.267*cos(theta),y-.365,z+.606+.245*sin(theta),.087,.111,.108,mod(G,.79),7,5)
    for t in (-1,1):
        orb(x+.061*t,y-.765,z+.576,.026,.015,.023,mod(G,.24))
        strut((x+.058*t,y-.658,z+.717),(x+.216*t,y-.597,z+.725),.037,G,6)
        for j in range(3):
            orb(x+.228*t+(j-1)*.06,y-.647,z+.199,.045,.088,.076,mod(G,.85))
    for u in [-1,1]:
        orb(x+.23*u,y-.52,z+.231,.105,.183,.097,G)
        orb(x+.226*u,y-.39,z+.797,.092,.092,.107,G)
        orb(x+.154*u,y-.61,z+.65,.054,.039,.042,mod(G,.41))
    orb(x+.14*s,y+.43,z+.498,.13,.176,.125,G)

def woldae():
    global group
    group='Granite'
    box(0,-30.55,.327,29.7,46.4,.712,mod(G,.65))
    for j in range(33):
        dy=46.4/33
        y=-7.35-(j+.5)*dy
        for k in range(18):
            if 7 <= k <= 10: continue
            dx=29.7/18
            floor((k-8.5)*dx,y,.735,dx-.014,dy-.014,vary(G,.103))
    box(0,-30.55,.727,7.01,46.4,.069,mod(G,.6))
    for j in range(39):
        for i in range(-2,3):
            floor(i*1.4,-7.35-(j+.5)*46.4/39,.793,1.387,46.4/39-.013,vary(G))
    for i in range(5):
        hh=.15*(i+1)
        y=-56.05+.46*(i+.5)
        box(0,y,hh/2,29.7,.46,hh,vary(G))
        rect(0,y-.247,hh-.032,29.7,.046,mod(G,.78))
    for s in (-1,1):
        box(3.52*s,-30.55,.817,.28,46.4,.23,G)
        strut((3.52*s,-53.68,.747),(3.52*s,-55.8,.18),.217,G,4)
        guardian(3.52*s,-55.47,.015,s)
        # Low carved railing at both sides of the woldae.
        x=14.54*s
        box(x,-30.55,.762,.54,46.4,.179,G)
        box(x,-30.55,1.446,.31,46.4,.195,G)
        for i in range(26):
            y=-7.7-i*1.824
            ring(x,y,.84,[(.195,0),(.14,.32),(.19,.56),(.194,.72),(.159,.884),(.071,1.01)],vary(G),7)
            if i!=25:
                ring(x,y-.91,.84,[(.11,0),(.071,.31),(.15,.56)],vary(G),6)
stone_gate()
palace_wall()
woldae()

def veneer(level, width, depth_, bottom):
    """Wooden storey. Individual brackets along three primary bays and corners."""
    global group
    group='Dancheong'
    hm=3.2
    box(0,0,bottom+hm*.5,width*2-.09,depth_*2-.13,hm,rgb('321f1c'))
    for sign in (-1,1):
        d=depth_*sign
        # Shutter doors and vertical wood rails.
        for i in range(-7,8):
            step=(width*2)/15
            x=step*i
            box(x,d,bottom+1.135,step-.07,.102,2.165,vary(K,.15))
            box(x,d+.05*sign,bottom+.15,step,.15,.27,R)
            if sign==-1:
                for j in range(8):
                    rect(x+step*(j-3.5)/8,d-.069,bottom+1.31,.034,1.8,P)
                for j in range(6):
                    rect(x,d-.076,bottom+.4+j*.3,step,.033,B)
                for j in range(3):
                    rect(x,d-.086,bottom+.378+j*.659,step,.078,K)
        for x in (-width,-width/3,width/3,width):
            ring(x,d+.064*sign,bottom,[(.27,0),(.252,2.04),(.246,hm)],R,10)
            ring(x,d+.064*sign,bottom,[(.355,0),(.355,.175)],rgb('bcb19d'),10)
            ring(x,d+.064*sign,bottom+1.68,[(.272,0),(.28,.058)],P,10)
            ring(x,d+.064*sign,bottom+1.8,[(.27,0),(.28,.118)],J,10)
        # Multi-colour horizontal tie beams.
        for dh,dy,h,col in [(1.8,.38,.19,J),(1.96,.42,.14,K),(2.06,.44,.055,A),
                              (2.21,.45,.25,J),(2.38,.49,.09,P),(2.49,.58,.1,R),
                              (2.68,.71,.27,K),(2.84,.82,.07,P),(3,.94,.21,J)]:
            box(0,d+sign*.04,bottom+dh,2*width+.73,dy,h,col)
        for j in range(-9,10):
            x=width*j/9
            # Slightly denser set of brackets at the columns.
            overhang=.21*(abs(x)/width)**4
            z=bottom+1.72
            for k in range(3):
                hh=z+.2+.375*k+.3*overhang
                reach=.50+k*.429
                box(x,d+sign*reach*.54,hh,.222,reach,.246,vary(K))
                box(x,d+sign*reach,hh+.061,.243,.193,.19,vary(R))
                box(x,d+sign*reach*.923,hh+.189,.48+.242*k,.165,.112,vary(P))
                if sign==-1:
                    rect(x,d+sign*(reach+.100),hh+.09,.105,.083,A)
                    rect(x,d+sign*(reach+.100),hh-.025,.168,.046,W)
                    for fx in [-1,1]:
                        rect(x+fx*.136,d+sign*(reach*.923+.085),hh+.193,.117,.068,RR)
            if sign==-1:
                # Small petal brackets and profiled lintels, visible from below.
                for dx in (-1,1):
                    strut((x+dx*.3,d-.843,z+.96),(x+dx*.47,d-.89,z+1.27),.092,J,5,False)
                    box(x+dx*.231,d-.487,z+.394,.159,.594,.145,R)
                # Painted petals along the front lintel, underneath each rafter.
                for fx in [-.49,.49]:
                    for a in range(6):
                        theta=a*pi/3
                        xt=x+fx; zz=bottom+2.22
                        line((xt,d-.209,zz),(xt+.115*cos(theta),d-.209,zz+.098*sin(theta)),.063,A if a%2 else P)
                    rect(x+fx,d-.215,bottom+2.22,.074,.075,R)
            for k in [-1,1]:
                x0=x+.136*k
                strut((x0,d+sign*.26,bottom+2.636),(x+.27*k,d+sign*2,bottom+3.42+overhang),.107,J,5,False)
        # Rafters start in the shadow of the tiled apron.
        for i in range(-11,12):
            x=width*i/11
            box(x,d+sign*1.22,bottom+2.891,.31,.29,.287,RR)
            box(x,d+sign*1.22,bottom+2.89,.155,.308,.165,B)
    for sign in (-1,1):
        box(width*sign,0,bottom+1.59,.158,depth_*2,3.18,K)
        for i in range(-6,7):
            x=width*sign
            box(x,.155*i*depth_,bottom+1.49,.318,.166,3.1,R)
            for j in range(2):
                box(x+sign*(.346+.178*j),.155*i*depth_,bottom+2.226+.421*j,.88+j*.564,.28,.26,J)
        for j in range(3):
            box((width+.12+.168*j)*sign,0,bottom+1.97+.451*j,.31,depth_*2+.275,.136,P if j==1 else R)
        for yy in [-depth_,0,depth_]:
            ring(x,yy,bottom,[(.25,0),(.235,3.175)],R)
    # Compound hip supports carry the corners of the rising eaves.
    for sx in (-1,1):
        for sy in (-1,1):
            end=V((sx*(width+3.9),sy*(depth_+3.765),bottom+4.43))
            foot=V((sx*width,sy*depth_,bottom+2.22))
            strut(foot,end,.276,K,7)
            strut(foot+V((0,0,.14)),end+V((0,0,.073)),.198,mod(P,.68),6)
            for j in range(5):
                p=foot.lerp(end,.12+j*.17)
                q=p+V((0,0,-.171))
                strut(p,q,.302,mod(R,.81),6)
                strut(q,q-V((0,0,.052)),.17,A,7)
    # Painted balcony at the lower perimeter.
    if level==0:
        for x in [-13.1,13.1]:
            box(x,0,bottom+.21,.45,11.0,.394,K)
        box(0,0,bottom+.058,26.28,10.95,.24,RR)
    for z,depth,height,c in [(bottom+.2,.424,.17,RR),(bottom+.74,.438,.182,J),(bottom+.868,.468,.06,P)]:
        box(0,-depth_-.254,z,width*2,depth,height,c)
    for i in range(24):
        x=(i-11.5)*(2*width/24)
        box(x,-depth_-.33,bottom+.42,.085,.115,.74,R)
        box(x,-depth_-.33,bottom+.82,.158,.162,.082,W)

def ornament_at(x,y,z,q,side):
    global group
    # End of the dragon ridge and its small line of roof guardians.
    group='Ridge guardians'
    strut((x,y,z),(x+.11*q,y+.09*side,z+.474),.115,T,6)
    strut((x,y,z+.207),(x+.278*q,y+.064*side,z+.352),.104,H,5)
    for j in range(1,7):
        u=j*.50
        xx=x-q*u; yy=y-u*side*.94
        zz=z+.009*u+.033*u*u
        strut((xx,yy,zz),(xx-.065*q,yy,zz+.299),.101,H,5)
        orb(xx-.041*q,yy,zz+.298,.087,.104,.114,T,6,3)
        strut((xx-.065*q,yy,zz+.243),(xx+.113*q,yy-.15,zz+.245),.059,T,5)
def roof(name,a,b,rx,z,h,up,simple=False):
    # Four curved trapezoids with shared hip boundary profiles and a sweeping
    # eave. The two side surfaces end in a common point at either ridge end.
    global group
    group=name
    def pt(i,u,t):
        def base(w):
            return z+h*(.25*t+.75*t*t)+up*w**4*(1-t)+.5*w*w*t
        if i==0:
            return V((u*(a*(1-t)+rx*t),-b*(1-t),base(u)))
        if i==2:
            return V((-u*(a*(1-t)+rx*t),b*(1-t),base(u)))
        c=1 if i==1 else -1
        return V((c*(a*(1-t)+rx*t),u*b*c*(1-t),base(u)+.5*(1-u*u)*t))
    for i in range(4):
        normal=V([(0,-1,0),(1,0,0),(0,1,0),(-1,0,0)][i])
        step=round(2*(a if i%2==0 else b)/(.254 if not simple else .55))
        slices=6 if not simple else 3
        for j in range(step):
            u1=-1+j*2/step
            u2=-1+(j+1)*2/step
            center=(u1+u2)/2
            col=vary(T,.24)
            lip=.074
            for n in range(slices):
                v1=n/slices;v2=(n+1)/slices
                p1=pt(i,u1,v1)
                p2=pt(i,u2,v1)
                p3=pt(i,u2,v2)
                p4=pt(i,u1,v2)
                if simple:
                    quad(p1,p2,p3,p4,col)
                    continue
                # Convex roll over the overlap, shallow concave valley between.
                def path(v):
                    lift=max(0,1-v) if i%2 else 1
                    return [pt(i,u1,v),pt(i,center-.39/step,v)+V((0,0,.017*lift)),pt(i,center,v)+V((0,0,.112*lift)),pt(i,center+.39/step,v)+V((0,0,.017*lift)),pt(i,u2,v)]
                aa,bb=path(v1),path(v2)
                for k in range(4):
                    c=mod(col,[.63,1.34,.95,.79][k])
                    if k==1 or k==2: c=mod(c,1+.11*n%2)
                    if i%2 and n+1==slices:face([aa[k],aa[k+1],bb[k]],c)
                    else:quad(aa[k],aa[k+1],bb[k+1],bb[k],c)
            front=pt(i,u1,0);back=pt(i,u2,0)
            for topz,botz,tint in [(0,-.143,H),(-.144,-.21,W),(-.21,-.256,R),(-.256,-.38,K)]:
                vec=V((0,0,topz));off=V((0,0,botz))
                quad(front+off,back+off,back+vec,front+vec,tint)
                if simple:break
            # Curved underside and individually exposed rafter ends.
            offset=V((0,0,-.375))
            def under(t):
                p=pt(i,t,.41)
                p.z=pt(i,t,0).z-.926
                return p
            quad(front+offset,under(u1),under(u2),back+offset,mod(J,.53))
            if simple:continue
            if i!=2:
                origin=pt(i,center,0)
                p=origin+normal*.033+V((0,0,.022))
                side=V((-normal.y,normal.x,0))
                face([p+side*.092*cos(a*TAU/8)+V((0,0,.092*sin(a*TAU/8))) for a in range(8)],mod(col,1.67))
                if i==0:
                    rect(p.x,p.y-.01,p.z,.064,.064,T)
                x=origin-normal*.053-V((0,0,.443))
                strut(under(center)-V((0,0,.06)),x,.087,vary(K),4,False)
                face([x+side*.085*cos(a*TAU/5)+V((0,0,.085*sin(a*TAU/5))) for a in range(5)],rgb('e5c78c'))
        # Lime ridge and the rounded cap of the outer hip.
        for j in range(9):
            u=j/9
            p=pt(i,1,u)+V((0,0,.107));q=pt(i,1,(j+1)/9)+V((0,0,.107))
            strut(p,q,.23,W,6,False)
            strut(p+V((0,0,.153)),q+V((0,0,.153)),.167,T,6,False)
        if not simple:
            origin=pt(i,1,0)
            ornament_at(origin.x,origin.y,origin.z+.335,1 if origin.x>0 else -1,1 if origin.y>0 else -1)
            group=name
    for j in range(18):
        u=j/9-1
        p=pt(0,u,1)+V((0,0,.231))
        q=pt(0,u+1/9,1)+V((0,0,.231))
        strut(p,q,.306,W,8,False)
        strut(p+V((0,0,.201)),q+V((0,0,.201)),.19,T,7,False)
    for sx in [-1,1]:
        end=pt(0,sx,1)
        ring(end.x,0,end.z+.08,[(.406,0),(.355,.6),(.22,.892),(.1,1.158)],T)
        strut((end.x,0,end.z+.561),(end.x+sx*.45,0,end.z+.811),.186,H,5)
        strut((end.x+sx*.45,0,end.z+.811),(end.x+sx*.36,0,end.z+1.10),.137,T)
        for s in [-1,1]:
            strut((end.x+s*.256,.18,end.z),(end.x+s*.236,.17,end.z+1.34),.036,H)

veneer(0,12.9,5.9,8.46)
roof('Lower eaves',17.72,10.07,8.52,11.98,3.55,1.39)
veneer(1,11.32,4.925,12.591)
roof('Upper eaves',16.165,9.021,8.1,16.41,3.34,1.376)

# Hand-plotted gold lettering, read from right to left. The stroke drawing
# evokes the order of the calligraphy without embedding the original artwork.
def plaque():
    global group
    group='Black lacquer'
    dz=14.575
    face_y=-6.765
    box(0,face_y+.115,dz,4.276,.205,1.138,I)
    for x in [-2.196,2.196]:
        box(x,face_y,dz,.104,.156,1.284,RR)
        box(x,face_y-.087,dz,.044,.032,1.284,A)
    for zz in [-.605,.605]:
        box(0,face_y,dz+zz,4.481,.156,.082,RR)
        box(0,face_y-.089,dz+zz,4.481,.022,.024,A)
    group='Gilt strokes'
    strokes=[
        [[(6,87),(5,11),(10,5)],[(6,90),(36,91),(35,57)],[(9,74),(34,76)],[(8,58),(33,60)],
         [(59,90),(91,92),(90,11),(82,4),(71,10)],[(60,90),(60,55)],[(60,74),(90,76)],[(60,58),(90,60)]],
        [[(35,92),(26,73),(14,58),(3,49)],[(24,66),(24,7)],[(55,93),(54,21),(58,13),(69,10),(88,11),(94,17),(92,32)],
         [(84,77),(74,66),(54,52),(38,45)]],
        [[(46,94),(47,53)],[(15,83),(30,63)],[(80,86),(72,73),(61,62)],[(5,49),(49,51),(93,55)],
         [(34,49),(29,28),(20,16),(4,5)],[(57,51),(55,21),(58,11),(69,8),(88,10),(93,16),(92,28)]]]
    for k,paths in enumerate(strokes):
        for j,path in enumerate(paths):
            ps=[((k-1)*1.226+(x-50)*.00912,face_y-.018-j*.00034,dz+(z-50)*.00972) for x,z in path]
            for i in range(len(ps)-1):
                a,b=V(ps[i]),V(ps[i+1])
                p=(b-a).normalized().cross(V((0,-1,0)))
                w=(.029+.013*abs(a.z-b.z)/max(.05,(a-b).length))
                face((a+p*w,b+p*w*1.15,b-p*w*1.07,a-p*w*.94),A)
            for p in ps:
                face([(p[0]+.043*cos(i*TAU/6),p[1]-.001,p[2]+.036*sin(i*TAU/6)) for i in range(6)],A)
plaque()

# Heungnyemun and small gate-court wings are depth cues through the arches.
# They are low-detail silhouettes, located within the unplayable palace zone.
def court():
    global group
    group='Palace cloister'
    for side in [-1,1]:
        cx=side*36
        box(cx,75,1.4,51,4,.82,rgb('b5ac93'))
        box(cx,75,3.15,51,3,2.85,K)
        for x in range(11,62,3):
            box(side*x,73.42,3.16,.33,.33,2.95,R)
        box(cx,75,4.58,51,5,.468,J)
        for edge in [-1,1]:
            quad((cx-25.5,75+4*edge,4.57),(cx+25.5,75+4*edge,4.57),
                 (cx+25.5,75,6.77),(cx-25.5,75,6.77),T)
        box(side*65,51,2.68,3.5,85,4.64,RR)
        box(side*65,51,5.21,6.67,85,1.11,T)
    box(0,75,1.35,24,11,.95,rgb('b5ac93'))
    for x in [-9,-3,3,9]:
        ring(x,71,1.76,[(.352,0),(.34,3.5)],R)
        box(x,70.86,5.31,1.46,3,.7,J)
    box(0,75,5.15,19.2,9,.76,K)
    box(0,75,8.01,16.35,7.7,3.8,RR)
    for x in range(-8,9,2):
        box(x,71.04,8.4,1.7,.27,2.1,J)
    for name,a,b,r,base in [('Court eave',12.66,8.62,6,5.85),('Court crown',11.827,7.33,6,9.89)]:
        roof(name,a,b,r,base,2.9,1.12,True)
        parts[name][0][:]=[(x,y+75,z) for x,y,z in parts[name][0]]
    group='Granite'
    box(0,42,.308,124,70,.72,mod(G,.73))
    # The procession axis continues behind the entrance.
    for i in range(28):
        floor(0,8.35+i*2.42,.71,7.33,2.4,vary(G))
    for sx in (-1,1):
        box(sx*3.83,41,.711,.28,68,.26,G)
        for i in range(12):
            x=sx*(10+3.57*i)
            box(x,70.9,1.11,2.98,3,.72,vary(G))
    group='Palace cloister'
    box(0,91,4.1,40,4,6.5,mod(K,.74))
    for x in range(-18,19,3):
        box(x,88.89,4,.4,.4,6,RR)
        box(x,88.48,6.7,2.1,1,.88,J)
    box(0,88.25,7.35,41,3,1.29,T)
court()

# Construct bulk mesh buffers to keep the draw-call count independent of
# the number of tiles. Split by material and architectural group only.
def material(name,stone=False,metal=False):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    m.use_backface_culling=False
    tree=m.node_tree
    bsdf=tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value=.88 if stone else .31 if metal else .63
    bsdf.inputs['Metallic'].default_value=.42 if metal else 0
    color=tree.nodes.new('ShaderNodeVertexColor')
    color.layer_name='Pigment'
    socket=color.outputs['Color']
    if stone:
        tex=tree.nodes.new('ShaderNodeTexImage')
        tex.image=bpy.data.images.load(str(stone_file))
        blend=tree.nodes.new('ShaderNodeMixRGB')
        blend.blend_type='MULTIPLY'
        blend.inputs[0].default_value=1
        tree.links.new(socket,blend.inputs[1])
        tree.links.new(tex.outputs['Color'],blend.inputs[2])
        socket=blend.outputs['Color']
    tree.links.new(socket,bsdf.inputs['Base Color'])
    return m
stone=material('Granite grain',True)
wood=material('Mineral paints')
gilded=material('Gilt',False,True)
tris=0
for name,(vertices,faces,colors) in parts.items():
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    tris+=sum(len(f)-2 for f in faces)
    print(name,len(faces),sum(len(f)-2 for f in faces))
    attr=mesh.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='CORNER')
    if name=='Granite':
        uv=mesh.uv_layers.new(name='stone')
        uv.data.foreach_set('uv',[a for x,y,z in vertices for a in ((x+y*.638)/4.686,(z+y*.91)/4.686)])
    attr=mesh.color_attributes.get('Pigment')
    attr.data.foreach_set('color',[a for f,c in zip(faces,colors) for i in f for a in (*c,1.0)])
    mesh.materials.append(stone if name=='Granite' else gilded if name=='Gilt strokes' else wood)
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
print('Total triangles',tris)
# glTF core plus KHR_mesh_quantization. No geometry decoder or extra runtime
# download. A uniform scale per node keeps the source normal directions intact.
def pack_glb(source, target):
    import numpy as np
    import json,struct
    def chunk(payload,kind,padding):
        data=payload+padding*((4-len(payload)%4)%4)
        return struct.pack('<I4s',len(data),kind)+data
    f=source.read_bytes()
    jsonlen,=struct.unpack_from('<I',f,12)
    doc=json.loads(f[20:20+jsonlen])
    data=memoryview(f)[28+jsonlen:]
    views=doc['bufferViews']
    acc=doc['accessors']
    chunks=[data[v['byteOffset']:v['byteOffset']+v['byteLength']] for v in views]
    doc['extensionsUsed']=doc['extensionsRequired']=['KHR_mesh_quantization']
    for node in doc['nodes']:
        primitive=doc['meshes'][node['mesh']]['primitives'][0]
        attrs=primitive['attributes']
        def decode(name):
            a=acc[attrs[name]]
            dtype={5126:'<f4',5123:'<u2',5121:'u1'}[a['componentType']]
            raw=np.frombuffer(chunks[a['bufferView']],dtype).reshape((a['count'],-1))
            return raw.astype(np.float32)/np.iinfo(raw.dtype).max if a.get('normalized',False) else raw
        def encode(name,arr,component,normalized):
            a=acc[attrs[name]]
            a['componentType']=component
            a['normalized']=normalized
            views[a['bufferView']]['byteStride']=arr.strides[0]
            chunks[a['bufferView']]=arr.tobytes()
        p=decode('POSITION')
        # 0.1 mm to 5 mm grid, chosen per component group. Use powers of ten
        # or exact halves so coincident masonry courses quantize consistently.
        step=next(unit for unit in (.0001,.00025,.0005,.001,.002,.0025,.005,.01) if abs(p).max()<unit*32766)
        q=np.rint(p/step).astype('<i2')
        a=acc[attrs['POSITION']]
        a['max']=q.max(axis=0).tolist()
        a['min']=q.min(axis=0).tolist()
        node['scale']=[step]*3
        encode('POSITION',np.pad(q,((0,0),(0,1))),5122,False)
        n=decode('NORMAL')
        if len(n):
            bad=np.linalg.norm(n,axis=1)<.5
            if bad.any():
                n=n.copy()
                n[bad]=[0,1,0]
        encode('NORMAL',np.pad(np.rint(n*127).astype('i1'),((0,0),(0,1))),5120,True)
        col=decode('COLOR_0')
        if col.shape[1]==3:
            col=np.pad(col,((0,0),(0,1)),constant_values=1)
            acc[attrs['COLOR_0']]['type']='VEC4'
        encode('COLOR_0',np.rint(col*255).clip(0,255).astype('u1'),5121,True)
    binary=bytearray()
    for v,data in zip(views,chunks):
        binary.extend(bytes((-len(binary))%4))
        v['byteOffset']=len(binary)
        v['byteLength']=len(data)
        binary.extend(data)
    doc['buffers'][0]['byteLength']=len(binary)
    payload=chunk(json.dumps(doc,separators=(',',':')).encode(),'JSON'.encode(),b' ')+chunk(binary,b'BIN\0',b'\0')
    tmp=target.with_suffix('.tmp')
    tmp.write_bytes(struct.pack('<4sII',b'glTF',2,len(payload)+12)+payload)
    tmp.replace(target)

path=ROOT/'public/seoul/gate.glb'
path.parent.mkdir(exist_ok=True,parents=True)
unpacked=TMP/'gate-unpacked.glb'
bpy.ops.export_scene.gltf(filepath=str(unpacked),export_format='GLB',export_yup=True,
                          export_vertex_color='ACTIVE',export_animations=False,export_cameras=False,export_lights=False)

pack_glb(unpacked,path)

if '--preview' in sys.argv:
    scene.render.engine='CYCLES'
    scene.cycles.samples=5
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=2
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='JPEG'
    scene.render.image_settings.quality=92
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.world=bpy.data.worlds.new('Outdoor')
    scene.world.color=(.42,.59,.82)
    bpy.ops.object.light_add(type='SUN',location=(0,0,35))
    sun=bpy.context.object
    sun.rotation_euler=V((.59,.84,-.98)).to_track_quat('-Z','Y').to_euler()
    sun.data.color=(1,.891,.77)
    sun.data.energy=4.7
    sun.data.angle=.042
    bpy.ops.mesh.primitive_plane_add(size=500,location=(0,0,-.01))
    ground=bpy.context.object
    groundMat=bpy.data.materials.new('Preview only')
    groundMat.diffuse_color=(.253,.24,.216,1)
    ground.data.materials.append(groundMat)
    bpy.ops.object.camera_add()
    camera=bpy.context.object
    scene.camera=camera
    for title,w,h,at,focus,lens in [
        ('front',1440,860,(0,-73,2.2),(0,0,10),42),
        ('angle',1100,705,(35,-49,5.0),(0,0,9),36),
        ('close',1080,662,(4,-20,2.3),(0,0,11),28),
    ]:
        scene.render.resolution_x=w; scene.render.resolution_y=h
        camera.location=at; camera.data.lens=lens
        camera.rotation_euler=(V(focus)-V(at)).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(TMP/('gate-'+title+'.jpg'))
        bpy.ops.render.render(write_still=True)
