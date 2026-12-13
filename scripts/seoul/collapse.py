"""Blender 4.5: blender -b --factory-startup -t 4 -P scripts/seoul/collapse.py

Build an original breakaway office shell. Clip Voronoi concrete sections and
their window/beam veneers together. Bake Bullet convex rigid bodies once so a
phone needs just a shared mesh and a few compact pose samples, not a solver.
"""
import math
from pathlib import Path
import random
import struct
import bpy
from mathutils import Vector, Quaternion

out = Path(__file__).resolve().parents[2] / 'public/seoul/collapse.bin'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, 121
scene.render.fps = 30
rng = random.Random(7029)
uniform = rng.uniform
width, depth, height = 19., 24., 14.
objects, triangles, kicks = [], [], []


def clip(poly, a, b, c):
    result = []
    for i, (x, y) in enumerate(poly):
        x0, y0 = poly[i - 1]
        d0, d1 = a*x0 + b*y0 - c, a*x + b*y - c
        if (d0 < 0) != (d1 < 0):
            t = d0 / (d0 - d1)
            result.append((x0 + (x-x0)*t, y0 + (y-y0)*t))
        if d1 < 0:
            result.append((x, y))
    return result


def cells(w, h, nx, ny):
    points = [((i+uniform(.08, .92))*w/nx, (j+uniform(.08, .92))*h/ny)
              for j in range(ny) for i in range(nx)]
    for x, y in points:
        poly = [(0., 0.), (w, 0.), (w, h), (0., h)]
        for u, v in points:
            if x != u or y != v:
                poly = clip(poly, u-x, v-y, (u*u+v*v-x*x-y*y)/2)
        yield poly


