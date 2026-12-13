"""Original articulated cast accessories and portrait meshes, in millimetres.

Run blender -b --factory-startup -t 4 -P scripts/render-cast.py
Coordinates below use +Y up, +Z towards camera. Mesh-local UV.x is the paint
zone used by cast.js. UV.y stores a signed coefficient for eyelids and jaw.
"""
import bpy as b, math, random
from pathlib import Path
from math import cos, sin, pi, atan2, sqrt, exp
from mathutils import Vector
root=Path(__file__).resolve().parents[1]
b.ops.wm.read_factory_settings(use_empty=True)
V=Vector
TAU=pi*2
rand=random.Random(3515)
skin=1
locks=2
mouth=3
sclera=4
iris=5
black=6
rose=7
cloth=8
metal=9
accent=10
scarlet=11
linen=12
beard=13
def clamp(x,a=0,b=1):return min(max(x,a),b)
def G(x,w):return exp(-(x/w)**2)
def ramp(x,a,b):
    t=clamp((x-a)/(b-a))
    return t*t*(3-2*t)
def mix(a,b,t):return a+(b-a)*t
def mul(rgb,s):return tuple(c*s for c in rgb)
def curve(tab,t):
    i=0
    while i+2<len(tab) and t>tab[i+1][0]:i+=1
    a,p,q,z=tab[max(i-1,0)],tab[i],tab[i+1],tab[min(i+2,len(tab)-1)]
    step=q[0]-p[0];u=clamp((t-p[0])/step)
    return tuple(mix(p[j],q[j],u*u*(3-2*u))+u*(1-u)*step*((1-u)*(q[j]-a[j])/(q[0]-a[0])-u*(z[j]-p[j])/(z[0]-p[0])) for j in range(1,len(p)))
def path(points,u):
    a=[(i,*p) for i,p in enumerate(points)]
    return V(curve(a,u*(len(points)-1)))
class Mesh:
    def __init__(self,name):
        self.name=name;self.v=[];self.c=[];self.f=[];self.u=[]
    def vertex(self,p,zone,c=1,move=0):
        x,y,z=p
        self.v.append((x*.001,-z*.001,y*.001));self.u.append((float(zone),1-move))
        self.c.append(tuple(c if isinstance(c,(list,tuple)) else (c,c,c))+(1,))
        return len(self.v)-1
    def grid(self,nu,nv,fn,zone,loop=False,reverse=False):
        rows=[]
        for j in range(nv+1):
            r=[]
            for i in range(nu+(not loop)):
                a=fn(i/nu,j/nv)
                if isinstance(a,Vector):a=(a,1)
                r.append(self.vertex(a[0],zone,*a[1:]))
            rows.append(r)
            if not j:continue
            prev=rows[j-1]
            for i in range(nu):
                h=(i+1)%len(r)
                f=(prev[i],prev[h],r[h],r[i])
                self.f.append(f[::-1] if reverse else f)
    def ball(self,p,r,zone,c=1,nu=12,nv=7,move=0,angle=0):
        def body(u,v):
            a=u*TAU;t=(v-.5)*pi
            x,y,z=(r[0]*sin(a)*cos(t),r[1]*sin(t),r[2]*cos(a)*cos(t))
            return ((p[0]+x*cos(angle)-y*sin(angle),p[1]+x*sin(angle)+y*cos(angle),p[2]+z),c,move)
        self.grid(nu,nv,body,zone,True)
    def tube(self,points,radius,zone,c=1,nu=6,nv=9,flat=1,up=(0,0,1),move=0):
        centers=[path(points,i/nv) for i in range(nv+1)]
        frames=[];n=V(up)
        for i,p in enumerate(centers):
            axis=(centers[min(i+1,nv)]-centers[max(i-1,0)]).normalized()
            if abs(axis.dot(n))>.98:n=axis.orthogonal()
            right=axis.cross(n).normalized()
            n=right.cross(axis).normalized()
            frames.append((right,n))
        def body(u,v):
            k=round(v*nv);p=centers[k]
            a=u*TAU
            r=radius(v) if callable(radius) else radius
            right,n=frames[k]
            return (p+r*(sin(a)*right+cos(a)*n*flat),c(u,v) if callable(c) else c,move)
        self.grid(nu,nv,body,zone,True)
    def box(self,p,r,roundness,zone,c,nu=16,nv=10):
        def shape(u,v):
            a=u*TAU;t=(v-.5)*pi
            bend=lambda f:math.copysign(abs(f)**roundness,f)
            return ((p[0]+bend(sin(a)*cos(t))*r[0],p[1]+bend(sin(t))*r[1],p[2]+bend(cos(a)*cos(t))*r[2]),c)
        self.grid(nu,nv,shape,zone,True)
    def save(self):
        g=b.data.meshes.new(self.name)
        g.from_pydata(self.v,[],self.f)
        g.update()
        for f in g.polygons:f.use_smooth=True
        uv=g.uv_layers.new(name='Pigment')
        uv.data.foreach_set('uv',[v for e in g.loops for v in self.u[e.vertex_index]])
        colors=g.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
        colors.data.foreach_set('color',[c for rgb in self.c for c in rgb])
        g.color_attributes.active_color=colors
        ob=b.data.objects.new(self.name,g);b.context.collection.objects.link(ob)
        print(self.name,len(self.v),len(self.f)*2)
        return ob

