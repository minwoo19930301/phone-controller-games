"""Build the original Seoul fastback. Run: blender -b -P scripts/seoul/coupe.py
Coordinates are metres. Blender +Y points forward, exported glTF faces -Z.
To check the model after export, set COUPE_PREVIEW to a directory outside the repo.
"""
import os
from math import sin, cos, pi, sqrt, exp, radians
from pathlib import Path
import bpy
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
TAU=2*pi
V=Vector

def mat(name, rgb, metal=0, rough=.4, coat=0, emit=None, alpha=1):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    m.diffuse_color=(*rgb,alpha)
    p=m.node_tree.nodes['Principled BSDF'].inputs
    p['Base Color'].default_value=(*rgb,1)
    p['Roughness'].default_value=rough
    p['Metallic'].default_value=metal
    if coat:
        p['Coat Weight'].default_value=coat
        p['Coat Roughness'].default_value=.105
    if emit:
        p['Emission Color'].default_value=(*emit,1)
        p['Emission Strength'].default_value=1
    if alpha<1:
        p['Alpha'].default_value=alpha
        m.surface_render_method='BLENDED'
    return m

paint=mat('Paint',(.009,.108,.61),.56,.215,.88)
glass=mat('Glass',(.021,.055,.081),.48,.105,.95,alpha=.68)
rubber=mat('Tire',(.014,.015,.017),.02,.72)
trim=mat('Graphite',(.009,.012,.017),.25,.34,.18)
black=mat('Grille',(.0028,.004,.006),.08,.56)
alloy=mat('Alloy',(.145,.161,.198),.87,.28)
bright=mat('Machined',(.64,.67,.72),.88,.20,.18)
polished=mat('Mirror',(.59,.7,.77),1,.051,.33)
red=mat('RedLens',(.36,.002,.006),.29,.17,.9)
stop=mat('TailLED',(.78,.001,.004),.18,.18,.60,(1,.002,.003))
led=mat('HeadLED',(.81,.94,1),.21,.14,.39,(.7,.87,1))
caliper=mat('Caliper',(.98,.292,.015),.32,.24,.47)
hide=mat('Hide',(.029,.024,.023),.08,.64)
leather=mat('Saddle',(.34,.105,.041),.03,.55)
screen=mat('Instruments',(.035,.15,.21),.1,.16,.7,(.039,.24,.42))
plate=mat('Plate',(.74,.74,.69),.16,.29,.23)

def line(a,b,n):
    return [a+(b-a)*i/n for i in range(n+1)]

def mix(a,b,t):return a+(b-a)*t
def clamp(t):return min(1,max(0,t))
def ramp(t):
    u=clamp(t)
    return u*u*(3-2*u)
def sq(t):return t*t
def bell(v):return exp(-v*v)
def fit(points):
    """Monotone cubic interpolation to avoid creases at section boundaries."""
    xs,ys=zip(*points)
    slope=[(b-a)/(x1-x0) for x0,x1,a,b in zip(xs,xs[1:],ys,ys[1:])]
    d=[slope[0]]+[2*a*b/(a+b) if a*b>0 else 0 for a,b in zip(slope,slope[1:])]+[slope[-1]]
    def get(x):
        if x<=xs[0]:return ys[0]
        for i,x1 in enumerate(xs[1:]):
            if x<=x1:
                dx=x1-xs[i]
                u=(x-xs[i])/dx
                return (ys[i]*(1+2*u)+d[i]*dx*u)*sq(1-u)+(ys[i+1]*(3-2*u)-d[i+1]*dx*(1-u))*sq(u)
        return ys[-1]
    return get

class Surface:
    def __init__(self,name,origin=(0,0,0)):
        self.name=name
        self.origin=V(origin)
        self.vertices=[]
        self.faces=[]
        self.slots=[]
        self.materials=[]
        self.smooth=[]
    def face(self,indices,m,smooth=True,normal=None):
        if normal is not None:
            a,b,c=(self.vertices[i] for i in indices[:3])
            if (b-a).cross(c-a).dot(normal)<0:indices=indices[::-1]
        if m not in self.materials:self.materials.append(m)
        self.slots.append(self.materials.index(m))
        self.faces.append(indices)
        self.smooth.append(smooth)
    def add(self,verts):
        start=len(self.vertices)
        self.vertices.extend(V(v)-self.origin for v in verts)
        return list(range(start,len(self.vertices)))
    def create(self):
        g=bpy.data.meshes.new(self.name)
        g.from_pydata(self.vertices,[],self.faces)
        for m in self.materials:g.materials.append(m)
        for f,k,s in zip(g.polygons,self.slots,self.smooth):
            f.material_index=k
            f.use_smooth=s
        g.validate()
        g.update()
        obj=bpy.data.objects.new(self.name,g)
        obj.location=self.origin
        bpy.context.collection.objects.link(obj)
        return obj

