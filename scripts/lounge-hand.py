"""Bake the lounge hand with Blender 5.2, run from the repository root."""
import bpy
from math import sin, cos, pi
from mathutils import Vector as V
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
# Measurements in millimetres in the game's wrist frame. +Z faces the viewer.
def point(x,y,z):
    return V((x,-z,y))

def loft(name, sections, segments=20):
    verts, faces = [], []
    centers = [V(row[:3]) for row in sections]
    for i, (x,y,z,r,d) in enumerate(sections):
        axis = (centers[min(i+1,len(sections)-1)]-centers[max(i-1,0)]).normalized()
        across = V((1,0,0))
        normal = across.cross(axis).normalized()
        across = axis.cross(normal).normalized()
        for j in range(segments):
            a = 2*pi*j/segments
            p = centers[i]+across*(r*cos(a))+normal*(d*sin(a))
            verts.append(point(*p))
            if i:
                n = i*segments + j
                k = i*segments + (j+1)%segments
                faces.append((n-segments,n,k,k-segments))
    faces.append(tuple(range(segments)))
    faces.append(tuple(reversed(range(len(verts)-segments,len(verts)))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.select_set(True)
    return obj

palm=loft('hand',[
 (5,-98,-6,35,29),(2,-45,-3,30,23),(0,-7,0,28,19),(0,10,0,30,18),
 (0,26,-1,33,19),(0,46,-1,38,19),(0,68,0,41,16),(0,83,0,41,14),
 (-3,94,0,36,12),(-6,102,-1,26,7)])
loft('thumb',[
 (-15,16,-3,15,13),(-23,34,-7,19,16),(-33,48,-12,16,15),
 (-44,59,-16,13,13),(-49,72,-22,11,11),(-50,85,-30,11,10),
 (-48,94,-36,10,9),(-45,103,-41,9,8),(-44,106,-42,6,6),(-43,108,-43,2,2)])
loft('index',[
 (-27,77,0,11,13),(-29,94,1,10.9,12),(-30,110,1,10.1,10),(-31,127,0,9.5,9.8),
 (-31,134,-1,9.5,9.6),(-29.6,148,-5,8.7,8.9),(-29.3,155,-7,8.8,8.5),
 (-28,166,-12,8.2,8.2),(-27,172,-15,7.2,7.2),(-26,176,-17,4.8,5),(-26,177.5,-18,2,2)])
loft('middle',[
 (-7,78,1,11,14),(-7,98,2,11,12),(-7,117,3,10,10),(-6,134,3,9.8,10.4),
 (-6,141,2,10,10),(-6.8,151,-2,9.1,9.4),(-6.5,160,-6,8.9,9.1),
 (-6,166,-10,8.7,8.7),(-7,177,-18,8.3,8.2),(-7,182,-22,7.1,6.8),
 (-7,185,-25,4.5,4),(-7,186,-26,1.8,1.8)])
loft('ring',[
 (13,75,0,11,13),(13,94,2,10,11.5),(14,109,2,9.4,10),(15,122,-1,9.1,9.2),
 (16,130,-6,9.5,9.6),(16,134,-13,9.1,9.3),(15,135,-27,8.6,8.8),
 (14,134,-34,8.5,8.3),(13,129,-40,8,8),(12,121,-47,7,7.5),
 (11,116,-49,5.5,5.4),(11,114,-50,2,2)])
loft('little',[
 (30,67,-3,10,12),(32,84,0,9,10),(33,98,-1,8.3,8.7),
 (34,110,-6,8,8),(34,115,-12,8,8.5),(34,116,-21,7.6,7.8),
 (33,114,-30,7.3,7.3),(31,109,-35,6.7,7),(29,100,-40,6,6.4),
 (28,97,-41,4.6,5),(27,96,-41,1.8,2)])
# Blend extensor tendons and knuckle pads into the skin before reducing the mesh.
for x,y in [(-27,94),(-7,98),(13,94),(31,84)]:
    loft('knuckle',[(.45*x,18,14,2,2),(.74*x,61,14-abs(x)*.09,4,2.5),
          (x,y-9,11-abs(x)*.11,5,4),(x,y,10.2-abs(x)*.09,6,5),(x,y+9,7,3,3)])
bpy.context.view_layer.objects.active=palm
bpy.ops.object.join()
palm.data.remesh_voxel_size=.82
bpy.ops.object.voxel_remesh()
for typ,amount in [('SMOOTH',12),('DECIMATE',.095)]:
    mod=palm.modifiers.new(typ,typ)
    if typ=='SMOOTH':
        mod.iterations=amount
        mod.factor=.78
    else:
        mod.ratio=amount
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.object.shade_smooth()
# A layer of finite-range occlusion keeps the creases between the digits,
# even when many hands on a shared screen rule out per-seat shadow maps.
from mathutils.bvhtree import BVHTree
from math import exp, sqrt

def smooth(lo,hi,x):
    q=max(0,min(1,(x-lo)/(hi-lo)))
    return q*q*(3-2*q)

def tint(obj):
    data=obj.data
    attr=data.color_attributes.new(name='tint',type='BYTE_COLOR',domain='POINT')
    data.color_attributes.active_color=attr
    return attr.data

def sample(i,n):
    a=i*2.39996323
    k=(i+.5)/n
    return V((sqrt(k)*cos(a),sqrt(k)*sin(a),sqrt(1-k)))
rays=[sample(i,48) for i in range(48)]
tree=BVHTree.FromPolygons([v.co for v in palm.data.vertices],[p.vertices[:] for p in palm.data.polygons])
colors=tint(palm)
for v in palm.data.vertices:
    normal=v.normal
    rot=V((0,0,1)).rotation_difference(normal)
    origin=v.co+normal*.18
    occ=0
    for ray in rays:
        dist=tree.ray_cast(origin,rot@ray,26)[3]
        if dist is not None:
            occ+=1-dist/26
    ao=max(.28,1-occ/len(rays)*.99)
    x,z,y=v.co
    # Warmth on the joints fades towards the tendons of the back of the hand.
    warm=sum(exp(-((x-a)/8)**2-((y-b)/8)**2) for a,b in
        [(-27,94),(-7,98),(13,94),(31,84),(-31,132),(-6,139),(15,127),(34,113),(-29,155),(-6,162)])
    colors[v.index].color=(ao,ao*(1-.16*warm),ao*(1-.20*warm),1)

# Build a curved nail plate on the actual skin, with a soft cuticle, lunula
# and a fine pale distal edge. Cast rays along the dorsal axis, in mm.
def nail_plate(cx,cy,dx,halfwidth,length,angle):
    verts=[]; faces=[]; shades=[]
    for i in range(15):
        t=i/14
        for j in range(13):
            u=(j-6)/6
            x=cx+dx*(t-.5)+u*halfwidth*(.93+.07*sin(pi*t))
            f=(t-.5)*length+(2.4-4.1*t)*u*u
            centre=point(x,cy+f*cos(angle),0)
            surface=tree.ray_cast(centre+point(0,0,28),point(0,0,-1),70)
            if surface[0] is None: raise ValueError('Nail beyond skin')
            rise=.10+.47*(1-u*u)*sin(t*pi)+.17*smooth(.8,1,t)
            verts.append(surface[0]+surface[1]*rise)
            q=1-.13*abs(u)**4-.13*(1-smooth(0,.16,t))
            light=.16*(1-smooth(.08,.24,t+.28*u*u))+.42*smooth(.88,.966,t-.025*u*u)
            shades.append((q,min(1,q*.78+light),min(1,q*.74+light),1))
            if i and j:
                k=len(verts)-1
                faces.append((k-14,k-13,k,k-1))
    data=bpy.data.meshes.new('plate')
    data.from_pydata(verts,[],faces)
    data.update()
    obj=bpy.data.objects.new('nail',data)
    bpy.context.scene.collection.objects.link(obj)
    cols=tint(obj)
    for i,c in enumerate(shades):cols[i].color=c
    for p in data.polygons:p.use_smooth=True

nail_plate(-27.8,167,2.25,5.8,14.2,-.43)
nail_plate(-6.8,176,-.35,6,15,-.61)

# Relieving the grip bends the index and middle fingers around their two
# interphalangeal joints. The nail plates use the very same motion.
def flex(co):
    x,mz,y=co
    if y<99 or x>5 or (x<-37 and mz>16):return co.copy()
    index=x<-18
    weight=(1-smooth(2,5,x))*smooth(99,117,y)
    if index: weight*=smooth(-41,-34,x)
    # Rotate distal to proximal so the second hinge travels with the first.
    for pivot,d,angle in ([(155,7,.51),(132,1,.73),(94,0,.22)] if index else
                          [(161,7,.52),(139,-1,.71),(98,-1,.25)]):
        a=weight*angle*smooth(pivot-7,pivot+7,y)
        y,mz=pivot+(y-pivot)*cos(a)-(mz-d)*sin(a),d+(y-pivot)*sin(a)+(mz-d)*cos(a)
    return V((x+(3 if index else -1.5)*weight,mz,y))

for obj in bpy.context.scene.objects:
    for v in obj.data.vertices:v.co*=.001
    obj.shape_key_add(name='Basis')
    key=obj.shape_key_add(name='release')
    for v in obj.data.vertices:key.data[v.index].co=flex(v.co*1000)*.001
    key.value=0
bpy.ops.export_scene.gltf(filepath=str(Path(__file__).resolve().parents[1]/'public/smoke/hand.glb'),
  export_format='GLB',export_materials='NONE',export_normals=True,export_vertex_color='ACTIVE',
  export_morph=True,export_morph_normal=True)
