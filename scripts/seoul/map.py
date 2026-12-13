"""Compile a small local-metre plan from the two public datasets in SOURCES.md.
Run at repository root with Python, Shapely 2 and NumPy.
Pass the Overpass JSON path and the gzipped HGT tile as arguments.
"""
import sys, json, math, gzip, random
from pathlib import Path
import numpy as np
from shapely.geometry import Polygon,LineString,box,Point
from shapely.ops import unary_union
from shapely import make_valid
from collections import Counter

raw=json.load(open(sys.argv[1]))
origin=[126.976815,37.57595]
def xy(p):
    return (round((p['lon']-origin[0])*88340,2),round((origin[1]-p['lat'])*110990,2))
def ring(seq):
    return [[round(x,2),round(z,2)] for x,z in seq]
def polygons(g):
    if g.geom_type=='Polygon':yield g
    elif hasattr(g,'geoms'):
        for k in g.geoms: yield from polygons(k)
def number(s,default):
    try:return float(str(s).split(';')[0].replace('m',''))
    except ValueError:return default
def paths(g):
    if g.geom_type=='LineString' and g.length>.5:yield g
    elif hasattr(g,'geoms'):
        for k in g.geoms:yield from paths(k)
streets=[];build=[];signals=[];trees=[];polys=[];refs={};types=Counter()
extent=box(-581,-195,575,978)
for el in raw['elements']:
    t=el.get('tags',{});i=el['id'];name=t.get('name','')
    if el['type']=='node':
        p=xy(el)
        if i in (3841809527,2653074012,11265948889): refs[name]=p
        if t.get('highway')=='traffic_signals':signals.append(p)
        if t.get('natural')=='tree':trees.append(p)
        continue
    pts=[xy(p) for p in el.get('geometry',[])]
    if len(pts)<2 or t.get('tunnel')=='yes' or t.get('location')=='underground' or int(number(t.get('layer'),0))<0:continue
    if t.get('building') and len(pts)>3:
        shape=make_valid(Polygon(pts)).simplify(.43,preserve_topology=True)
        for poly in polygons(shape):
            x,z=poly.centroid.coords[0]
            if not extent.contains(poly.centroid) or poly.area<15 or (abs(x)<170 and z<22) or (abs(x)<22 and z<630):continue
            if t['building'] in ('roof','entrance','construction','bridge') or t.get('building:levels')=='0':continue
            ht=number(t.get('height'),None);lv=number(t.get('building:levels'),None)
            if ht:src='h'
            elif lv:ht=lv*3.8+1.5;src='l'
            else:
                ht=round((random.Random(i).uniform(7,16) if poly.area<285 else min(71,5+math.sqrt(poly.area)*.6+random.Random(i).uniform(0,13))),1);src='a'
            if i==223158436:ht=28
            types[src]+=1
            build.append([ring(poly.exterior.coords[:-1]),round(ht,1),name,src])
        continue
    road=t.get('highway')
    major=road in ('primary','secondary','trunk')
    if not major and road not in ('tertiary','residential','tertiary_link','secondary_link','primary_link','unclassified','busway','service'):continue
    if road=='service' and (t.get('access')=='private' or t.get('service')=='parking_aisle'):continue
    ow=t.get('oneway') in ('yes','1')
    lanes=int(number(t.get('lanes'),3 if major and ow else 4 if major else 1 if ow or road=='service' else 2))
    width=lanes*(3.24 if major else 3.05)+(.72 if major else .4)
    if name=='세종대로' and lanes==8:width=16;lanes=5
    for line in paths(LineString(pts).intersection(extent)):
        if line.length<3: continue
        streets.append([ring(line.simplify(.14).coords),round(width,2),lanes,ow,name,major])
        polys.append(line.buffer(width/2,quad_segs=5,join_style='round'))
c=unary_union(polys).buffer(.86,quad_segs=3).buffer(-.86,quad_segs=3).simplify(.09,preserve_topology=True)
pave=[]
for poly in polygons(c):
    pave.append([ring(poly.exterior.coords[:-1])]+[ring(r.coords[:-1]) for r in poly.interiors if Polygon(r).area>8])
data=dict(origin=origin,base=raw['osm3s']['timestamp_osm_base'],refs=refs,roads=streets,pavement=pave,buildings=build,trees=trees,signals=signals)
out=Path('public/seoul')
(out/'plan.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))
# SRTM tile north-west corner (126 E, 38 N). Sample a square of 12.8 km.
h=np.frombuffer(gzip.open(sys.argv[2]).read(),'>i2').reshape(3601,3601)
grid=np.arange(-6400,6401,64)
xx=origin[0]+grid/88340
zz=origin[1]-grid/110990
samples=np.zeros((len(grid),len(grid)),dtype='<i2')
for j,lon in enumerate(xx):
    tile=h
    if lon>127:
        second=Path(sys.argv[2]).with_name('east.hgt.gz')
        if second.exists():
            if 'east' not in globals(): east=np.frombuffer(gzip.open(second).read(),'>i2').reshape(3601,3601)
            tile=east
        else: lon=254-lon
    samples[:,j]=tile[np.rint((38-zz)*3600).astype(int),int(round((lon%1)*3600))]
if 'east' not in globals(): raise SystemExit('Place the adjacent N37E127 tile in east.hgt.gz')
(out/'relief.bin').write_bytes(samples.tobytes())
print('buildings',len(build),types,'streets',len(streets),len(pave),'trees',len(trees),'references',refs,'relief',samples.min(),samples.max())