body=Surface('Fastback')
part=body

def patch(m,rows,normal=None,smooth=True):
    prev=None
    for row in rows:
        vs=part.add(row)
        if prev:
            for a,b,c,d in zip(prev,prev[1:],vs[1:],vs):
                part.face([a,b,c,d],m,smooth,normal)
        prev=vs

def panel(m,vs,normal=None):
    part.face(part.add(vs),m,False,normal)

def basis(dir):
    v=V(dir).normalized()
    a=v.cross(V((0,0,1)) if abs(v.z)<.92 else V((0,1,0))).normalized()
    return a,v.cross(a)

def tube(m,pts,r,n=6,closed=False):
    p=[V(v) for v in pts]
    rings=[]
    for i,o in enumerate(p):
        a=p[(i-1)%len(p)] if i>0 or closed else p[0]
        b=p[(i+1)%len(p)] if i+1<len(p) or closed else p[-1]
        f=(b-a).normalized()
        if i==0:
            x,y=basis(f)
        else:
            y=f.cross(x).normalized()
            x=y.cross(f).normalized()
        rings.append(part.add(o+r*(x*cos(j*TAU/n)+y*sin(j*TAU/n)) for j in range(n)))
    for a,b in zip(rings,rings[1:]+([rings[0]] if closed else [])):
        for j in range(n):
            k=(j+1)%n
            part.face([a[j],a[k],b[k],b[j]],m)
    if not closed:
        part.face(rings[0][::-1],m,False)
        part.face(rings[-1],m,False)

def block(m,center,dims,r=.004,rx=0,ry=0,rz=0):
    """Chamfered rectangular solid. Use continuous bands instead for body panels."""
    rot=Matrix.Rotation(rx,3,'X')@Matrix.Rotation(ry,3,'Y')@Matrix.Rotation(rz,3,'Z')
    x,y,z=[i*.5 for i in dims]
    r=min(r,x*.8,y*.8,z*.8)
    rows=[]
    for z0,offset in [(-z,r),(-z+r,0),(z-r,0),(z,r)]:
        w=x-offset
        h=y-offset
        k=min(r,w*.5,h*.5)
        xy=[(-w+k,-h),(w-k,-h),(w,-h+k),(w,h-k),(w-k,h),(-w+k,h),(-w,h-k),(-w,-h+k)]
        rows.append(part.add(V(center)+rot@V((a,b,z0)) for a,b in xy))
    for a,b in zip(rows,rows[1:]):
        for j in range(8):part.face([a[j-1],a[j],b[j],b[j-1]],m,False)
    part.face(rows[0][::-1],m,False)
    part.face(rows[-1],m,False)

def oval(m,pt,rad,n=14,h=7):
    patch(m,[[V(pt)+V((rad[0]*cos(a)*cos(b),rad[1]*sin(a)*cos(b),rad[2]*sin(b))) for a in line(0,TAU,n)] for b in line(-pi*.499,pi*.499,h)])

# Each station stores belt half-width, roof height, glass shoulder edge height,
# outer fender height and drip rail half-span.
stations=[
 (-2.30,.852,.818,.803,.772,.595),(-2.22,.916,.835,.827,.806,.62),
 (-2.05,.947,.828,.831,.822,.64),(-1.80,.963,.874,.849,.842,.651),
 (-1.48,.972,.982,.872,.857,.654),(-1.22,.967,1.095,.875,.854,.654),
 (-.94,.948,1.214,.861,.837,.645),(-.63,.932,1.311,.841,.814,.640),
 (-.35,.923,1.352,.825,.793,.634),(-.09,.920,1.358,.815,.780,.631),
 (.12,.922,1.336,.807,.775,.63),(.28,.93,1.289,.800,.771,.638),
 (.57,.94,1.124,.795,.775,.66),(.84,.947,.948,.792,.786,.69),
 (1.05,.956,.819,.797,.800,.71),(1.34,.963,.773,.81,.815,.705),
 (1.52,.959,.753,.802,.808,.692),(1.76,.944,.730,.762,.761,.67),
 (2.02,.919,.691,.702,.691,.65),(2.20,.887,.656,.643,.622,.617),
 (2.30,.792,.607,.600,.578,.589)]
W,H,B,S,R=[fit([(a[0],a[j]) for a in stations]) for j in range(1,6)]
axles=[-1.372,1.418]
def arch(y):
    return min(abs(y-p) for p in axles)
def ycoord(y,x,z):
    # Round the corners in plan and push out the lower valance.
    side=1 if y>0 else -1
    strength=ramp((abs(y)-1.78)/.52)
    return y+side*strength*(.042-.135*x*x-.048*x**8+.009*bell((z-.29)/.075)-.023*bell((z-.46)/.079))