# Anatomical planes rather than an ellipsoid. Chin, jaw angle, outer cheek,
# temples and occipital mass transition separately at each level.
profile=[
(-103,2,72,68),(-100,18,83,47),(-94,31,87,22),(-86,44,87,1),
(-73,56,86,-19),(-60,61,88,-43),(-40,65,90,-75),
(-25,69,89,-91),(-9,73,88,-99),(7,73,85,-103),(24,73,89,-104),
(47,75,90,-101),(66,74,85,-94),(80,70,78,-83),(95,56,64,-68),
(108,35,44,-49),(115,13,21,-24),(117,.4,0,-1)]
def headshape(y,g):
    w,f,b=curve(profile,y)
    return (w*(1-.11*g*ramp(y,-19,-96)),f-2*g*ramp(y,-58,-88),b)
def features(x,y,g):
    a=abs(x)
    cheeks=4.8*G(a-41,21)*G(y+14,15)+1.4*g*G(a-38,29)*G(y+23,26)
    temples=-3*G(a-61,11)*G(y-17,16)
    hollow=-4.2*G(a-47,16)*G(y+36,17)
    brow=(5-1.5*g)*G(a-29,24)*G(y-25,8)+1.35*G(a-12,8)*G(y-21,13)
    orbit=-8.4*G(a-31,18)*G(y-10,11)
    below=1.7*G(a-32,16)*G(y-1,4)-1.4*G(a-32,16)*G(y+3,5)
    bridge=(20.5-3.5*g)*ramp(y,33,-27)*G(x,9+.05*(27-y))*ramp(y,-44,-28)
    tip=(5-.6*g)*G(x,9)*G(y+26,6.8)+9*G(a-12.1,5.7)*G(y+31,6.3)
    philtrum=(2*G(a-4,2.9)-.9*G(x,3))*G(y+40,6)
    nasolabial=-1.4*G(a-(19-.44*(y+34)),2.9)*G(y+40,17)
    lips=(2.8*G(y+47,5)+3.6*G(y+58,5)-2*G(y+66,5))*G(x,19)
    dimple=-2.7*G(a-25,4.7)*G(y+52,5.1)
    chin=5*G(y+83,10)*G(x,25)
    return cheeks+temples+hollow+brow+orbit+below+bridge+tip+philtrum+nasolabial+lips+dimple+chin
def surface(x,y,g):
    w,f,b=headshape(y,g)
    side=.4*(b+f)
    q=clamp(abs(x)/w)
    return mix(side,f,(1-q*q)**.38)+features(x,y,g)*ramp(q,1,.84)
