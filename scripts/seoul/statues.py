"""Original sculpture studies for the square. Run blender -b -t 3 -P scripts/seoul/statues.py
Pass -- preview to render stills in .work/statues. Coordinates in metres (east, south, up).
"""
import bpy as b
from math import sin, cos, pi, sqrt, exp, atan2, tan
from mathutils import Vector as V, Matrix
from random import Random
from pathlib import Path
import sys

root=Path(__file__).resolve().parents[2]
b.ops.wm.read_factory_settings(use_empty=True)
rand=Random(1418)
T=2*pi
scene=b.context.scene
signFont=b.data.fonts.load(str(root/'node_modules/pretendard/dist/public/static/Pretendard-Bold.otf'))
hanja=b.data.fonts.load('/System/Library/Fonts/AppleSDGothicNeo.ttc')
stoneTexture=b.data.images.load(str(root/'public/kart/textures/Concrete.jpg'))

def material(name,tint,metal,rough,texture=False):
    mat=b.data.materials.new(name)
    mat.use_nodes=True
    mat.diffuse_color=(*tint,1)
    n=mat.node_tree
    p=n.nodes.get('Principled BSDF')
    p.inputs['Metallic'].default_value=metal
    p.inputs['Roughness'].default_value=rough
    p.inputs['Base Color'].default_value=(*tint,1)
    if texture:
        tex=n.nodes.new('ShaderNodeTexImage')
        tex.image=stoneTexture
        n.links.new(tex.outputs['Color'],p.inputs['Base Color'])
    return mat

stone=material('Granite',(.72,.70,.66),.025,.87,True)
seam=material('Granite joints',(.26,.24,.22),.05,.88)
ink=material('Incised Hangul',(.032,.028,.022),.32,.65)
gold=material('Golden bronze',(.52,.29,.093),.79,.465)
edge=material('Burnished detail',(.681,.405,.162),.84,.40)
shade=material('Aged brass',(.194,.092,.031),.75,.51)
bronze=material('Patinated bronze',(.13,.103,.081),.723,.53)
patina=material('Weathered folds',(.082,.084,.079),.69,.55)
relief=material('Highlight',(.216,.175,.12),.755,.45)
black=material('Deep ochre',(.085,.045,.018),.55,.45)
data={}
def add(v,f,m,sm=True):
    vertices,faces,smooth=data.setdefault(m,([],[],[]))
    start=len(vertices)
    vertices.extend((x,-y,z) for x,y,z in v)
    faces.extend([tuple(j+start for j in reversed(face)) for face in f])
    smooth.extend([sm]*len(f))
def bridge(rows,m,sm=True,cap=True):
    k=len(rows[0])
    faces=[]
    for j in range(1,len(rows)):
        for i in range(k):
            a=(j-1)*k+i
            c=(j-1)*k+((i+1)%k)
            faces.append((a,c,c+k,a+k))
    if cap: faces.extend([tuple(range(k-1,-1,-1)),tuple(range((len(rows)-1)*k,len(rows)*k))])
    add([p for row in rows for p in row],faces,m,sm)
def signed(x,p):return (1 if x>=0 else -1)*abs(x)**p

def loft(m,rings,n=28,pleat=None,power=1,sm=True):
    rows=[]
    for i,(h,x,y,w,d) in enumerate(rings):
        row=[]
        for j in range(n):
            a=T*j/n
            factor=1 if pleat is None else pleat(i,a)
            row.append((x+w*signed(cos(a),power)*factor,y+d*signed(sin(a),power)*factor,h))
        rows.append(row)
    bridge(rows,m,sm)
def cyl(m,x,y,z,r,h,n=24,lip=.018):
    l=min(lip,h*.24,r*.20)
    loft(m,[(z,x,y,r-l,r-l),(z+l,x,y,r,r),(z+h-l,x,y,r,r),(z+h,x,y,r-l,r-l)],n)
def ball(m,c,r,n=12,k=8,rot=None):
    if isinstance(r,(float,int)):r=(r,)*3
    rows=[]
    for i in range(k+1):
        a=(i/k-.5)*(pi-.04)
        vec=[V((cos(a)*r[0]*cos(j*T/n),cos(a)*r[1]*sin(j*T/n),sin(a)*r[2])) for j in range(n)]
        rows.append([V(c)+(rot@v if rot else v) for v in vec])
    bridge(rows,m)