def roof(y,u):
    x=R(y)*u
    z=H(y)-(.011+.043*ramp((H(y)-B(y))/.23))*u*u
    bonnet=ramp((y-.98)/.25)*ramp((2.29-y)/.28)
    z+=bonnet*(.035*bell((abs(u)-.82)/.135)-.007*bell((abs(u)-.54)/.098))
    return V((x,ycoord(y,x,z),z))

def sill(y):return W(y)*(.856+.014*ramp((y-.5)/.7))

def flank(y,t,side=1):
    start=roof(y,1)
    win=ramp((H(y)-B(y))/.24)
    x=side*mix(start.x,sill(y),t+(.055+.106*win)*sin(t*pi))
    z=mix(start.z,B(y),t-.033*sin(t*pi))
    return V((x,ycoord(y,x,z),z))
def panelR(y,t,s=1):
    x=s*mix(sill(y),W(y),sin(pi*t*.5))
    z=mix(B(y),S(y),t*t)+sin(t*pi)*(.012+.012*bell(arch(y)/.42))
    return V((x,ycoord(y,x,z),z))
def sideX(y,z):
    a=ramp((.6-arch(y))/.24)
    t=clamp((S(y)-z)/(S(y)-.145))
    f=.019*bell((t-.23)/.16)-.030*bell((t-.77)/.23)-.10*t*t +.017*bell((t-.91)/.074)
    return W(y)+(1-a*.92)*f*(1-bell(t/.124))-.012*a*t*t+.009*a*sin(t*pi)
def sideP(y,z,s=1,d=0):
    x=s*(sideX(y,z)+d)
    return V((x,ycoord(y,x,z),z))
def cut(y):
    dy=arch(y)
    return .352+sqrt(max(0,.392**2-dy**2)) if dy<.392 else .143
def nu(a,b,k):return line(a,b,max(1,round((b-a)/k)))

# Roof, glass, hood and fenders
ys=sorted(set(round(i,6) for i in line(-2.30,2.30,80)+[-1.695,-.653,.155,.983,-1.21,.874]))
for m,y0,y1 in [(paint,-2.30,-1.695),(glass,-1.695,-.653),(paint,-.653,.155),(glass,.155,.983),(paint,.983,2.30)]:
    patch(m,[[roof(y,u) for u in line(-1,1,26)] for y in ys if y0<=y<=y1],(0,0,1))
for y in [-1.695,-.653,.155,.983]:
    tube(trim,[roof(y,u)+V((0,0,.002)) for u in line(-1,1,30)],.009)
for s in [-1,1]:
    side=(s,0,0)
    for a,b,m in [(-2.30,-1.21,paint),(-1.21,-.508,glass),(-.508,-.437,trim),(-.437,.874,glass),(.874,2.30,paint)]:
        patch(m,[[flank(y,t,s) for t in line(0,1,6)] for y in ys if a<=y<=b],side)
    patch(paint,[[panelR(y,t,s) for t in line(0,1,6)] for y in ys],(s,0,1))
    tube(trim,[roof(y,s) for y in ys if -1.695<=y<=.983],.020)
    tube(paint,[roof(y,s)+V((s*.014,0,.004)) for y in ys if -1.695<=y<=.983],.015)
    tube(trim,[flank(y,.979,s) for y in ys if -1.21<=y<=.874],.016)
    tube(bright,[flank(y,.98,s)+V((s*.013,0,-.001)) for y in ys if -1.21<=y<=.874],.0065,5)
    for y in [-1.21,-.508,-.437,.874]:
        tube(trim,[flank(y,t,s) for t in line(0,1,8)],.012)
    # Separate threshold panels and arch sections make a crisp vertical tyre cutout.
    pieces=[nu(-2.3,axles[0]-.392,.044),
            nu(axles[0]+.392,axles[1]-.392,.065),
            nu(axles[1]+.392,2.3,.044)]
    arcs=[[p-.392*cos(a) for a in line(0,pi,32)] for p in axles]
    for i,r in enumerate(pieces+arcs):
        rows=[]
        for y in r:
            low=.143 if i<3 else .352+sqrt(max(0,.392**2-arch(y)**2))
            rows.append([sideP(y,z,s) for z in line(S(y),low,11)])
        patch(paint,rows,side)
        if i<3:
            patch(trim,[[sideP(y,.173,s,.009),sideP(y,.126,s,.014),sideP(y,.121,s,-.11)] for y in r],side)
    for p,arc in zip(axles,arcs):
        edge=[(p-.392,.14)]+[(p-.392*cos(a),.352+.392*sin(a)) for a in line(0,pi,36)]+[(p+.392,.14)]
        rows=[]
        for y,z in edge:
            f=V((0,y-p,max(0,z-.352))).normalized()
            outer=sideP(y,z,s,.006)
            rows.append([outer+f*.021,outer,outer-V((.012*s,0,0))-f*.009])
        patch(paint,rows,side)
        patch(black,[[row[-1],V((s*.632,row[-1].y,row[-1].z))] for row in rows])
        panel(black,[(s*.635,row[-1].y,row[-1].z) for row in rows],side)
    # Sculpted rocker and narrow door shut lines
    base=[(-.94,.185),(-.7,.23),(.58,.195),(1.00,.164)]
    block(trim,(s*.846,.024,.148),(.151,1.948,.066),.013)
    patch(paint,[[sideP(y,z,s,.024),sideP(y,.146,s,.047),sideP(y,.132,s,.036)] for y,z in base],side)
    tube(alloy,[sideP(y,.141,s,.046) for y,z in base],.007)
    door=[(-.55,S(-.55)),(-.605,.68),(-.65,.498),(-.71,.319),(-.65,.248),(.743,.229),(.819,.279),(.867,.62),(.864,S(.864))]
    seam=[]
    for (y0,z0),(y1,z1) in zip(door,door[1:]):
        seam.extend(sideP(mix(y0,y1,a),mix(z0,z1,a),s,.0025) for a in line(0,1,12)[:-1])
    tube(black,seam,.0035,5)
    for v in [-.55,.864]:
        tube(black,[panelR(v,t,s) for t in line(0,1,7)],.0035,5)
    # Flush handles and indicator repeaters
    yp=-.425
    xp=sideX(yp,.712)
    block(black,(s*(xp+.004),yp,.712),(.01,.194,.032),.004)
    block(alloy,(s*(xp+.011),yp,.714),(.011,.16,.019),.004)
    tube(black,[roof(y,s*.956)+V((0,0,.001)) for y in nu(1.0,2.257,.035)],.0032)
    tube(black,[roof(y,s*.968)+V((0,0,.001)) for y in nu(-2.26,-1.71,.038)],.0032)
    # Gloss-black mirror stems, paint skins and concave chrome glasses
    tube(trim,[(s*.778,.689,.831),(s*.831,.677,.864),(s*.908,.645,.925)],.026,9)
    oval(trim,(s*.946,.636,.932),(.125,.083,.060),18,10)
    oval(paint,(s*.945,.646,.948),(.126,.087,.054),18,10)
    oval(polished,(s*.947,.577,.934),(.105,.018,.044),18,8)
    tube(led,[(s*(.94+u*.123),.726-.064*u*u,.933) for u in line(.02,.95,8)],.0042,5)
