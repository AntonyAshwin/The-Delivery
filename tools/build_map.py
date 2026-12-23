"""Convert raw Overpass JSON (tools/osm.json) into a compact, meter-based map (public/map.json).
Local frame: x = east (m), y = north (m), origin at the chosen center."""
import json, math, os
from env import load_env

CFG = load_env()
LAT0, LON0 = CFG['MAP_LAT'], CFG['MAP_LON']
MX = 111320 * math.cos(math.radians(LAT0))
MY = 110574

def P(g):
    return [round((g['lon'] - LON0) * MX, 2), round((g['lat'] - LAT0) * MY, 2)]

ROAD_W = {  # full carriageway width in meters
    'secondary': 12, 'tertiary': 10, 'residential': 8.4, 'unclassified': 8,
    'living_street': 6, 'service': 4.5, 'track': 3.5,
}

d = json.load(open(os.path.join(os.path.dirname(__file__), 'osm.json')))
out = {'center': [LAT0, LON0], 'radius': CFG['MAP_RADIUS'], 'roads': [], 'buildings': [], 'green': [], 'parking': [], 'places': []}

for e in d['elements']:
    t = e.get('tags', {})
    if e['type'] == 'node' and 'place' in t and 'name' in t:
        out['places'].append({'name': t['name'], 'p': P(e)})
        continue
    if e['type'] != 'way' or 'geometry' not in e:
        continue
    pts = [P(g) for g in e['geometry']]
    if 'highway' in t:
        hw = t['highway']
        if hw not in ROAD_W:
            continue
        w = float(t['width']) if t.get('width', '').replace('.', '').isdigit() else ROAD_W[hw]
        one = 0
        if t.get('oneway') in ('yes', 'true', '1'):
            one = 1
        elif t.get('oneway') == '-1':
            one = -1
        out['roads'].append({'cls': hw, 'w': w, 'one': one, 'ids': e['nodes'], 'pts': pts, **({'name': t['name']} if 'name' in t else {})})
    elif 'building' in t:
        if len(pts) > 1 and pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        lv = t.get('building:levels')
        h = None
        if t.get('height'):
            try: h = float(t['height'].split()[0])
            except ValueError: pass
        if h is None and lv:
            try: h = float(lv) * 3.2
            except ValueError: pass
        out['buildings'].append({'pts': pts, 'h': h})
    elif t.get('amenity') == 'parking':
        out['parking'].append(pts[:-1] if pts[0] == pts[-1] else pts)
    else:
        kind = t.get('natural') or t.get('landuse') or t.get('leisure')
        if kind in ('wood', 'forest', 'scrub', 'grass', 'recreation_ground', 'park', 'garden', 'playground'):
            if pts[0] == pts[-1] and len(pts) > 3:
                out['green'].append({'kind': kind, 'pts': pts[:-1]})

os.makedirs(os.path.join(os.path.dirname(__file__), '..', 'public'), exist_ok=True)
dst = os.path.join(os.path.dirname(__file__), '..', 'public', 'map.json')
json.dump(out, open(dst, 'w'), separators=(',', ':'))
print({k: len(v) for k, v in out.items() if isinstance(v, list)}, os.path.getsize(dst) // 1024, 'KB')