def tube(m,coords,rads,n=8,side=(1,0,0),ridge=0):
    path=[V(v) for v in coords]
    rows=[]
    if isinstance(rads,(float,int)):rads=[rads]*len(path)
    prev=V(side)
    for i,(p,r) in enumerate(zip(path,rads)):
        t=(path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
        if abs(t.dot(prev))>.99: prev=t.orthogonal().normalized()
        u=(prev-prev.dot(t)*t).normalized()
        v=t.cross(u)
        prev=u
        ru,rv=(r,r) if isinstance(r,(float,int)) else r
        rows.append([p+(u*ru*cos(a)+v*rv*sin(a))*(1+ridge*sin(a*7+i*.25)) for a in [j*T/n for j in range(n)]])
    bridge(rows,m)
def ring(m,c,rx,ry,width,plane='xy',n=32):
    u,v={'xy':((1,0,0),(0,1,0)),'yz':((0,1,0),(0,0,1)),'xz':((1,0,0),(0,0,1))}.get(plane,plane) if isinstance(plane,str) else plane
    tube(m,[V(c)+V(u)*rx*cos(j*T/n)+V(v)*ry*sin(j*T/n) for j in range(n+1)],width,6,side=V(u).cross(V(v)))
def box(m,c,dim,bv=.015,tilt=(0,0,0),top=None,offset=(0,0)):
    w,d,h=dim;h2=h/2
    tw,td=top or (w,d)
    bvl=min(w*.22,d*.22,tw*.22,td*.22,h*.3,bv)
    rot=Matrix.Identity(3)
    for ax,a in zip('XYZ',tilt):
        if a:rot=Matrix.Rotation(a,3,ax)@rot
    rows=[]
    for z,scale in [(-h2,bvl),(-h2+bvl,0),(h2-bvl,0),(h2,bvl)]:
        t=(z+h2)/h
        a=(w*(1-t)+tw*t)/2-scale
        b2=(d*(1-t)+td*t)/2-scale
        e=bvl if scale==0 else bvl*.25
        pts=[(a,b2-e),(a-e,b2),(-a+e,b2),(-a,b2-e),(-a,-b2+e),(-a+e,-b2),(a-e,-b2),(a,-b2+e)]
        rows.append([V(c)+rot@V((x+offset[0]*(t-.5),y+offset[1]*(t-.5),z)) for x,y in pts])
    bridge(rows,m,False)

def words(m,text,center,size,axis=0,font=signFont,spacing=1.0):
    # Convert typographic outlines to joined local geometry.
    fontCurve=b.data.curves.new('lettering','FONT')
    fontCurve.font=font
    fontCurve.body=text
    fontCurve.size=size
    fontCurve.resolution_u=3
    fontCurve.extrude=.014
    fontCurve.space_character=spacing
    fontCurve.align_x='CENTER';fontCurve.align_y='CENTER'
    obj=b.data.objects.new('type',fontCurve)
    scene.collection.objects.link(obj)
    dep=b.context.evaluated_depsgraph_get()
    old=obj.evaluated_get(dep)
    shape=old.to_mesh()
    vs=[]
    for v in shape.vertices:
        x,y,z=v.co
        vs.append(V(center)+V((x*cos(axis)+z*sin(axis),-x*sin(axis)+z*cos(axis),y)))
    add(vs,[p.vertices[:] for p in shape.polygons],m,False)
    old.to_mesh_clear()
    b.data.objects.remove(obj,do_unlink=True)
    b.data.curves.remove(fontCurve)

def stonecourse(z0,z1,w,d,W,D,nx,ny):
    # Continuous core with angled, individually chamfered granite facing panels.
    h=z1-z0; z=(z1+z0)/2
    box(seam,(0,0,z),(w-.12,d-.12,h),.012,top=(W-.12,D-.12))
    for sign in (-1,1):
        for side,n in enumerate([nx,ny]):
            for i in range(n):
                f=(i+.5)/n-.5
                a=.20; gap=.016
                if side==0:
                    box(stone,(f*(w+W)/2,sign*((d+D)/4-a/2),z),(w/n-gap,a,h-gap),.014,top=(W/n-gap,a),offset=((W-w)*f,sign*(D-d)/2))
                else:
                    box(stone,(sign*((w+W)/4-a/2),f*(d+D-.81)/2,z),(a,(d-.41)/n-gap,h-gap),.014,top=(a,(D-.41)/n-gap),offset=(sign*(W-w)/2,(D-d)*f))

def face(m,dark,high,y,h,s,king):
    # Local zero at tip of chin. Cross sections blend jaw and ears into brow.
    def pt(x,f,z):return(x*s,y+s*f,h+s*z)
    def bll(mat,x,f,z,rx,ry,rz):
        ball(mat,pt(x,f,z),(s*rx,s*ry,s*rz),14,9)
    def pipe(mat,pts,rs,n=8):
        tube(mat,[pt(*p) for p in pts],[r*s for r in rs],n)
    def head(rings,mat=m,n=32):
        loft(mat,[(h+s*z,0,y+s*mid,w*s,d*s) for z,mid,w,d in rings],n)
    head([(-.29,-.055,.305,.29),(.03,-.05,.30,.295),(.22,-.055,.31,.32)])
    head([(-.01,.10,.12,.23),(.047,.06,.235,.294),(.14,.015,.304,.312),(.24,0,.333,.33),(.34,-.012,.339,.351),(.45,-.012,.346,.319),(.505,-.017,.343,.337),(.6,-.017,.338,.345),(.74,-.03,.336,.338),(.825,-.04,.285,.30),(.92,-.06,.113,.13)])
    for sign in [-1,1]:
        x=sign
        bll(m,x*.345,-.04,.332,.06,.079,.136)
        bll(dark,x*.373,.012,.339,.032,.04,.082)
        pipe(m,[(x*.323,.005,.258),(x*.371,.031,.312),(x*.363,.042,.407),(x*.326,.034,.448)],[.027,.023,.027,.014])
        pipe(m,[(x*.04,.305,.422),(x*.135,.30,.417),(x*.205,.258,.417),(x*.27,.193,.439)],[.016,.027,.028,.007])
        pipe(dark,[(x*.038,.31,.43),(x*.111,.311,.442),(x*.164,.29,.44),(x*.239,.229,.448)],[.006,.01,.012,.006])
        bll(dark,x*.128,.309,.445,.026,.018,.019)
        pipe(dark,[(x*.036,.33,.496),(x*.105,.316,.522),(x*.19,.276,.535),(x*.274,.193,.521)],[.01,.03,.027,.005])
        pipe(m,[(x*.026,.33,.52),(x*.116,.315,.542),(x*.225,.241,.54)],[.015,.029,.009])
        pipe(m,[(x*.08,.345,.278),(x*.12,.321,.24),(x*.177,.289,.161)],[.015,.017,.003])
        bll(m,x*.062,.33,.275,.049,.047,.035)
        bll(dark,x*.057,.363,.263,.027,.015,.012)
        pipe(dark,[(x*.005,.373,.205),(x*.061,.366,.205),(x*.15,.32,.175),(x*.20,.277,.158),(x*.248,.252,.185)],[.018,.033,.028,.012,.002])
        pipe(m,[(0,.357,.135),(x*.09,.337,.143),(x*.15,.304,.173)],[.019,.018,.004])
        pipe(dark,[(0,.361,.153),(x*.09,.34,.159),(x*.145,.314,.173)],[.006,.005,.003])
    pipe(m,[(0,.336,.247),(0,.369,.28),(0,.351,.33),(0,.316,.419),(0,.287,.528)],[.046,.059,.048,.038,.049],11)
    for i in range(-10,11):
        x=i/10; side=abs(x)
        pipe(m if i%2 else high,[(x*.24,.29-.08*side,.104),(x*.217,.326-.068*side,.025),(x*.165,.352-.055*side,-.089),(x*.114,.373-.044*side,-.21+.06*side),(x*.04,.367,-(.39 if king else .49)+.185*side+.018*sin(i*7.4))],[.038,.036,.031,.021,.002],6)
    if king:
        head([(.59,-.025,.369,.374),(.67,-.04,.388,.381),(.84,-.05,.37,.37),(.96,-.079,.32,.302),(1.013,-.08,.245,.239),(1.026,-.08,.07,.10)])
        for z,r in [(.603,.365),(.643,.382),(.913,.352)]:
            ring(high,pt(0,-.054,z),s*r,s*r,s*.013)
        for x in [-1,1]:
            bll(m,.105*x,-.18,1.012,.119,.197,.127)
            pipe(high,[(0,.05,.948),(.14*x,-.02,1.106),(.20*x,-.21,1.09),(.118*x,-.373,.955)],[.018,.018,.012,.015])
    else:
        head([(.60,-.033,.475,.46),(.665,-.045,.42,.42),(.85,-.047,.364,.366),(.97,-.047,.25,.255),(1.064,-.04,.082,.08)])
        for x in [-1,1]:
            pipe(m,[(x*.34,-.055,.659),(x*.37,-.105,.397),(x*.45,-.179,.094),(x*.56,-.271,-.057)],[.133,.156,.178,.193])
        for i in range(8):
            a=i*pi/4
            pipe(high,[(0,-.04,1.05),(.24*cos(a),-.045+.24*sin(a),.971),(.36*cos(a),-.045+.36*sin(a),.858),(.423*cos(a),-.04+.423*sin(a),.657)],[.015]*4,5)
        bll(m,0,-.03,1.083,.103,.103,.112)
        for i in [-1,0,1]:
            pipe(m,[(0,-.03,1.14),(i*.06,-.039,1.255),(i*.105,-.041,1.29 if i else 1.36)],[.032,.029,.012])

def scrollwork(cx,y,z,r,direction=1,orientation=0):
    # Relief in the brocade and in the bronze throne panels.
    def pos(x,h):
        return (cx+r*x*cos(orientation),y-r*x*sin(orientation),z+h*r)
    for j in [0,1,2]:
        pts=[]
        for i in range(21):
            a=i*.41*direction; R=1-i*.042
            u,v=R*cos(a)*.58+.38,R*sin(a)*.48
            angle=j*T/3
            pts.append(pos(u*cos(angle)+v*sin(angle),v*cos(angle)-u*sin(angle)))
        tube(edge,pts,r*.047,5)

def science():
    for x in [0,-4,4]:
        cyl(seam,x,14,0,1.18,.065,48)
        cyl(stone,x,14,.055,1.1,.115,48)
        for j in range(2):
            cyl(ink,x,14,.154+j*.52,.77-j*.06,.042,40)
        cyl(stone,x,14,.19,.695,.505,48)
        box(ink,(x,14.697,.446),(.55,.025,.19),.008)
    # Gnomon basin with lines of the seasons.
    s=-4
    words(edge,'앙부일구',(s,14.717,.449),.096)
    cyl(bronze,s,14,.7,.52,.105,40)
    for a in [0,2.094,4.189]:
        tube(relief,[(s+.4*cos(a),14+.4*sin(a),.78),(s+.51*cos(a),14+.51*sin(a),.905),(s+.57*cos(a),14+.57*sin(a),1.201)],[.052,.063,.047])
    loft(bronze,[(.791,s,14,.08,.08),(.88,s,14,.32,.32),(1.,s,14,.445,.445),(1.21,s,14,.58,.58),(1.28,s,14,.61,.61),(1.28,s,14,.53,.53),(1.215,s,14,.51,.51),(1.05,s,14,.391,.391),(.934,s,14,.27,.27),(.88,s,14,.064,.064)],48)
    ring(edge,(s,14,1.278),.618,.618,.016)
    for j in range(7):
        rad=.048+j*.073
        ring(gold,(s,14,.897+rad*rad*1.31),rad,rad,.006,n=24)
    for j in range(14):
        a=j*T/14
        tube(gold,[(s+v*cos(a),14+v*sin(a),.9+v*v*1.31) for v in [0,.1,.2,.3,.4,.49]],.004,5)
    tube(bronze,[(s,14.43,1.136),(s,14.06,1.335)],[.056,.006])
    # Rain gauge.
    words(edge,'측우기',(4,14.717,.449),.096)
    box(stone,(4,14,.933),(.815,.52,.42),.032)
    words(ink,'測 雨 臺',(4,14.271,.932),.19,0,hanja)
    loft(bronze,[(1.14,4,14,.213,.213),(1.89,4,14,.227,.227),(1.89,4,14,.204,.204),(1.18,4,14,.196,.196)],32)
    for j in [1.191,1.383,1.605,1.867]:
        ring(relief,(4,14,j),.224,.224,.014)
    # Armillary sphere.
    words(edge,'혼천의',(0,14.717,.449),.096)
    cyl(bronze,0,14,.713,.62,.10,36)
    for i in range(4):
        a=i*pi/2+pi/4
        tube(gold,[(r*cos(a),14+r*sin(a),z) for r,z in [(.54,.81),(.64,.90),(.68,1.27),(.81,1.73)]],[.08,.064,.059,.079])
    c=(0,14,1.75)
    ring(edge,c,.84,.84,.056,'xy',56)
    ring(gold,c,.847,.847,.044,'yz',56)
    for j in [.32,.82,1.41,1.92]:
        ring(gold,c,.68,.68,.028,((cos(j),sin(j),0),(.18*sin(j),-.18*cos(j),.982)),44)
    for j in [.27,-.54]:
        ring(edge,c,.73,.73,.041,((1,0,0),(0,cos(j),sin(j))),48)
    tube(relief,[(0,13.81,.9),(0,14.19,2.60)],.033)
    ball(gold,c,.197,24,16)
    for i in range(12):
        a=i*pi/6
        ring(shade,c,.198,.198,.004,((cos(a),sin(a),0),(0,0,1)),20)

def sejong():
    stonecourse(0,.23,13.2,13.8,13.05,13.65,11,13)
    # Raised wings on the front, recessed sloping central slab and caption.
    for j in range(4):
        z=.23+j*.794
        w=13.05-.667*j; d=12.3-.53*j
        stonecourse(z,z+.794,w,d,w-.667,d-.53,10,11)
        for side in (-1,1):
            outer0=w/2; outer1=(w-.667)/2
            inner0=0 if j==0 else 2.01+.54*(j-1)
            inner1=0 if j==0 else 2.01+.54*j
            count=5 if j==0 else 3
            for e in range(count):
                t=(e+.5)/count
                bot=inner0+(outer0-inner0)*t
                top=inner1+(outer1-inner1)*t
                box(stone,(side*(bot+top)*.5,d*.5+.196,z+.397),((outer0-inner0)/count-.013,.91,.78),.011,
                    top=((outer1-inner1)/count-.013,.91),offset=((top-bot)*side,-.265))
    box(stone,(0,0,3.75),(7.58,6.72,.72),.043)
    box(stone,(0,0,4.145),(7.72,6.88,.11),.018)
    for n in range(4):
        x=(n-1.5)*1.157
        box(stone,(x,5.367,2.206),(1.148,1.07,2.34),.014)
        words(ink,'세종대왕'[n],(x,5.915,2.335),1.022)
    for side in [-1,1]:
        box(stone,(side*5.762,0,1.916),(.443,9.465,.599),.018)
        words(ink,'ㄱ ㅋ ㆁ ㄷ ㅌ ㄴ ㅂ ㅍ ㅁ ㅈ ㅊ ㅅ ㆆ ㅎ ㅇ ㄹ ㅿ ㆍ ㅡ ㅣ ㅗ ㅏ ㅜ ㅓ ㅛ ㅑ ㅠ ㅕ',(side*5.997,0,1.956),.282,side*pi/2,hanja)
    # Reverse facade and museum entry assembly.
    box(ink,(0,-5.894,1.19),(4.024,.38,2.36))
    box(stone,(0,-5.95,2.81),(4.26,.57,.838))
    words(ink,'세종이야기',(0,-6.247,2.8),.41,pi)
    for x in [-1.95,-.75,.75,1.95]:
        box(seam,(x,-6.074,1.16),(.067,.065,2.325))
    # Throne with carved panels, arms and footstool.
    box(shade,(0,-.65,5.29),(4.24,2.965,2.18),.038)
    box(gold,(0,-1.783,7.01),(4.03,.677,1.374),.12)
    box(gold,(0,-1.991,7.965),(3.616,.335,.935),.071)
    for x in [-2.03,2.03]:
        for y in [-1.815,.733]:
            box(edge,(x,y,6.142),(.181,.181,3.86),.039)
            ball(gold,(x,y,8.094),(.116,.168,.131))
        # Cast corner brackets and side posts of the throne.
        for y in [-1.769,.597]:
            ball(edge,(x,y,7.909),(.128,.155,.115))
            ring(shade,(x,y,7.916),.128,.147,.024,'xz',16)
        for z in [4.274,4.933,6.31,7.606]:
            box(edge,(x,-.671,z),(.246,2.961,.102),.021)
        for z in [4.608,5.631,6.949]:
            box(gold,(x,-.61,z),(.213,2.511,.526 if z<5 else 1.166),.019)
            for y in [-1.28,0]:
                scrollwork((2.136 if x>0 else -2.136),y,z,.235 if z<5 else .526,orientation=pi/2)
        tube(edge,[(x,-2.1,8.11),(x,-1.769,7.801),(x,.406,7.759),(x,.79,8.093)],.077)
    for z in [4.92,6.47,7.68,8.29]:
        box(edge,(0,-2.143,z),(4.045,.155,.072))
    for x in [-1.52,-.519,.519,1.52]:
        for z in [5.673,7.075]:
            box(gold,(x,-2.128,z),(.93,.083,1.045),.018)
            scrollwork(x,-2.171,z,.393)
    box(shade,(0,1.466,4.555),(3.47,1.48,.71),.025)
    for i in range(4):
        x=-1.259+i*.84
        box(gold,(x,2.221,4.58),(.781,.064,.627),.063)
        box(shade,(x,2.251,4.58),(.687,.039,.55),.021)
        box(gold,(x,2.278,4.58),(.634,.031,.516),.011)
        scrollwork(x,2.299,4.58,.256)
    box(edge,(0,1.465,4.956),(3.543,1.589,.109),.025)
    # Soles and boots emerging under scalloped drapery.
    for side in [-1,1]:
        ball(shade,(side*1.085,1.75,5.071),(.335,.518,.068))
        ball(gold,(side*1.085,1.751,5.085),(.279,.531,.227))
    # A single waved cloth from the ankle hem over both knees to the waist.
    fabric=[]
    for k in range(35):
        t=k/34
        w=1.696-.305*t*t
        y0=.815-.585*t**4; d=1.227-.438*t**6
        ringVerts=[]
        for i in range(104):
            a=T*i/104; sn,cs=sin(a),cos(a)
            x=signed(cs,.687); front=max(sn,0)
            radial=(1+(.052*sin(9*a+t*2)+.03*sin(15*a+2*t)+.017*sin(21*a-3*t))*(1-t*.48)*(1-front**1.35))
            high=exp(-((abs(x)-.66)/.209)**2)
            y=y0+d*signed(sn,.655)*radial+front*(.119*high+.043*sin(16*x+t*1.1))
            z=4.967+t*2.427+.126*high*(1-t)
            z+=front*(high*.437-.286)*t*t
            if t>.83:
                y-=front*(t-.83)**2*21
                z-=max(0,t-.932)*.89
            # Fabric tension creates a catenary in each fold between the knees.
            arc=sqrt(.002+x*x)
            sag=t-.67*arc**1.24-.013*sin(x*5.0)
            fold=.141*sin(sag*12.91)-.042*sin(sag*25.82)
            y+=fold*front**2*(1-t*.54)
            y-=.16*exp(-((arc-.19-.33*t)/.102)**2)*front*(1-t**3)
            y+=.084*sin(20*x-1.65*t)*front**.44*exp(-((arc-.792)/.17)**2)
            ringVerts.append((w*x*radial,y,z))
        fabric.append(ringVerts)
    bridge(fabric,gold)
    tube(edge,fabric[0]+[fabric[0][0]],.033,6)
    # King's gown.
    loft(gold,[(6.35,0,-.25,1.49,1.015),(6.84,0,-.235,1.423,.968),(7.19,0,-.246,1.115,.888),(7.326,0,-.238,1.057,.814),(7.653,0,-.204,1.12,.795),(8.38,0,-.18,1.215,.748),(8.613,0,-.143,1.163,.697),(8.775,0,-.111,.93,.572),(8.895,0,-.064,.493,.467),(8.97,0,-.015,.348,.371)],48,
        lambda j,a:1+(.026*cos(12*a-.24*j)+.016*sin(7*a+.41*j))*abs(cos(a)))
    loft(shade,[(7.181,0,-.222,1.154,.918),(7.416,0,-.218,1.108,.865)],32)
    for z,w,d in [(7.187,1.157,.915),(7.402,1.119,.874)]:
        ring(edge,(0,-.218,z),w,d,.034)
    for j in range(15):
        a=(j+1)*pi/16
        box(gold,(1.121*cos(a),-.22+.901*sin(a),7.291),(.148,.041,.131),.021,(0,0,a-pi/2))
    # Raised circular embroidery.
    ball(gold,(0,.533,8.067),(.624,.115,.624),26,12)
    for r in [.507,.578]:
        ring(edge,(0,.584,8.067),r,r,.023,'xz',44)
    scrollwork(0,.645,8.067,.474)
    for i in range(6):
        a=i*T/6+.16
        scrollwork(.343*cos(a),.617,8.067+.343*sin(a),.107)
    for i in range(2):
        tube(edge,[(.551*cos(a),.6,8.067+.551*sin(a)+.015*sin(33*a+i*pi)) for a in [j*T/86 for j in range(87)]],.008,4)
    for i in range(15):
        a=i*T/15
        ball(edge,(.54*cos(a),.601,8.067+.54*sin(a)),(.025,.021,.037),6,4)
    for s in [-1,1]:
        tube(edge,[(s*.379,.085,9.08),(s*.319,.279,8.933),(s*.122,.43,8.769),(0,.52,8.613)],[.063,.047,.039,.028])
    loft(gold,[(8.838,0,0,.463,.438),(9.098,0,0,.368,.355)],24)
    face(gold,shade,edge,-.039,9.221,1.035,True)
    # Open palm with individually articulated digits.
    sleeve=[(-.846,-.11,8.299),(-1.056,-.019,8.249),(-1.231,.295,8.077),(-1.368,.66,7.964),(-1.393,.827,7.966),(-1.398,.907,7.99),(-1.413,1.094,8.057),(-1.419,1.294,8.189),(-1.45,1.531,8.435),(-1.471,1.602,8.573),(-1.491,1.665,8.567),(-1.491,1.749,8.62)]
    tube(gold,sleeve,[.44,.52,.518,.515,.605,.567,.594,.483,.424,.357,.42,.354],26,ridge=.049)
    tube(shade,[(-1.491,1.743,8.626),(-1.491,1.787,8.648)],.316,25)
    tube(gold,[(-1.469,1.611,8.643),(-1.478,1.844,8.758),(-1.482,2.051,8.92),(-1.48,2.183,9.078)],[(.178,.165),(.145,.149),(.201,.105),(.172,.078)],16)
    for i in range(4):
        x=-1.614+i*.081; stretch=[.164,.217,.237,.202][i]
        bend=.074*(1-i/4.5)
        tube(gold,[(x,2.131,9.027),(x,2.212,9.093),(x+.014,2.286,9.112+stretch*.57),(x+bend*.63,2.35,9.14+stretch*.86),(x+bend,2.394,9.136+stretch)],[.047,.047,.04,.033,.018],8)
    tube(gold,[(-1.367,1.927,8.878),(-1.298,2.017,9.018),(-1.274,2.064,9.12),(-1.272,2.072,9.219)],[.088,.078,.06,.042],10)
    # A folded band of brocade surrounds the sleeve opening.
    for k in [0,1,2]:
        ring(edge,(-1.504,1.725-k*.04,8.61-k*.026),.318+k*.019,.327+k*.016,.012,((1,0,0),(0,-.532,.847)),26)
    # Left hand supporting an open book.
    tube(gold,[(.801,-.16,8.487),(1.004,-.03,8.266),(1.207,.112,7.953),(1.264,.395,7.791),(1.345,.601,7.76),(1.398,.823,7.806),(1.419,.882,7.827)], [.421,.46,.478,.439,.475,.383,.371],22,ridge=.05)
    ball(gold,(1.461,1.187,7.847),(.275,.417,.154))
    for i in range(4):
        x=1.279+i*.115
        tube(gold,[(x,1.339,7.81),(x+.02,1.581,7.86),(x+.05,1.714,7.97)],[.068,.055,.037])
    for half,angle in [(-1,-.59),(1,.22)]:
        cx=1.422+half*.552*cos(angle)
        mid=7.864-half*.552*sin(angle)
        for j in range(5):
            box(shade if j==0 else gold if j<4 else edge,(cx,1.298,mid+j*.026),(1.147,1.067-.035*j,.032),.008,(-.214,angle,0))
    science()

def vessel(x,y,z,s,m,trim):
    # A small bronze ship relief, made from longitudinal contour ellipses.
    loft(m,[(z+s*dz,x,y,s*w,s*d) for dz,w,d in [(0,.45,1.325),(.25,.661,1.679),(.313,.714,1.77),(.517,.733,1.847),(.63,.59,1.739),(.802,.305,1.678),(.845,.072,1.505)]],30,power=.578)
    for dz,w,d in [(.276,.699,1.745),(.524,.738,1.832)]:
        tube(trim,[(x+s*w*signed(cos(i*pi/20),.578),y+s*d*signed(sin(i*pi/20),.578),z+s*dz) for i in range(41)],.021*s,5)
    for i in range(-5,6):
        u=abs(i)/5
        tube(trim,[(x+s*(1-u**3*.14)*a,y+s*i*.278,z+s*(.851-.32*a*a)) for a in [-.6,-.4,-.15,.0,.15,.4,.6]],.013*s,5)
    tube(m,[(x,y+s*1.50,z+s*.625),(x,y+s*1.71,z+s*.871),(x,y+s*1.74,z+s*1.065),(x,y+s*1.966,z+s*1.133)],[.166*s,.116*s,.122*s,.077*s],10)
    for sign in [-1,1]:
        ball(trim,(x+sign*.081*s,y+1.806*s,z+s*1.145),.027*s,6,5)
def yi():
    # Teardrop-shaped plinth, front railings, bronze drums and ship.
    for j in range(3):
        w=4.395-j*.16
        loft(stone,[(j*.103,0,1.641,w,w+.317),(j*.103+.105,0,1.641,w-.058,w+.259)],48,power=.716)
    for j in range(15):
        a=-.299+j*(pi+.598)/14
        x,y=4.033*cos(a),1.641+4.31*sin(a)
        cyl(seam,x,y,.306,.044,.383,12)
        cyl(ink,x,y,.306,.091,.083,12)
        ball(seam,(x,y,.708),.053,10,5)
    for z in [.515,.694]:
        tube(seam,[(4.03*cos(a),1.641+4.31*sin(a),z) for a in [-.299+(pi+.598)*j/32 for j in range(33)]],.021,6)
    for s in [-1,1]:
        x=2.77*s;y=3.295
        cyl(stone,x,y,.306,.771,.152,36)
        loft(bronze,[(h,x,y,r,r) for h,r in [(.445,.72),(.544,.801),(.811,.876),(1.132,.841),(1.226,.731),(1.254,.623)]],40)
        for z,r in [(.532,.803),(1.172,.807)]:
            ring(patina,(x,y,z),r,r,.016)
        tube(relief,[(x+.828*cos(a),y+.828*sin(a),1.134+.052*sin(12*a)) for a in [T*k/96 for k in range(97)]],.014,4)
        for j in range(12):
            a=j*T/12
            ball(relief,(x+.83*cos(a),y+.83*sin(a),1.094),.027,6,4)
        ball(relief,(x,y+.846,.846),(.21,.068,.189),16,10)
        ball(bronze,(x,y+.911,.813),(.132,.058,.092))
        ring(bronze,(x,y+.955,.714),.128,.127,.023,'xz',20)
    # Central tapered stone pier. The sculpted bronze top sits at 10.5 m.
    for j in range(15):
        z=.308+j*.665
        d0=3.034+max(0,1-j/5)**2*2.921
        d1=3.034+max(0,1-(j+1)/5)**2*2.921
        w0=3.755-.172*j/15;w1=3.755-.172*(j+1)/15
        stonecourse(z,z+.665,w0,d0,w1,d1,3,3)
    box(stone,(0,0,10.302),(3.322,2.958,.095),.027)
    box(bronze,(0,0,10.417),(2.693,2.306,.166),.036)
    for k in range(3):
        loft(stone,[(.315+k*.661,0,2.738,1.693,1.706),(.318+k*.661,0,2.738,1.748,1.76),(.963+k*.661,0,2.738,1.736,1.765),(.975+k*.661,0,2.738,1.691,1.72)],40)
    cyl(seam,0,2.723,2.292,1.736,.018,44)
    cyl(stone,0,2.723,2.304,1.673,.097,44)
    box(bronze,(0,2.83,2.474),(1.22,2.604,.18),.036)
    vessel(0,3.171,2.555,.845,bronze,relief)
    for k,char in enumerate('忠武公李舜臣將軍像'):
        words(bronze,char,(0,1.544,9.004-.503*k),.485,0,hanja)
    box(shade,(0,-1.757,3.054),(1.106,.094,.785))
    # Chased stone curls running up both sides of the pier.
    for side in [-1,1]:
        for k in range(4):
            z=4.42+k*1.251
            y=.6*cos(k*.62)
            x=side*(1.884-.0089*(z-.3))
            for j in range(3):
                tube(stone,[(x,y+.731*sin(i*.324)-.081*j,z-.23+.032*i+.118*j) for i in range(16)],.026,5)
    # Shoes and hems under a long pleated robe.
    for s in [-1,1]:
        x=.988*s
        ball(patina,(x,.208,10.574),(.371,.571,.074),16,8)
        ball(bronze,(x,.187,10.704),(.329,.527,.203),18,9)
        tube(bronze,[(x*sx,y,z) for sx,y,z in [(1.,.564,10.698),(1.08,.707,10.697),(1.14,.782,10.763)]],[.149,.111,.022],10)
        tube(bronze,[(x,0,10.687),(x*.92,.006,11.154),(x*.765,.034,11.782)],[.276,.351,.401],14)
    cloth=[]
    for j in range(19):
        t=j/18
        row=[]
        for i in range(72):
            a=i*T/72
            ridge=1+(.052+.067*(1-t))*sin(a*12+t*3)+.023*sin(a*20+3*t)
            z=10.893+t*2.931+(.047*sin(a*12+2)+.032*sin(a*6))*(1-t)
            row.append((cos(a)*(1.251-.552*t)*ridge,sin(a)*(.688-.179*t)*ridge,z))
        cloth.append(row)
    bridge(cloth,bronze)
    tube(relief,cloth[0]+[cloth[0][0]],.036,6)
    # Scalloped relief on the lower coat.
    for side in [-1,1]:
        def panel(i,t,lift=0):
            a=1.635*i-.08
            z=11.879+(.29*(i-.44)**2+.267*i**5)*(1-t)+t*1.783
            return V((side*((1.068-.319*t)*sin(a)+.103),(.732-.113*t)*cos(a)+.054+lift,z))
        grid=[[panel(i/24,j/14) for i in range(25)] for j in range(15)]
        faces=[]
        for j in range(14):
            for i in range(24):
                k=j*25+i
                quad=(k,k+25,k+26,k+1)
                faces.append(quad if side>0 else quad[::-1])
        add([p for row in grid for p in row],faces,bronze)
        tube(relief,[grid[i][0] for i in range(14,0,-1)]+grid[0]+[grid[i][-1] for i in range(1,15)],.029,6)
        for j in range(8):
            for i in range(9):
                px=(.762+i+(j%2)*.45)/10
                h=.082+j*.104
                tube(relief,[panel(px+.047*cos(a),h+.039*sin(a),.021) for a in [pi+k*pi/5 for k in range(6)]],.012,4)
    # Upper body, embossed lapels and sash.
    loft(bronze,[(13.309,0,0,.788,.609),(13.621,0,0,.77,.558),(13.941,0,0,.707,.525),(14.284,0,0,.787,.59),(14.729,0,.011,.875,.636),(15.077,0,0,.867,.571),(15.258,0,0,.642,.431),(15.433,0,.01,.379,.343),(15.676,0,.011,.332,.291)],36,lambda i,a:1+.018*sin(9*a-.32*i))
    loft(patina,[(13.568,0,0,.791,.603),(13.764,0,0,.771,.579),(13.942,0,0,.756,.551)],36)
    for z,w,d in [(13.596,.788,.605),(13.947,.75,.559),(14.088,.772,.571)]:
        ring(relief,(0,0,z),w,d,.026)
    for i in range(14):
        a=(i+.5)*pi/14
        box(bronze,(.781*cos(a),.574*sin(a),13.764),(.131,.039,.234),.012,(0,0,a-pi/2))
        ball(relief,(.797*cos(a),.601*sin(a),13.764),.024,6,4)
    for x in [-1,1]:
        tube(relief,[(x*.41,.02,15.366),(x*.335,.34,15.261),(x*.16,.551,15.09),(0,.621,14.845)],.048)
        for i in range(4):
            for k in range(6):
                a=(k+.39)*1.427/6
                ball(relief,(x*.847*sin(a),.64*cos(a)+.014,14.295+i*.141),.018,6,4)
    face(bronze,patina,relief,.027,15.855,.842,False)
    tube(bronze,[(.603,-.036,15.04),(.938,-.053,14.872),(1.136,-.005,14.674),(1.26,.032,14.427),(1.196,.172,14.2),(1.012,.402,14.011),(.85,.526,13.914)],[.309,.376,.3,.244,.299,.216,.16],20,ridge=.026)
    tube(bronze,[(-.601,-.091,14.985),(-.779,-.018,14.866),(-.875,.074,14.469),(-.921,.178,14.196),(-1.012,.312,14.023),(-1.104,.508,13.935),(-1.141,.604,13.964)],[.299,.359,.285,.288,.318,.26,.18],20,ridge=.033)
    for s in [-1,1]:
        # Convex draped shoulders.
        loft(bronze,[(14.678,s*.99,-.023,.527,.578),(14.846,s*.951,-.039,.537,.59),(15.081,s*.863,-.032,.491,.518),(15.193,s*.794,-.018,.333,.401),(15.261,s*.658,-.023,.154,.231)],26)
        ring(relief,(s*.99,-.023,14.696),.513,.581,.028)
        for j in range(3):
            for k in range(11):
                a=.062+k*.279
                ball(relief,(s*(.994-.055*j+(.53-.026*j)*cos(a)),(.59-.036*j)*sin(a)-.013,14.739+.127*j),.022,6,4)
    ball(bronze,(.804,.553,13.836),(.206,.125,.142))
    ball(bronze,(-1.173,.713,13.986),(.161,.158,.193))
    for j in range(4):
        z=13.735+j*.049
        tube(bronze,[(.907,.618,z+.029),(.776,.688,z),(.676,.654,z-.031),(.561,.58,z-.039)],[.043,.043,.038,.022])
        z=13.879+j*.062
        tube(bronze,[(-1.281,.755,z),(-1.223,.836,z),(-1.113,.85,z+.004),(-1.062,.777,z+.03)],[.048,.053,.048,.033])
    tube(bronze,[(-1.171,.58,14.117),(-1.046,.67,14.121),(-1.064,.779,14.089),(-1.133,.812,14.077)],[.079,.062,.047,.032])
    tube(bronze,[(.906,.521,13.991),(.787,.561,14.004),(.671,.591,13.981)],[.086,.063,.041])

def occlusion(objects):
    # Bake cavity shading into vertex colours. This leaves world-space sunlight
    # and specular highlights free to move with the time of day.
    from mathutils.bvhtree import BVHTree
    points=[]
    faces=[]
    for obj in objects:
        me=obj.data
        index=len(points)
        points.extend(v.co.copy() for v in me.vertices)
        faces.extend(tuple(vid+index for vid in tri.vertices) for tri in me.loop_triangles)
    tree=BVHTree.FromPolygons(points,faces,all_triangles=True)
    samples=28
    seq=[]
    for j in range(samples):
        a=j*2.399963
        f=sqrt((j+.5)/samples)
        seq.append(V((cos(a)*f,sin(a)*f,sqrt(1-f*f))))
    for o in objects:
        me=o.data
        mat=me.materials[0]
        if mat in (stone,seam,ink): continue
        col=me.color_attributes.new(name='Cavity',type='BYTE_COLOR',domain='POINT')
        strengths=[]
        adj=[set() for vert in me.vertices]
        for e in me.edges:
            x,y=e.vertices
            adj[x].add(y)
            adj[y].add(x)
        for i,v in enumerate(me.vertices):
            p=v.co
            n=v.normal
            q=n.to_track_quat('Z','Y')
            offset=p+n*.006
            strength=0
            for v0 in seq:
                hit,_,_,dist=tree.ray_cast(offset,q@v0,.91)
                if hit is not None:
                    strength+=1-dist/.91
            strengths.append(1-.795*strength/samples)
        for k in range(2):
            strengths=[a*.59+.41*sum(strengths[i] for i in nbr)/len(nbr) if nbr else a for nbr,a in zip(adj,strengths)]
        for i,(v,amount) in enumerate(zip(me.vertices,strengths)):
            x,y,z=v.co
            # Slight patination varies independently of the relief pattern.
            phase=sin(16*x+sin(z*3)+y)*cos(22*z+sin(x*9)+y*3)
            value=min(1, max(.21,amount*(.945+.044*phase+.03*rand.random())))
            col.data[i].color=(value,value*(1+.036*phase),value*(1+.05*phase),1.)
        me.color_attributes.active_color=col
        me.update()

def export(name):
    objects=[]
    for mat,(verts,faces,smooth) in data.items():
        geom=b.data.meshes.new(name+' '+mat.name)
        geom.from_pydata(verts,[],faces)
        geom.materials.append(mat)
        geom.update()
        for poly,sm in zip(geom.polygons,smooth):poly.use_smooth=sm
        if mat==stone:
            coords=geom.uv_layers.new()
            for poly in geom.polygons:
                n=poly.normal
                i,j=(0,1) if abs(n.z)>.725 else (1,2) if abs(n.x)>abs(n.y) else (0,2)
                u,v=rand.uniform(.08,.68),rand.uniform(.06,.59)
                for li in poly.loop_indices:
                    p=geom.vertices[geom.loops[li].vertex_index].co
                    coords.data[li].uv=(u+p[i]*.184,v+p[j]*.184)
        geom.validate()
        obj=b.data.objects.new(geom.name,geom)
        scene.collection.objects.link(obj)
        obj.select_set(True)
        objects.append(obj)
    b.context.view_layer.update()
    occlusion(objects)
    print('bounds',name,[tuple(round(f(n[i] for o in objects for n in o.bound_box),3) for i in range(3)) for f in (min,max)])
    print('triangles',name,sum(len(o.data.loop_triangles) for o in objects))
    b.ops.export_scene.gltf(filepath=str(root/f'public/seoul/{name}.glb'),export_format='GLB',export_vertex_color='ACTIVE',export_yup=True,use_selection=True,export_image_format='AUTO',export_animations=False,export_cameras=False,export_lights=False)
    for o in objects:o.select_set(False)
    data.clear()
    if 'preview' in sys.argv:
        # Display the same colour multiplier that the glTF viewer applies.
        for obj in objects:
            mat=obj.data.materials[0]
            col=obj.data.color_attributes.active_color
            if not col: continue
            graph=mat.node_tree
            p=graph.nodes.get('Principled BSDF')
            color=graph.nodes.new('ShaderNodeVertexColor')
            color.layer_name=col.name
            mix=graph.nodes.new('ShaderNodeMixRGB')
            mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1.
            mix.inputs[1].default_value=mat.diffuse_color
            graph.links.new(color.outputs['Color'],mix.inputs[2])
            graph.links.new(mix.outputs['Color'],p.inputs['Base Color'])
        preview(name)
        for obj in objects:
            graph=obj.data.materials[0].node_tree
            for nd in list(graph.nodes):
                if nd.type in ('VERTEX_COLOR','MIX_RGB'):graph.nodes.remove(nd)
    for o in objects:b.data.objects.remove(o,do_unlink=True)
def preview(name):
    out=root/'.work/statues'
    out.mkdir(parents=True,exist_ok=True)
    scene.render.engine='CYCLES'
    scene.cycles.samples=5
    scene.cycles.max_bounces=3
    scene.cycles.use_denoising=True
    scene.render.resolution_x=840
    scene.render.resolution_y=940
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='JPEG'
    scene.render.image_settings.quality=95
    scene.view_settings.look='AgX - Medium High Contrast'
    world=b.data.worlds.new('sky')
    scene.world=world
    world.use_nodes=True
    world.node_tree.nodes['Background'].inputs[0].default_value=(.44,.60,.85,1.)
    world.node_tree.nodes['Background'].inputs[1].default_value=1.2
    temp=[]
    b.ops.object.light_add(type='SUN',location=(0,0,12))
    sun=b.context.object
    temp.append(sun)
    sun.data.energy=4.9
    sun.data.color=(1,.844,.649)
    sun.data.angle=.13
    sun.rotation_euler=V((1,.859,-.945)).to_track_quat('-Z','Y').to_euler()
    b.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.001))
    temp.append(b.context.object)
    b.ops.object.camera_add()
    cam=b.context.object;temp.append(cam)
    scene.camera=cam
    if name=='yi':
        views=[((7,-29,3),(0,0,8.52),53),((-7,-13,13),(0,0,13.86),63),((-12,20,3),(0,0,8.2),41)]
    else:views=[((10,-27,3),(0,0,5.07),59),((3,-12,8),(0,0,7.29),62),((-5,-21,3.5),(0,-14,1.6),26),((5,20,2.3),(0,0,4.67),36)]
    for i,(loc,tgt,lens) in enumerate(views):
        cam.location=loc
        cam.rotation_euler=(V(tgt)-V(loc)).to_track_quat('-Z','Y').to_euler()
        cam.data.lens=lens
        scene.render.filepath=str(out/(name+str(i)+'.jpg'))
        b.ops.render.render(write_still=True)
    for o in temp:b.data.objects.remove(o,do_unlink=True)
sejong()
export('sejong')
yi()
export('yi')