def face(g):
    m=Mesh('PortraitF' if g else 'PortraitM')
    n=50
    ys=[-103,-101,-99,-96,-92,-88,-82,-76,-70,-65,-61,-58,-55,-52,-49,-46,-43,-40,-38,-36,-34,-32,-30,-28,-26,-24,-21,-18,-15,-12,-9,-6,-3,0,3,5,8,11,14,17,20,23,26,29,32,36,40,46,53,61,69,76,83,90,96,102,107,111,114,116,117]
    def skull(u,v):
        i=round(u*(n+26))
        y=ys[round(v*(len(ys)-1))]
        w,f,b=headshape(y,g);side=.4*(b+f)
        if i<=n:
            t=(i/n-.5)*2
            x=w*sin(t*(.9+.67*t*t))
            z=surface(x,y,g)
            ax=abs(x)
            rose=G(ax-42,20)*G(y+17,14)*.18+G(ax,18)*G(y+27,12)*.12
            under=G(ax-31,19)*G(y-4,6)*.14+G(ax-32,19)*G(y-14,6)*.28
            shade=(1-under-.24*G(ax-13,12)*G(y+36,4)-.12*G(ax-22,5)*G(y+47,11)-.12*G(ax,22)*G(y+65,5))
            shade*=1-.19*ramp(y,-63,-99)*ramp(z,67,29)
            shade*=1-.21*ramp(y,49,79)
            shade*=rand.uniform(.964,1.026)
            c=mul((1,.98-rose,.92-rose*.84),shade)
        else:
            a=(i-n)*pi/26
            x=w*cos(a)
            z=side+(b-side)*sin(a)
            c=(.87,.82,.74)
        return ((x,y,z),c, -ramp(y,-49,-67)*ramp(y,-100,-71)*G(x,27)*ramp(z,55,86)*.53)
    m.grid(n+26,len(ys)-1,skull,skin,True)
    for s in [-1,1]:
        # Ear bowl with separate helix, antihelix and tragus.
        m.ball((s*73,-5,-8),(10,29,14),skin,(.96,.79,.71),14,11,angle=-s*.12)
        m.ball((s*78,-3,-2),(6,19,10),skin,(.55,.36,.29))
        m.tube([(s*75,8,3),(s*76,19,-1),(s*80,21,-10),(s*83,10,-16),(s*82,-8,-16),(s*77,-24,-7),(s*76,-28,1)],3.5,skin,(1,.84,.73),8,16)
        m.tube([(s*81,15,-8),(s*83,3,-7),(s*82,-6,-11),(s*80,-19,-5)],2.7,skin,(.91,.75,.66))
        m.ball((s*82,-9,3),(3,6,4),skin,(.98,.84,.78))
        m.ball((s*9.6,-34.3,surface(s*9.6,-34.3,g)+.4),(3.7,1.64,1.9),rose,(.11,.065,.055),14,7,angle=s*.32)
        # Eye whites follow an almond-shaped opening. Both lid margins animate.
        width=14.9+g*.9
        def eye(u,v):
            t=u*2-1;x=s*(31+t*width)
            h=max(0,1-t*t)**.78
            line=10.2+t*(1.52+g*.61)
            y=line+mix(-4.18,5.36+.85*g,v)*h
            z=surface(x,y,g)+.57+4.6*h*(1-.46*(2*v-1)**2)
            return x,y,z
        def white(u,v):
            x,y,z=eye(u,v)
            return ((x,y,z),mul((.90,.83,.76),(.77-.51*ramp(v,.45,1))*(.74+.26*sin(pi*u))),v)
        m.grid(18,6,white,sclera,False,s<0)
        # Iris, limbal ring and pupil conform to eye curvature, clipped to lids.
        def irisPatch(u,v):
            t=(2*u-1)*.408-.032
            h=sqrt(max(.0001,1-((u-.5)*2)**2))
            lo=max(.018,.538-h*.655)
            hi=min(.979,.538+h*.655)
            f=mix(lo,hi,v)
            x,y,z=eye((t+1)/2,f)
            radius=sqrt(((u-.5)*2)**2+((f-.538)/.655)**2)
            bright=.13+.79*G(radius-.68,.26)
            tone=bright*(1-.81*ramp(radius,.78,1))*(1-.61*ramp(f,.61,.94))
            tone*=1+.12*sin(atan2(f-.538,u-.5)*38)
            return ((x,y,z+.31),mul((.139,.061,.033),tone),f)
        m.grid(18,10,irisPatch,iris,False,s<0)
        p=eye(.486,.55)
        m.ball((p[0],p[1],p[2]+.6),(2.53,2.77,.67),black,(.005,.003,.002),12,7,.61)
        m.ball((p[0]-1.86,p[1]+1.6,p[2]+1.15),(.81,.89,.41),sclera,(1,1,1),8,5,.78)
        for upper in [False,True]:
            def lid(u,v):
                x,y,z=eye(u,float(upper))
                f=sin(pi*u)**.51
                a=1 if upper else -1
                y+=a*v*(3.7+2.9*f)
                z=mix(z+.36,surface(x,y,g)-.53,v)+1.8*sin(v*pi)*f
                shade=.58+.43*sin(pi*v*.87)
                return ((x,y,z),mul((1,.76,.65),shade) if upper else mul((1,.86,.79),shade),float(upper)*(1-v))
            m.grid(17,4,lid,skin,False,(s<0)==upper)
            pts=[]
            for i in range(10):
                x,y,z=eye(i/9,float(upper))
                pts.append((x,y,z+.72))
            m.tube(pts,lambda t:(.74+g*.25 if upper else .39)*(.19+.81*sin(t*pi)**.57),black,(.017,.009,.006) if upper else (.30,.127,.097),6,16,move=float(upper))
        for j in range(2 if g else 3):
            brow=[]
            for i in range(10):
                t=i/9;x=s*(10+46*t)
                y=24+3.4*g+5.6*sin(pi*t*.95)-1.8*t+.87*j
                brow.append((x,y,surface(x,y,g)+.68))
            m.tube(brow,lambda t:(1.15 if g else 1.55)*(.17+.9*sin(pi*t**.65)**.48),black,(.046,.023,.016),6,13,.64)
    # Separate upper vermilion border and lower lip, with a recessed opening.
    def edge(u):
        t=u*2-1;x=24*t
        y=-53.7+3*t*t+.97*G(x,5)
        return (x,y,(1-t*t)**.62)
    def seam(u,v):
        x,y,f=edge(u)
        return ((x,y+mix(.51,-.68,v)*f,surface(x,y,g)+.88),(.067,.013,.013),-v*f)
    m.grid(24,2,seam,black,False,True)
    for upper in [True,False]:
        def vermilion(u,v):
            x,y,f=edge(u)
            y+=((.43+v*(5.5+1.75*G(abs(x)-7,4)-G(x,3))) if upper else (-.61-6.6*v))*f
            z=surface(x,y,g)+.53+sin(pi*v)*f*(2.9 if upper else 3.05)
            col=mul((1,.67-.23*g,.68-.2*g),.58 if upper else .87)
            return ((x,y,z),col,0 if upper else -(1-.69*v)*f)
        m.grid(24,4,vermilion,mouth,False,not upper)
    m.save()
