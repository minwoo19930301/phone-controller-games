"""Render the selection card with blender -b -t 6 -P scripts/render-photo-cover.py."""
from pathlib import Path
from math import pi, sin, cos
from mathutils import Vector
import bpy as b

b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=24
scene.cycles.use_denoising=True
scene.cycles.max_bounces=5
scene.render.resolution_x,scene.render.resolution_y=1440,810
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=93
scene.view_settings.look='AgX - Medium High Contrast'
scene.world=b.data.worlds.new('Lilac')
scene.world.color=(.32,.22,.34)

def mat(name, rgb, rough=.32, metallic=0):
    m=b.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get("Principled BSDF")
    p.inputs['Base Color'].default_value=(*rgb,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metallic
    return m

def finish(o, m, bevel, group):
    if group: o.parent=group
    o.data.materials.append(m)
    if bevel:
        v=o.modifiers.new("Soft edges",'BEVEL')
        v.width=bevel
        v.segments=8
        o.modifiers.new('Normals','WEIGHTED_NORMAL')
    return o

def box(x,y,z,w,h,d,m,r=0,g=None):
    b.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    o=b.context.object
    o.dimensions=(w,h,d)
    b.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return finish(o,m,r,g)

def disk(x,y,z,r,d,m,g=None,bevel=.02):
    b.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=d,location=(x,y,z))
    return finish(b.context.object,m,min(bevel,d*.3),g)

def group(x,y,z,tilt):
    o=b.data.objects.new('Studio',None)
    scene.collection.objects.link(o)
    o.location=(x,y,z)
    o.rotation_euler.z=tilt
    return o

def star(x,y,r,g,m,z=.12):
    coords=[]
    for i in range(10):
        t=i*pi/5
        k=r*(.51 if i%2 else 1)
        coords.append((k*sin(t),k*cos(t)))
    mesh=b.data.meshes.new('Star')
    mesh.from_pydata([(px,py,d) for d in (0,r*.26) for px,py in coords],[],
                     [list(range(10)),list(reversed(range(10,20)))]+[[i,i+10,(i+1)%10+10,(i+1)%10] for i in range(10)])
    o=b.data.objects.new("Star",mesh)
    scene.collection.objects.link(o)
    o.location=(x,y,z)
    o.rotation_euler.z=x
    finish(o,m,r*.09,g)

def light(x,y,z,energy,col,width):
    b.ops.object.light_add(type='AREA',location=(x,y,z))
    l=b.context.object
    l.data.energy,l.data.color,l.data.size=energy,col,width
    l.rotation_euler=(-l.location).to_track_quat('-Z','Y').to_euler()

peach=mat('Bubblegum',(.94,.16,.34))
shell=mat('Blush',(.97,.39,.48),.25)
ivory=mat('Paper',(.96,.91,.82))
sky=mat('Sky',(.055,.52,.82))
lilac=mat('Violet',(.38,.18,.92))
back=mat('Plum',(.20,.041,.22),.65)
mint=mat('Mint',(.035,.73,.53))
gold=mat('Lemon',(.99,.56,.025),.23,.24)
silver=mat('Chrome',(.85,.79,.86),.19,.9)
black=mat('Rubber',(.016,.011,.029))
glass=mat('Glass',(.012,.029,.085),.11,.52)
iris=mat('Blue coating',(.026,.1,.24),.17,.68)
box(0,0,-.2,28,20,.38,back)
g=group(-.55,.39,.06,.23)
g.rotation_euler.x=.1
box(0,0,.68,4.25,3.22,1.33,peach,.56,g)
box(0,0,.94,4.19,3.18,1.1,shell,.49,g)
box(-1.49,.78,1.51,.59,.51,.17,ivory,.08,g)
box(-1.49,.78,1.60,.404,.339,.08,glass,.038,g)
box(-1.54,.83,1.646,.21,.063,.018,iris,.008,g)
box(.84,1,1.51,1.19,.45,.115,silver,.05,g)
box(.84,1,1.581,1.08,.335,.062,ivory,.022,g)
for i in range(14):
    box(.36+i*.0735,1,1.62,.025,.262,.03,silver,.009,g)
for i,col in enumerate([peach,gold,mint,sky,lilac]):
    box(-1.72+i*.13,-.83,1.491,.129,.61,.03,col,.008,g)
disk(1.41,-.32,1.53,.318,.18,silver,g)
disk(1.41,-.32,1.64,.273,.16,peach,g,.045)
for y,m in [(.99,gold),(.76,black)]:
    disk(-.93,y,1.501,.067,.04,m,g)
for z,r,h,m in [(1.55,1.10,.27,ivory),(1.75,1.015,.22,silver),(1.9,.926,.21,black),
                (2.02,.852,.085,ivory),(2.09,.728,.11,black),(2.144,.58,.034,iris),
                (2.164,.53,.024,glass),(2.18,.395,.012,black),(2.19,.328,.015,glass)]:
    disk(-.12,-.235,z,r,h,m,g)
disk(-.285,-.04,2.21,.119,.012,iris,g)
disk(-.38,.073,2.221,.058,.012,ivory,g)
disk(.09,-.42,2.21,.039,.012,sky,g)
for i in range(32):
    t=i*pi/16
    disk(-.12+.656*cos(t),-.235+.656*sin(t),2.15,.014,.02,silver,g)
box(0,-1.597,.69,2.8,.04,.169,black,.016,g)
# Four printed miniatures with raised paper-cut motifs.
for x,y,t,cols in [(2.76,.02,-.34,[sky,peach,mint,lilac]),(-3.7,-.9,.35,[gold,mint,lilac,peach])]:
    f=group(x,y,.025,t)
    box(0,0,.012,1.76,5.47,.025,ivory,.01,f)
    for i,col in enumerate(cols):
        cy=1.965-i*1.206
        box(0,cy,.042,1.53,1.105,.014,col,0,f)
        if i%2==0:
            star(-.07,cy,.443,f,gold,.05)
            star(.49,cy+.22,.127,f,ivory,.05)
        else:
            for j in range(8):
                a=j*pi/4
                disk(.268*cos(a),cy+.268*sin(a),.065,.16,.03,ivory,f)
            disk(0,cy,.092,.193,.04,gold,f)
    for j in range(4):
        disk(-.27+j*.18,-2.483,.045,.042,.015,cols[j],f)
for x,y,r,m in [(-2.73,2.36,.36,gold),(-2.15,-2.08,.3,mint),(1.88,2.39,.26,ivory),(4.59,-.85,.54,gold),(-4.89,1.89,.49,mint),(.74,-2.28,.24,gold)]:
    star(x,y,r,None,m,.02)
light(-4,3,6,830,(1,.78,.72),4.2)
light(4,-3,4.8,540,(.62,.72,1),3)
light(1,5,3.3,380,(1,.22,.46),2.1)
b.ops.object.camera_add(location=(1.1,-6.9,17.8))
cam=scene.camera=b.context.object
cam.rotation_euler=(Vector((0,-.22,0))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.type='ORTHO'
cam.data.ortho_scale=11.2
scene.render.filepath=str(Path(__file__).resolve().parents[1]/'public/previews/photobooth.jpg')
b.ops.render.render(write_still=True)