block(black,(0,0,.208),(1.45,4.28,.15),.025)
# Front and rear fascia. Reuse the shell's exact perimeter, then recess panels
# between narrow raised sills. k=-1 indicates the tail.
def end(k,x,z,offset=0):
    return V((x,ycoord(k*2.3,x,z)+k*offset,z))
def belt(m,k,x0,x1,lo,hi,offset=.01,n=18):
    def height(f,x):return f(x) if callable(f) else f
    patch(m,[[end(k,x,height(lo,x),offset),end(k,x,height(hi,x),offset)] for x in line(x0,x1,n)],(0,k,0))
def lip(m,k,x0,x1,z,scale=.01,off=.012,n=24):
    tube(m,[end(k,x,z(x) if callable(z) else z,off) for x in line(x0,x1,n)],scale)
def band(m,k,profiles,d):
    rows=[]
    for xl,xr,z in profiles:
        rows.append([end(k,x,z,d) for x in line(xl,xr,20)])
    patch(m,rows,(0,k,0))
def rim(m,k,xz,r=.005,off=.018):
    p=[]
    for (x0,z0),(x1,z1) in zip(xz,xz[1:]+xz[:1]):
        n=max(1,int(abs(x1-x0)*15+abs(z1-z0)*20))
        p.extend(end(k,mix(x0,x1,t),mix(z0,z1,t),off) for t in line(0,1,n)[:-1])
    tube(m,p,r,6,True)
for k in [-1,1]:
    y=k*2.3
    top=S(y)
    edge=[panelR(y,u,-1) for u in line(1,0,7)[:-1]]+[flank(y,u,-1) for u in line(1,0,7)[:-1]]
    edge.extend(roof(y,u) for u in line(-1,1,26))
    edge.extend(flank(y,u,1) for u in line(0,1,7)[1:])
    edge.extend(panelR(y,u,1) for u in line(0,1,7)[1:])
    patch(paint,[[end(k,p.x,top),p] for p in edge],(0,k,0))
    patch(paint,[[end(k,p.x*sideX(y,z)/W(y),z) for p in edge] for z in line(.143,top,17)],(0,k,0))
    patch(trim,[[end(k,x,.153,.008),end(k,x,.121,.014),end(k,x,.124,-.20)] for x in line(-.782,.782,40)])
    # Return the black lower lip into the side sill
    for s in [-1,1]:
        patch(trim,[[sideP(p,.18,s,.012),sideP(p,.128,s,.024),sideP(p,.124,s,-.11)] for p in line(k*2.3,k*2.064,7)],(s,0,0))