for g in (0,1):face(g)

def hair(style):
    m=Mesh(style)
    tied=style in ('Bun','Tail','Long')
    curly=style=='Curl'
    def border(a):
        A=abs(atan2(sin(a),cos(a)))
        y=curve([(0,63),(.5,64),(.83,55),(1.15,27),(1.32,7),(1.41,14),(1.55,25),(1.76,19),(2,-15),(2.38,-39),(pi,-52)],A)[0]
        return y+(5 if tied else -4)*G(A,.58)-8*G(a-.58,.16)
    def cap(a,t,r=0):
        y=mix(border(a),117,sin(t*pi*.5))
        w,zf,zb=headshape(y,tied)
        x=w*sin(a)
        if cos(a)>0:z=surface(x,y,tied)
        else:z=mix(.4*(zb+zf),zb,-cos(a))
        depth=(8 if tied else 10)+6*G(t-.51,.3)+(5 if curly else 0)
        wave=2*cos(11*a-t*8)+.6*cos(29*a+t*4) if not curly else 5*sin(10*a+8*t)*cos(22*t)
        f=(depth+wave+r)*ramp(t,-.04,.22)
        if abs(t-1)<.0001:f=depth
        p=V((x,y,z))
        p+=V((sin(a)*cos(t*pi*.5),sin(t*pi*.5),cos(a)*cos(t*pi*.5)))*f
        p.x-=4*sin(t*pi*.5)
        p.y+=G(a,.8)*G(t-.47,.26)*(1-t)*(4 if tied else 13)
        return p
    def base(u,v):
        a=TAU*u-pi
        return (cap(a,v),.74+.19*cos(22*a+v*18)+.07*cos(37*a-v*16))
    m.grid(57,16,base,locks,True)
    def strand(pts,width,dark=1,nu=6,nv=11,flat=.54):
        shade=lambda u,v:dark*(.74+.26*cos(u*TAU)+.13*cos(2*u*TAU)+.23*sin(pi*v))
        m.tube(pts,lambda t:width*(.035+.98*sin(t*pi)**.56),locks,shade,nu,nv,flat)
    if not curly:
        # Curved ridges along the part and down each temple.
        for i in range(45):
            a=i*TAU/45-pi+.025*rand.uniform(-1,1)
            strength=rand.uniform(.73,1.36)
            pts=[]
            for j in range(9):
                t=j/8
                k=a-.37*sin(pi*t)*G(a,.94)+.21*t
                pts.append(cap(k,t*.90+.012,1.1+rand.uniform(-1,1)))
            strand(pts,rand.uniform(2.9,5.2),strength,6,12,.75)
        if not tied:
            for i in range(19):
                a=-.99+i*.092;t=i/18
                p=cap(a,.48+.22*t)
                bend=cap(a-.19,.29,5)
                fin=cap(a-.37,.065,3)
                fin.y-=11*sin(pi*t)**.72+rand.uniform(-4,3)
                fin.z+=3
                strand([p,bend,fin],rand.uniform(6.5,9),rand.uniform(.84,1.33),7,10,.87)
            for i in range(5):
                a=.79+.087*i
                strand([cap(a-.13,.6),cap(a,.25,4),cap(a+.17,.021,1)],6,rand.uniform(.85,1.35))
    else:
        for j in range(7):
            N=32-3*j
            for i in range(N):
                a=(i+.43*j)*TAU/N-pi+rand.uniform(-.04,.04)
                p=cap(a,.11+j*.133+rand.uniform(-.03,.04),-6)
                r=rand.uniform(12,16.5)
                m.ball(p,(r*1.13,r,r*1.09),locks,rand.uniform(.67,1.11),7,4)
                if i%3!=0:
                    n=V((sin(a),.12+.25*j,cos(a))).normalized()
                    tangent=V((cos(a),0,-sin(a)))
                    pts=[p+n*r*.89+r*.78*(tangent*cos(k)+n.cross(tangent)*sin(k)) for k in [0,.92,1.83,2.7,3.7,4.7,5.5]]
                    strand(pts,4.5,rand.uniform(.84,1.31),5,8,.98)
    if style=='Bun':
        m.ball((0,47,-116),(47,42,37),locks,.92,21,11)
        for k in range(14):
            a=k*TAU/14
            pts=[]
            for i in range(9):
                t=i*pi/8
                pts.append((47*sin(t)*sin(a+t*.67),47+43*sin(t)*cos(a+t*.67),-116+38*cos(t)))
            strand(pts,7.8,rand.uniform(.8,1.46),6,10)
        m.tube([(-25,78,-112),(23,71,-114),(38,63,-116)],1.65,metal,(.93,.65,.29))
        m.ball((39,63,-116),(4,4,4),metal,(1,.84,.65))
    if style in ('Long','Tail'):
        if style=='Tail':
            m.ball((0,32,-117),(28,22,23),locks)
            m.ball((0,22,-127),(26,10,22),cloth,(.03,.023,.017))
            for i in range(12):
                a=i*TAU/12
                x=sin(a)*16
                strand([(x,26,-116+12*cos(a)),(x*1.4,5,-145+14*cos(a)),(x*1.6+4,-61,-142+15*cos(a)),(x*1.33-3,-119,-123+15*cos(a)),(x*1.3-1,-171+rand.uniform(-23,14),-136+8*cos(a))],12,rand.uniform(.78,1.3),6,12,1.)
        else:
            for i in range(28):
                a=1.52+i*(TAU-3.04)/27
                x=74*sin(a)
                z=102*cos(a)
                strand([cap(a,.59),cap(a,.31,6),(x*1.07,-25,z*1.04),(x*1.12,-76,z*1.02-11),(x*1.08,-131,-117+87*abs(x/75)**2),(x*1.23,-195+rand.uniform(-18,21),-133+91*abs(x/75)**2)],18,rand.uniform(.68,1.32),7,17,1.07)
    m.save()
