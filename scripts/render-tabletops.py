"""From the repo root: blender -b -t 5 -P scripts/render-tabletops.py
Original tabletop still lifes. Oak scan from Poly Haven, see public/orchestra/CREDITS.md.
"""
import bpy as b
from pathlib import Path
from math import pi, sin, cos
from mathutils import Vector
from random import Random

root = Path(__file__).resolve().parents[1]/"public"
rand = Random(1781)
b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
s.render.engine = 'CYCLES'
s.cycles.samples = 12
s.cycles.use_denoising = True
s.cycles.max_bounces = 5
s.render.resolution_x, s.render.resolution_y = 1920, 1200
s.render.resolution_percentage = 100
s.render.image_settings.file_format = 'JPEG'
s.render.image_settings.quality = 91
s.view_settings.look = 'AgX - Medium High Contrast'
s.world = b.data.worlds.new('Studio')
s.world.color = (.09,.11,.16)
def mat(name, rgb, rough=.4, metal=0, texture=None, grain=0):
    m=b.data.materials.new(name)
    m.use_nodes=True
    t=m.node_tree
    p=t.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*rgb,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    if texture:
        im=t.nodes.new('ShaderNodeTexImage')
        im.image=b.data.images.load(str(root/texture))
        t.links.new(im.outputs['Color'],p.inputs['Base Color'])
    if grain:
        n=t.nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value=grain
        bump=t.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value=.25
        bump.inputs['Distance'].default_value=.005
        t.links.new(n.outputs['Fac'],bump.inputs['Height'])
        t.links.new(bump.outputs['Normal'],p.inputs['Normal'])
    return m
oak=mat('oak',(1,1,1),texture='orchestra/oak.jpg',grain=450)
gold=mat('brushed brass',(.76,.46,.15),.24,.91)
ink=mat('graphite',(.016,.018,.023),.32,.1)
white=mat('ivory',(.9,.82,.69),grain=130)
lemon=mat('lemon',(.92,.63,.045),grain=110)
mint=mat('mint',(.015,.44,.34))
rose=mat('coral',(.93,.066,.05))
blue=mat('ultramarine',(.018,.15,.77))
wood=mat('cedar',(.74,.47,.25),.66,grain=50)
indigo=mat('indigo felt',(.025,.016,.057),.85,grain=750)
teal=mat('peacock',(.009,.13,.16),.68,grain=520)
def place(o,m,r=0,parent=None):
    if parent: o.parent=parent
    o.data.materials.append(m)
    if r:
        v=o.modifiers.new('eased edge','BEVEL')
        v.width=r;v.segments=4
        o.modifiers.new('weighted','WEIGHTED_NORMAL')
    return o
def group(x,y,z,a):
    g=b.data.objects.new('group',None)
    s.collection.objects.link(g)
    g.location=(x,y,z);g.rotation_euler.z=a
    return g
def box(loc,d,m,r=0,a=0,parent=None):
    b.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=b.context.object;o.dimensions=d
    b.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.rotation_euler.z=a
    return place(o,m,r,parent)
def cyl(loc,r,h,m,pa=None,v=64,angle=0):
    b.ops.mesh.primitive_cylinder_add(vertices=v,radius=r,depth=h,location=loc,rotation=(0,angle,0))
    return place(b.context.object,m,min(.009,h*.1),pa)
def label(g,x,y,z,string,sz,m):
    b.ops.object.text_add(location=(x,y,z))
    o=b.context.object
    o.data.body=string;o.data.align_x='CENTER';o.data.align_y='CENTER'
    o.data.size=sz;o.data.extrude=.002
    place(o,m,parent=g)
def light(x,y,z,power,tint,width):
    b.ops.object.light_add(type='AREA',location=(x,y,z))
    o=b.context.object;o.data.energy=power;o.data.color=tint;o.data.size=width
    o.rotation_euler=(Vector((2,0,0))-o.location).to_track_quat('-Z','Y').to_euler()
b.ops.object.camera_add(location=(0,-2.6,19))
s.camera=b.context.object
s.camera.rotation_euler=(-s.camera.location).to_track_quat('-Z','Y').to_euler()
s.camera.data.type='ORTHO';s.camera.data.ortho_scale=16
light(7.3,5,5,1080,(1,.78,.53),3)
light(-4,-3,5,540,(.56,.72,1),5)
light(3,1,7,320,(1,.94,.84),4)
box((0,0,-.095),(19,19,.17),oak)
def pencil(x,y,a,m):
    g=group(x,y,.108,a)
    cyl((0,0,0),.102,3.46,m,g,6,pi/2)
    for pos,r,h,mc in [(1.76,.104,.13,gold),(1.93,.101,.22,m),(1.69,.107,.015,ink)]:
        cyl((pos,0,0),r,h,mc,g,48,pi/2)
    for off,r1,r2,h,mc in [(-1.919,.022,.1,.39,wood),(-2.16,.002,.023,.1,m)]:
        b.ops.mesh.primitive_cone_add(vertices=36,radius1=r1,radius2=r2,depth=h,location=(off,0,0),rotation=(0,pi/2,0))
        place(b.context.object,mc,parent=g)
    label(g,.6,0,.1,'N°  02    /    STUDIO',.089,gold)