def ringstrip(m,center,rx,rz,y0,y1,r,f=20):
    rows=[]
    for a in line(0,TAU,f):
        rows.append([(center[0]+(rx+d)*cos(a),center[1]+b,center[2]+(rz+d)*sin(a)) for b,d in [(y0,0),(y1,0),(y1,-r),(y0,-r)]])
    patch(m,rows)

# Continuous tail-light lens and polished ducktail
belt(trim,-1,-.849,.849,lambda x:.626-.051*abs(x)**3,lambda x:.733+.026*abs(x)**2,.013,44)
belt(black,-1,-.844,.844,lambda x:.638-.051*abs(x)**3,lambda x:.724+.026*abs(x)**2,.018,44)
belt(red,-1,-.833,.833,lambda x:.685+.032*x*x,lambda x:.718+.032*x*x,.021,44)
belt(stop,-1,-.824,.824,lambda x:.700+.031*x*x,lambda x:.711+.031*x*x,.024,44)
lip(alloy,-1,-.842,.842,lambda x:.627-.052*abs(x)**3,.004,.02)
for s in [-1,1]:
    for j in range(21):
        t=.34+.023*j
        z=.679-.052*t*t
        band(red,-1,[(s*t,s*(t+.016),z),(s*(t+.022),s*(t+.040),z+.030)],.024)
        band(stop,-1,[(s*t,s*(t+.011),z),(s*(t+.023),s*(t+.033),z+.027)],.026)
    # Amber turn light in a clear lower enclosure
    belt(alloy,-1,.55*s,.76*s,.634,.639,.025,8)
    # Wrap the lamp around the shoulder
    patch(trim,[[sideP(y,z,s,.006) for z in [.599+t*.056,.646+t*.028,.743+t*.004]] for t in line(0,1,9) for y in [-2.3+t*.232]],(s,0,0))
    patch(trim,[[end(-1,.847*s,z,.013),sideP(-2.3,z,s,.006)] for z in [.599,.647,.731]],(s,-1,0))
    patch(red,[[sideP(-2.3+t*.234,z,s,.011) for z in [.708+.009*t,.739-.009*t]] for t in line(0,1,9)],(s,0,0))
    tube(stop,[end(-1,s*.824,.721,.024),sideP(-2.3,.724,s,.015)],.0055,5)
    tube(stop,[sideP(-2.3+t*.226,.724,s,.015) for t in line(0,1,9)],.0055,5)
# Upper trunk shutline and subtle black ducktail
patch(trim,[[end(-1,x,.795-.032*x*x,.012),end(-1,x,.833-.032*x*x,.041),end(-1,x,.838-.032*x*x,.034),end(-1,x,.821-.032*x*x,-.068)] for x in line(-.821,.821,42)])
lip(paint,-1,-.825,.825,lambda x:.833-.032*x*x,.010,.038,38)
lip(black,-1,-.819,.819,lambda x:.797-.038*x*x,.003,.012,42)
# Signature three-dash trim inset
for i in range(3):
    x=i*.036-.056
    band(bright,-1,[(x,x+.018,.647),(x+.022,x+.043,.676)],.023)
# Plate recess
band(trim,-1,[(-.280,.280,.396),(-.356,.356,.436),(-.370,.370,.532),(-.33,.33,.556)],.014)
rim(paint,-1,[(-.280,.396),(-.356,.436),(-.37,.532),(-.33,.556),(.33,.556),(.37,.532),(.356,.436),(.28,.396)],.007,.022)
block(black,(0,-2.36,.482),(.544,.032,.133),.009)
block(plate,(0,-2.38,.482),(.519,.011,.110),.005)
block(paint,(-.242,-2.387,.482),(.037,.002,.104),.0008)
for x in [-.231,.24]:
    tube(alloy,[(x,-2.383,.482),(x,-2.391,.482)],.005)
for x in [-.19,.19]:
    block(led,(x,-2.36,.544),(.054,.014,.006),.002)
# Rear diffuser, twin exhaust ports and brake cooling grilles
band(trim,-1,[(-.795,.795,.144),(-.765,.765,.275),(-.67,.67,.324),(-.43,.43,.355)],.024)
belt(black,-1,-.427,.427,.158,lambda x:.31-.235*x*x,.034)
lip(alloy,-1,-.766,.766,lambda x:.331-.153*x*x,.007,.037)
for i in range(8):
    x=(i-3.5)*.111
    pt=end(-1,x,.19,.032)
    block(trim,pt,(.017,.077,.118-.088*abs(x)),.004,rx=.18)
