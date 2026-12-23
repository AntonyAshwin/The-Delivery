"""Tiny .env reader shared by the map tools. Missing keys fall back to the defaults below."""
import os

DEFAULTS = {'MAP_LAT': 13.017311, 'MAP_LON': 77.685985, 'MAP_RADIUS': 800, 'OVERPASS_URL': 'https://overpass-api.de/api/interpreter'}

def load_env():
    root = os.path.join(os.path.dirname(__file__), '..')
    vals = {}
    for name in ('.env',):
        path = os.path.join(root, name)
        if os.path.exists(path):
            for line in open(path):
                line = line.strip()
                if line and not line.startswith('#') and '=' in line:
                    k, v = line.split('=', 1)
                    vals[k.strip()] = v.strip().strip('"\'')
    cfg = dict(DEFAULTS)
    for k in ('MAP_LAT', 'MAP_LON', 'MAP_RADIUS'):
        cfg[k] = float(vals.get(k, cfg[k]))
    cfg['MAP_RADIUS'] = int(cfg['MAP_RADIUS'])
    cfg['OVERPASS_URL'] = vals.get('OVERPASS_URL', cfg['OVERPASS_URL'])
    return cfg