def render(name):
    s.render.filepath=str(root/name/'tabletop.jpg')
    b.ops.render.render(write_still=True)
before=set(s.objects)
box((-3.88,-1,.01),(12,15,.03),teal,.014,-.18)
pad=group(3.15,.53,.028,.155)
box((0,0,0),(4.42,4.99,.06),ink,.027,parent=pad)
for i in range(9):
    box((0,0,.04+i*.022),(4.38,4.93,.021),white,.005,rand.uniform(-.004,.004),pad)
for i in range(15):
    x=(i-7)*.274
    cyl((x,2.27,.231),.047,.004,ink,pad)
    b.ops.mesh.primitive_torus_add(major_radius=.185,minor_radius=.023,major_segments=32,minor_segments=10,location=(x,2.42,.115),rotation=(0,pi/2,0))
    place(b.context.object,gold,parent=pad)
# Draw a hand-built colored sketch on the page with bevelled strokes.
def stroke(m,points,r=.023):
    data=b.data.curves.new('sketch','CURVE');data.dimensions='3D'
    data.bevel_depth=r;data.bevel_resolution=2
    sp=data.splines.new('POLY');sp.points.add(len(points)-1)
    for p,(x,y) in zip(sp.points,points):p.co=(x,y,.23,1)
    o=b.data.objects.new('stroke',data);s.collection.objects.link(o)
    place(o,m,parent=pad)
def line(m,a,c):
    stroke(m,[(a[0]+(c[0]-a[0])*i/32+rand.uniform(-.009,.009),a[1]+(c[1]-a[1])*i/32+rand.uniform(-.009,.009)) for i in range(33)])
for i in range(4):
    stroke(lemon,[(.85+(.42+i*.04)*cos(j*.06283),1.13+(.42+i*.04)*sin(j*.06283)) for j in range(101)])
for i in range(12):
    a=i*pi/6
    line(lemon,(.85+.69*cos(a),1.13+.69*sin(a)),(.85+.84*cos(a),1.13+.84*sin(a)))
for a,c in [((-1.68,-.37),(-.45,1.45)),((-.45,1.45),(.87,-.38)),((.43,.22),(.84,.68)),((.84,.68),(1.65,-.38)),((-1.7,-.39),(1.68,-.39))]:line(blue,a,c)
for i in range(6):
    stroke(mint,[(.018*j-1.45+i*.075,-.72-i*.208+.068*sin(j*.232)) for j in range(162-i*11)])
for i,m in enumerate([rose,lemon,blue,mint]):pencil(5.94+i*.37,1.14+rand.uniform(-.38,.42),1.28+i*.036,m)
pencil(.12,-.56,1.56,rose)
pencil(2.45,-2.84,-.28,lemon)
render('draw')
for o in list(set(s.objects)-before):b.data.objects.remove(o,do_unlink=True)
box((-.68,0,.011),(13.8,14,.04),indigo,.01,-.11)
for i,(x,y,a,m) in enumerate([(1.25,2.38,.26,mint),(2.43,1.34,-.16,lemon),(2.06,-2.33,.22,rose),(5.97,3.55,-.28,white),(6.88,-3.55,-.23,lemon)]):
    pa=group(x,y,.05+i*.073,a)
    for j in range(4):box((0,0,j*.015),(1.88,2.02,.014),m,.006,j*.005,pa)
    label(pa,0,.04,.055,'?',1.94,ink)
    label(pa,-.73,.8,.055,'0'+str(i+1),.15,ink)
    label(pa,.73,-.8,.055,'0'+str(i+1),.15,ink)
for x,y,a in [(3.72,3.69,.39),(.44,1.04,-.33),(3.55,-1.1,-.27)]:
    g=group(x,y,.366,a)
    box((0,0,0),(.65,)*3,white,.098,parent=g)
    for j in [-1,0,1]:
        cyl((j*.17,j*.17,.324),.052,.009,ink,g)
    for j in [-1,1]:
        cyl((.324,j*.147,-j*.147),.052,.009,ink,g,48,pi/2)
pencil(2.57,-3.95,.22,lemon)
render('forehead')
