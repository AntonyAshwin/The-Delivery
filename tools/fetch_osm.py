"""Download OpenStreetMap data around MAP_LAT / MAP_LON (see .env) into tools/osm.json via the public Overpass API."""
import json, os, sys, urllib.parse, urllib.request
from env import load_env

cfg = load_env()
lat, lon, rad = cfg['MAP_LAT'], cfg['MAP_LON'], cfg['MAP_RADIUS']
q = f"""[out:json][timeout:120];
(
  way["highway"](around:{rad},{lat},{lon});
  way["building"](around:{rad},{lat},{lon});
  way["leisure"~"park|garden|playground|recreation_ground"](around:{rad},{lat},{lon});
  way["landuse"~"grass|forest|recreation_ground"](around:{rad},{lat},{lon});
  way["natural"~"wood|scrub"](around:{rad},{lat},{lon});
  way["amenity"="parking"](around:{rad},{lat},{lon});
  node["place"~"suburb|neighbourhood|quarter|locality|village"](around:{rad*2},{lat},{lon});
);
out geom;"""
req = urllib.request.Request(cfg['OVERPASS_URL'], data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'the-delivery-game'})
with urllib.request.urlopen(req, timeout=180) as r:
    data = json.load(r)
if not data.get('elements'):
    sys.exit('Overpass returned no elements for this location')
dst = os.path.join(os.path.dirname(__file__), 'osm.json')
json.dump(data, open(dst + '.tmp', 'w'), separators=(',', ':'))
os.replace(dst + '.tmp', dst)
print(len(data['elements']), 'elements ->', dst)