for name in ['Sweep','Curl','Bun','Long','Tail']:hair(name)

# Garments and travel equipment use the chest joint as their origin.
def tailoring():
    tux=Mesh('Formal')
    silk=(.012,.014,.021); blackSatin=(.019,.021,.027)
    gilt=(.78,.47,.16)
    for sign in [-1,1]:
        def bow(u,v):
            a=u*TAU
            x=sign*(4+53*v)
            h=14+12*v+3*sin(v*5)
            y=222+sin(a)*h+2.6*v
            z=100-9*v+cos(a)*(11.4+1.7*cos(v*9))+2.2*cos(4*a)
            return ((x,y,z),mul(silk,.76+.46*abs(sin(3*a))))
        tux.grid(24,9,bow,cloth,True,sign>0)
        tux.ball((sign*55,224,91),(4,25,11),cloth,blackSatin)
        tux.tube([(sign*8,222,112),(sign*19,224,111),(sign*41,230,108),(sign*55,236,104)],1.35,cloth,(.006,.007,.01),5,6)
        tux.tube([(sign*9,214,111),(sign*24,211,109),(sign*39,211,108),(sign*54,212,104)],1.05,cloth,(.035,.037,.042),5,5)
        tux.tube([(sign*5,219,78),(sign*40,223,69),(sign*68,230,37),(sign*75,236,-7)],13,cloth,silk,7,12,.52)
    tux.box((0,222,103),(15,18.8,14.5),.67,cloth,(.024,.024,.027))
    for i in range(3):
        y=163-47*i
        z=[117,133,144][i]
        tux.ball((0,y,z),(4.8,5,3),metal,(.213,.18,.15))
        tux.ball((0,y,z+1.7),(3.65,4,2),cloth,(.016,.017,.019),9,5)
    tux.save()
    m=Mesh('Brooch')
    # Pearl and brass wreath clasp.
    for i in range(8):
        a=i*pi/4
        m.ball((70+cos(a)*6.7,153+sin(a)*6.7,112),(2.4,3.2,2.1),metal,gilt,8,4)
    m.ball((70,153,114),(4.9,5.2,3.8),metal,(.9,.83,.65))
    m.save()
    n=Mesh('Necklace')
    # Two curved strands, close to the throat and across the bodice.
    for i in range(37):
        a=(i/36-.5)*3.46
        x=84*sin(a)
        y=201+42*(1-cos(a))
        z=85*cos(a)+3
        n.ball((x,y,z),(3.15,3.1,3.2),metal,(.86,.75,.56),7,5)
    n.ball((0,193,97),(6.3,8.7,5.7),metal,gilt)
    n.ball((0,192,100),(4.3,6.5,4.7),metal,(.54,.016,.035))
    n.save()