for s in [-1,1]:
    bore=end(-1,s*.578,.219,.038)
    ringstrip(bright,bore,.112,.046,.024,-.043,.011,28)
    ringstrip(trim,bore,.100,.035,.013,-.045,.005,28)
    panel(black,[(bore.x+.101*cos(a),bore.y+.011,bore.z+.036*sin(a)) for a in line(0,TAU,28)[:-1]],(0,-1,0))
    band(black,-1,[(s*.69,s*.772,.351),(s*.673,s*.826,.485),(s*.766,s*.842,.56)],.012)
    for j in range(5):
        t=j/5
        lip(alloy,-1,s*.695,s*(.77+.052*t),.37+.117*t,.004,.017,4)
    belt(red,-1,s*.47,s*.74,lambda x:.329+.122*x*x,lambda x:.348+.122*x*x,.025,8)
    lip(stop,-1,s*.49,s*.721,lambda x:.338+.118*x*x,.004,.029,8)
    # C-pillar brake lamp embedded at base of rear screen
    tube(stop,[roof(-1.57,x)+V((0,0,.004)) for x in line(0,s*.37,12)],.005)
# Front air dam, diamond lattice, sculpted blades
grille=[(-.432,.176),(-.548,.348),(-.486,.403),(.486,.403),(.548,.348),(.432,.176)]
band(black,1,[(-.432,.432,.176),(-.548,.548,.348),(-.486,.486,.403)],.016)
rim(alloy,1,grille,.009,.026)
for j in range(-10,11):
    x=j*.038
    for d in [-1,1]:
        tube(trim,[end(1,x+d*.058*t,.286+.098*t,.021) for t in line(-1,1,3)],.0035,4)
lip(trim,1,-.729,.729,lambda x:.156+.018*x*x,.023,.028)
for s in [-1,1]:
    band(trim,1,[(s*.45,s*.693,.174),(s*.562,s*.762,.34),(s*.572,s*.788,.413),(s*.664,s*.772,.436)],.022)
    for j in range(4):
        z=.211+.050*j
        lip(alloy,1,s*(.492+j*.032),s*(.691+j*.016),z,.006,.032,4)
    belt(trim,1,.251*s,.792*s,lambda x:.436+.034*x*x,lambda x:.508+.108*x*x,.019,18)
    for j in [0,1,2]:
        x=(.452+j*.103)*s
        z=.483+.076*x*x
        a=end(1,x,z,.018)
        tube(bright,[a,a+V((0,.019,0))],.035,16)
        tube(black,[a+V((0,.019,0)),a+V((0,.027,0))],.028,16)
        tube(led,[a+V((0,.027,0)),a+V((0,.029,0))],.016,12)
    lip(led,1,.235*s,.791*s,lambda x:.508+.108*x*x,.009,.029,18)
    tube(led,[end(1,x*s,z,.032) for x,z in [(.326,.518),(.331,.459),(.42,.453),(.727,.477),(.785,.562)]],.006)
    tube(led,[sideP(2.3-t*.242,.567+.121*t,s,.008) for t in line(0,1,10)],.007)
    tube(trim,[sideP(2.3-t*.247,.542+.117*t,s,.008) for t in line(0,1,10)],.011)
lip(black,1,-.249,.249,.482,.006,.015)
# Roof antenna and windscreen wipers
block(paint,(0,-.535,1.351),(.048,.138,.060),.015,rx=-.28)
for i in [-1,1]:
    tube(trim,[roof(.846+.027*i,u)+V((0,0,.009)) for u in line(i*.059,i*.917,13)],.009)
# Cabin. The windows are tinted but genuine transparent surfaces.
block(hide,(0,.021,.336),(1.524,2.236,.137),.043)
for s in [-1,1]:
    block(hide,(s*.744,-.022,.582),(.103,1.953,.455),.033)
    block(leather,(s*.721,-.191,.630),(.126,1.171,.077),.019)
    x=s*.382
    block(hide,(x,-.123,.412),(.52,.648,.15),.042)
    block(leather,(x,-.136,.473),(.43,.546,.086),.031)
    block(hide,(x,-.378,.741),(.53,.198,.608),.070,rx=.204)
    block(leather,(x,-.308,.736),(.433,.147,.549),.038,rx=.208)
    for j in [-1,1]:
        block(leather,(x+j*.236,-.274,.713),(.084,.201,.463),.032,rx=.231)
        tube(alloy,[(x+j*.052,-.419,1.006),(x+j*.052,-.452,1.124)],.009)
    block(hide,(x,-.458,1.114),(.305,.166,.177),.042,rx=.176)
    block(leather,(x,-.398,1.118),(.268,.116,.152),.035,rx=.176)
    block(hide,(x,-.931,.522),(.53,.43,.364),.054,rx=.18)