def obj(name, center, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    body = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(body)
    body.location = center
    body.select_set(True)
    return body


def fragment(poly, w, h, origin, right, up, top=False):
    origin, right, up = map(Vector, (origin, right, up))
    outward = right.cross(up)
    mid = sum((Vector(p) for p in poly), Vector((0, 0))) / len(poly)
    center = origin + mid.x*right + mid.y*up
    thick = uniform(.13, .215)
    body_id = len(objects)

    def point(p, t):
        return right*(p[0]-mid.x)*.994 + up*(p[1]-mid.y)*.994 + outward*t

    def panel(verts, color, surface=0):
        for i in range(1, len(verts)-1):
            triangles.append((body_id, (verts[0], verts[i], verts[i+1]), color, surface))

    # Chipped edge on the inner side of each section.
    outer = [point(p, thick*.5) for p in poly]
    inner = [point(p, -thick*.5)*uniform(.87, .99) for p in poly]
    n = len(poly)
    faces = [list(range(n)), list(reversed(range(n, n*2)))]
    for i in range(n):
        j = (i+1) % n
        faces.append([i, n+i, n+j, j])
        panel([outer[i], inner[i], inner[j], outer[j]], rng.choice([0x62594e, 0x786b56, 0x827a73]))
    panel(inner[::-1], rng.choice([0x847a6a, 0x716e68, 0x9b9287]))
    panel(outer, rng.choice([0x737779, 0x92908c, 0x83827f, 0x7e7e7b]))
    objects.append(obj('Roof' if top else 'Bay', center, outer+inner, faces))
    kicks.append((outward, top))

    # Clip the same window grid to the break, so all fittings stay attached.
    def inset(x, y, rw, rh, color, surface=1):
        part = poly
        for plane in ((-1, 0, -x), (1, 0, x+rw), (0, -1, -y), (0, 1, y+rh)):
            part = clip(part, *plane)
            if len(part) < 3:
                return
        panel([point(p, thick*.5 + .014*surface) for p in part], color, surface)

    if top:
        for i in range(1, 10):
            inset(0, i*2.4, w, .05, 0x383f42)
        return
    bays = round(w/2.45)
    span = w/bays
    for floor in range(4):
        y = 3.5*floor
        inset(0, y+.05, w, .35, 0x283743)
        inset(0, y+.4, w, .075, 0x909d9b)
        for j in range(bays):
            x = j*span
            inset(x+.09, y+.59, span-.18, 2.54,
                  (0x314556, 0x405363, 0x5f7483, 0x4b5555)[(j*3+floor*7) % 4], 2)
            inset(x+span*.5, y+.59, .058, 2.54, 0x96a5a5, 3)


for s in (-1, 1):
    for poly in cells(width-.27, height-.22, 8, 4):
        fragment(poly, width-.27, height, (-s*(width-.27)/2, -s*(depth-.22)/2, .06),
                 (s, 0, 0), (0, 0, 1))
    for poly in cells(depth-.27, height-.22, 10, 4):
        fragment(poly, depth-.27, height, (s*(width-.22)/2, -s*(depth-.27)/2, .06),
                 (0, s, 0), (0, 0, 1))
for poly in cells(width, depth, 6, 7):
    fragment(poly, width, depth, (-width/2, -depth/2, height), (1, 0, 0), (0, 1, 0), True)

bpy.context.view_layer.objects.active = objects[0]
bpy.ops.rigidbody.objects_add(type='ACTIVE')
world = scene.rigidbody_world
world.point_cache.frame_end = scene.frame_end
world.substeps_per_frame = 7
world.solver_iterations = 12
for o, (outward, top) in zip(objects, kicks):
    rb = o.rigid_body
    rb.collision_shape = 'CONVEX_HULL'
    rb.mass = max(.5, math.prod(o.dimensions))
    rb.friction, rb.restitution = .58, .09
    rb.linear_damping, rb.angular_damping = .31, .42
    rb.use_margin, rb.collision_margin = True, .006
    o.rotation_mode = 'QUATERNION'
    start = 1 + rng.randrange(4) + (0 if top else round(o.location.z*.4))
    rb.kinematic = True
    rb.keyframe_insert(data_path='kinematic', frame=1)
    rb.keyframe_insert(data_path='kinematic', frame=start+3)
    for key in ('location', 'rotation_quaternion'):
        o.keyframe_insert(data_path=key, frame=start)
    # Give unsupported wall sheets an inward cant, then release to Bullet.
    axis = Vector((uniform(-1, 1), uniform(-1, 1), uniform(-.3, .3))).normalized()
    o.rotation_quaternion = Quaternion(axis, uniform(.025, .16))
    o.location -= outward*uniform(.16, .51)
    for key in ('location', 'rotation_quaternion'):
        o.keyframe_insert(data_path=key, frame=start+3)
    rb.kinematic = False
    rb.keyframe_insert(data_path='kinematic', frame=start+4)

# Keep the pile local to the visual pad. Slender return planes stop fragments
# leaving the building lot. No collision bodies are needed in the browser.
for loc, scale in [((0,0,-.28),(16,16,.28))] + [
        q for s in (-1,1) for q in [((s*(width/2+.35),0,7),(.2,16,9)),
                                    ((0,s*(depth/2+.35),7),(16,.2,9))]]:
    bpy.ops.mesh.primitive_cube_add(size=2, location=loc)
    plane = bpy.context.object
    plane.scale = scale
    bpy.ops.rigidbody.object_add(type='PASSIVE')
    plane.rigid_body.collision_shape = 'BOX'

# Bake in sequence, retain 15 Hz transforms in Three's Y-up basis.
samples = bytearray()
peak = 0
for frame in range(1, scene.frame_end+1):
    scene.frame_set(frame)
    if not frame % 2:
        continue
    for o in objects:
        m = o.matrix_world
        p, q = m.translation, m.to_quaternion()
        if frame == scene.frame_end:
            peak = max(peak, max((m @ v.co).z for v in o.data.vertices))
        assert all(abs(v) < 30 for v in p)
        samples.extend(struct.pack('<7h', *(round(v*1024) for v in (p.x,p.z,-p.y)),
                                   *(round(v*32767) for v in (q.x,q.z,-q.y,q.w))))
assert .3 < peak < height, 'simulation did not settle'
with out.open('wb') as f:
    f.write(struct.pack('<4sHHIf', b'BRC1', len(objects), 61, len(triangles)*3, peak))
    for bone, tri, color, kind in triangles:
        for v in tri:
            f.write(struct.pack('<3hH4B', *(round(x*1024) for x in (v.x, v.z, -v.y)),
                                bone, color>>16, color>>8&255, color&255, kind))
    f.write(samples)
print('Baked %d rigid bodies, %d faces, %d bytes, peak %.2fm' %
      (len(objects), len(triangles), out.stat().st_size, peak))