def trail():
    m=Mesh('Travel')
    tape=(.018,.021,.026);dark=(.036,.043,.049);hard=(.092,.083,.067)
    zipper=(.173,.154,.128);white=(.76,.78,.74);leather=(.217,.113,.052)
    m.box((0,-39,-169),(142,187,78),.56,cloth,dark)
    m.box((0,-34,-196),(137,177,68),.56,accent,(.43,.43,.43))
    m.box((0,-107,-245),(106,88,39),.49,cloth,(.042,.051,.061))
    m.box((0,-108,-269),(96,74,18),.54,accent,(.77,.77,.77))
    m.box((0,-42,-289),(80,5,3),.62,cloth,tape,12,6)
    m.box((0,-43,-292),(68,1.7,1.6),.55,metal,zipper,12,6)
    m.box((0,-167,-280),(73,4,3),.56,cloth,white,12,6)
    m.box((0,68,-261),(66,25,8),.45,cloth,tape,12,6)
    m.box((0,63,-270),(40,2,2),.48,cloth,white,12,6)
    for x in [-16,0,16]:
        m.tube([(x-6,72,-271),(x+6,80,-271)],2,linen,white,6,3)
    for z in [-179,-209]:
        m.tube([(-127,-145,z),(-141,2,z),(-122,93,z),(-80,136,z),(0,143,z),(80,136,z),(122,93,z),(141,2,z),(127,-145,z)],3.9,cloth,tape,7,24)
    m.tube([(-46,126,-195),(-38,171,-191),(0,177,-191),(38,171,-191),(46,126,-195)],8,cloth,tape,7,12,.76)
    m.tube([(52,-42,-293),(50,-46,-294),(48,-63,-295)],3.1,metal,zipper,6,4)
    m.box((48,-62,-295),(6,9,2),.57,cloth,leather,8,6)
    for s in [-1,1]:
        # Thick shoulder webbing following the traps down to the side buckle.
        p=[(s*77,98,-173),(s*95,167,-119),(s*106,217,-66),(s*104,233,-14),(s*96,211,73),(s*93,147,116),(s*96,37,139),(s*112,-44,121),(s*140,-95,75),(s*175,-127,-25),(s*139,-131,-142)]
        m.tube(p,lambda t:22-8*ramp(t,.64,.77),cloth,dark,12,30,.34,up=(0,0,1))
        for dx in (-15,15):
            m.tube([(x+dx,y+1,z+9) for x,y,z in p[3:8]],1.4,cloth,(.088,.093,.10),5,12)
        m.box((s*95,65,147),(22.5,16,5.83),.54,metal,hard,12,6)
        m.box((s*95,65,153),(15.2,8.5,3.3),.47,cloth,tape,12,6)
        m.box((s*96,128,132),(14,7,4),.43,linen,white,12,6)
        m.box((s*139,-131,-167),(29,78,41),.52,cloth,tape,12,6)
        m.box((s*145,-156,-164),(24,38,42),.57,cloth,dark,12,6)
        m.box((s*143,-73,-164),(25,8,39),.58,accent,(.59,.59,.59),10,5)
        m.tube([(s*102,110,-209),(s*94,48,-253),(s*98,-8,-253),(s*103,-71,-253),(s*103,-130,-244)],10.1,cloth,tape,6,14,.48)
        m.box((s*98,12,-257),(14,21,6),.52,metal,hard,10,6)
        m.box((s*98,13,-263),(10.3,11.6,4),.41,cloth,tape,10,5)
        m.tube([(s*70,-52,-289),(s*91,-88,-282),(s*90,-143,-280),(s*68,-169,-278)],1.49,cloth,tape,5,10)
    m.save()

tailoring()
trail()
# Crowd-scale meshes retain silhouette and all UV paint zones.
for obj in list(b.context.scene.objects):
    if obj.name in ('Formal','Brooch','Necklace'):continue
    small=obj.copy();small.data=obj.data.copy()
    small.name=obj.name+'Lite';small.data.name=small.name
    b.context.collection.objects.link(small)
    mod=small.modifiers.new('Phone','DECIMATE')
    mod.ratio=.255 if obj.name.startswith('Portrait') else .21
    mod.use_collapse_triangulate=True
    b.context.view_layer.objects.active=small
    b.ops.object.modifier_apply(modifier=mod.name)


out=root/'public/common/portraits.glb'
b.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_vertex_color='ACTIVE',export_yup=True,export_materials='NONE',export_normals=True,export_texcoords=True,export_animations=False,export_cameras=False,export_lights=False)
print('Wrote',out,out.stat().st_size)