block(hide,(0,-1.207,.693),(1.47,.831,.192),.061,rx=.128)
block(trim,(0,-.078,.463),(.225,1.337,.224),.035)
block(leather,(0,-.262,.577),(.211,.379,.092),.029)
block(alloy,(0,.101,.574),(.149,.264,.019),.006)
tube(trim,[(0,.113,.578),(0,.098,.677)],.021)
block(trim,(0,.723,.691),(1.516,.325,.221),.05)
block(black,(0,.547,.746),(1.333,.086,.172),.012)
block(screen,(-.205,.498,.753),(.812,.006,.131),.002)
block(alloy,(0,.537,.643),(1.365,.068,.010),.003)
for i in range(12):
    x=-.51+i*.036
    block(led,(x,.493,.75),(.02,.006,.006),.002)
tube(trim,[(-.39,.521,.674),(-.39,.302,.737)],.042,10)
tube(hide,[(-.39+.17*cos(a),.302+.074*sin(a),.737+.147*sin(a)) for a in line(0,TAU,32)[:-1]],.018,8,True)
for a in [0,pi,pi*1.5]:
    tube(alloy,[(-.39,.302,.737),(-.39+.163*cos(a),.302+.07*sin(a),.737+.145*sin(a))],.017)
block(trim,(-.39,.273,.74),(.149,.058,.113),.02,rx=-.18)
tube(trim,[(0,.225,1.281),(0,.188,1.171)],.013)
block(trim,(0,.185,1.175),(.209,.069,.062),.017)
block(polished,(0,.146,1.175),(.194,.01,.052),.004)
# Split-spoke forged rims. A wheel is one object with its pivot on the axle.
# Brake calipers are attached to the chassis, independent of wheel spin.
wheels=[]
for axis,y in enumerate(axles):
    for s in [-1,1]:
        part=body
        center=V((.831*s,y,.352))
        width=.130 if axis==0 else .121
        block(caliper,center+V((.047*s,-.131,0)),(.05,.074,.204),.017)
        node='Wheel'+('F' if axis else 'R')+('R' if s>0 else 'L')
        part=Surface(node,center)
        wheels.append(part)
        def P(x,r,a):return center+V((x*s,r*cos(a),r*sin(a)))
        def rotate(m,prof,n=44):
            rows=[]
            for x,r in prof:
                rows.append(part.add(P(x,r,a) for a in line(0,TAU,n)[:-1]))
            for aa,bb in zip(rows,rows[1:]):
                for j in range(n):
                    # Positive angular direction crossed into the profile normal.
                    poly=[aa[j-1],aa[j],bb[j],bb[j-1]]
                    part.face(poly if s>0 else poly[::-1],m)
        w=width
        rotate(rubber,[(-w+.013,.24),(-w,.282),(-w,.314),(-w+.009,.336),(-w+.022,.347),
                       (-w+.037,.352),(-.053,.352),(-.049,.345),(-.045,.352),(.045,.352),
                       (.049,.345),(.053,.352),(w-.037,.352),(w-.022,.347),(w-.009,.336),
                       (w,.314),(w,.284),(w-.009,.257),(w-.021,.245)],52)
        rotate(alloy,[(w-.01,.257),(w-.011,.239),(-w+.018,.239),(-w+.01,.254)])
        rotate(bright,[(w-.015,.254),(w-.006,.251),(w-.006,.244),(w-.012,.243)])
        rotate(rubber,[(w+.001,.311),(w+.002,.308),(w+.001,.306)])
        rotate(rubber,[(w-.002,.276),(w+.001,.273),(w-.002,.271)])
        # Grooved brake rotors
        rotate(alloy,[(.007,.07),(.017,.19),(.031,.19),(.032,.074),(.059,.071),(.065,.038)])
        rotate(bright,[(.033,.185),(.033,.182)],36)
        for j in range(24):
            a=j*TAU/24
            panel(trim,[P(.034,r,a+b) for r,b in [(.137,0),(.176,.095),(.176,.121),(.137,.033)]],(s,0,0))
        # Curving spokes with a bright milled front face.
        for j in range(5):
            a=j*TAU/5+.14
            for d in [-1,1]:
                top=[]
                for r,offset,h,x in [(.042,0,.34,.083),(.112,.13,.082,.106),
                                     (.196,.205,.050,w-.01),(.244,.258,.043,w-.012)]:
                    angle=a+d*offset+(r-.04)*.46
                    top.append((P(x,r,angle-h),P(x,r,angle+h)))
                patch(bright,top,(s,0,0))
                for b in [0,1]:
                    patch(alloy,[[row[b],row[b]-V((s*.03,0,0))] for row in top])
                patch(alloy,[[p-V((s*.030,0,0)) for p in row] for row in top],(-s,0,0))
            spoke=P(.086,.041,a+.5)
            tube(bright,[spoke,spoke+V((s*.012,0,0))],.009,6)
        rotate(alloy,[(.060,.065),(.088,.058),(.089,.026)],30)
        rotate(bright,[(.088,.028),(.095,.026),(.095,.023)],28)
        panel(trim,[P(.095,.024,a) for a in line(0,TAU,24)[:-1]],(s,0,0))
        # Sidewall pattern, molded tread blocks and small wear indicators
        for j in range(48):
            a=j*TAU/48
            for d in [-1,1]:
                panel(trim,[P(d*x,r,a+b) for x,r,b in [(.055,.352,0),(.084,.352,.025),(.09,.352,.050),(.055,.352,.014)]])
            if j%12<6:
                panel(alloy,[P(w+.001,r,a+b) for r,b in [(.290,0),(.298,.009),(.298,.033),(.290,.021)]],(s,0,0))
part=body

# Convert the synthetic plate to geometry so the game is independent of fonts.
def lettering(string,center,width,height):
    curve=bpy.data.curves.new('PlateType','FONT')
    curve.body=string
    curve.align_x='CENTER'
    curve.align_y='CENTER'
    curve.resolution_u=3
    font_path='/System/Library/Fonts/AppleSDGothicNeo.ttc'
    if os.path.isfile(font_path):
        curve.font=bpy.data.fonts.load(font_path)
    else:
        curve.body='SEOUL 0427'
    curve.space_character=1.085
    curve.offset=.012
    obj=bpy.data.objects.new('PlateType',curve)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.update()
    mesh=bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    xs=[v.co.x for v in mesh.vertices]
    ys=[v.co.y for v in mesh.vertices]
    coords=body.add((center[0]+width*((v.co.x-min(xs))/(max(xs)-min(xs))-.5),center[1],center[2]+height*((v.co.y-min(ys))/(max(ys)-min(ys))-.5)) for v in mesh.vertices)
    for face in mesh.polygons:
        body.face([coords[j] for j in face.vertices],black,False,(0,-1,0))
    bpy.data.objects.remove(obj,do_unlink=True)
lettering('서울 0427',(.009,-2.389,.481),.384,.072)
nodes=[p.create() for p in [body,*wheels]]
def stats():
    print('COUPE',sum(len(n.data.loop_triangles) for n in nodes),'triangles,',
          sum(len(n.material_slots) for n in nodes),'draws')
    for node in nodes:
        print(node.name,tuple(round(x,3) for x in node.dimensions),len(node.data.loop_triangles))
bpy.context.view_layer.update()
stats()
out=ROOT/'public/seoul/coupe.glb'
out.parent.mkdir(exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_yup=True,export_animations=False,export_cameras=False,export_lights=False,export_tangents=False,export_texcoords=False,export_unused_images=False)
print('COUPE exported',out,out.stat().st_size)
if os.environ.get('COUPE_PREVIEW'):
    dst=Path(os.environ['COUPE_PREVIEW'])
    dst.mkdir(parents=True,exist_ok=True)
    sc=bpy.context.scene
    sc.world=bpy.data.worlds.new('Studio')
    sc.world.use_nodes=True
    env=sc.world.node_tree.nodes.new('ShaderNodeTexEnvironment')
    env.image=bpy.data.images.load(str(ROOT/'public/kart/textures/Sky.hdr'))
    sc.world.node_tree.links.new(env.outputs['Color'],sc.world.node_tree.nodes['Background'].inputs['Color'])
    sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.72
    def area(x,y,z,w,size,color=(1,1,1)):
        bpy.ops.object.light_add(type='AREA',location=(x,y,z))
        o=bpy.context.object
        o.data.energy=w;o.data.shape='RECTANGLE';o.data.size=size;o.data.size_y=.8;o.data.color=color
        o.rotation_euler=(V((0,0,.5))-o.location).to_track_quat('-Z','Y').to_euler()
    area(2.5,-3,6,420,4.5,(1,.92,.81))
    area(-4,2,2.7,350,5,(.78,.91,1))
    area(1,3,4,390,4)
    area(-2,-3,2,95,2)
    bpy.ops.mesh.primitive_plane_add(size=1500)
    bpy.context.object.data.materials.append(mat('Test Asph',(.087,.088,.090),.03,.52))
    sc.render.engine='CYCLES';sc.cycles.samples=6;sc.cycles.use_denoising=True
    sc.render.resolution_percentage=100
    sc.render.resolution_x=1024;sc.render.resolution_y=628
    sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast'
    sc.render.image_settings.file_format='JPEG';sc.render.image_settings.quality=94
    bpy.ops.object.camera_add()
    sc.camera=bpy.context.object
    for name,pt,lens in [('rear',(3.87,-5.58,2.05),44),('game',(0,-6.32,2.20),37),('front',(-4.7,5.8,2.48),53),('side',(6.7,.1,1.24),44)]:
        sc.camera.data.lens=lens
        sc.camera.location=pt
        sc.camera.rotation_euler=(V((0,0,.60))-V(pt)).to_track_quat('-Z','Y').to_euler()
        sc.render.filepath=str(dst/(name+'.jpg'))
        bpy.ops.render.render(write_still=True)
