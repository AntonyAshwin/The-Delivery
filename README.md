# The-Delivery

Isometric, real-scale 3D driving game of a real neighbourhood (default: Ramamurthy Nagar, Bengaluru), built with Three.js and Vite.
Reach the goal ring without touching any building, tree, parked or moving car. One hit and it's over.

## Run

```
npm install
npm run dev
```

Open the URL Vite prints. It works on desktop and mobile (touch controls).

## Configuration (`.env`)

| Variable | Meaning | Default |
| --- | --- | --- |
| `MAP_LAT`, `MAP_LON` | Map centre (decimal degrees) | 13.017311, 77.685985 |
| `MAP_RADIUS` | Map radius in metres | 800 |
| `OVERPASS_URL` | Overpass API endpoint | `https://overpass-api.de/api/interpreter` |
| `VITE_TRAFFIC_COUNT` | Number of moving cars | 550 |
| `VITE_PEDESTRIAN_COUNT` | Number of pedestrians (0 turns them off) | 1500 |
| `VITE_MISSION_MIN`, `VITE_MISSION_MAX` | Start-to-goal distance range (m) | 250, 500 |

`VITE_*` values are read by the game, so restart `npm run dev` after changing them.

## Use another location

1. Edit `MAP_LAT`, `MAP_LON` and `MAP_RADIUS` in `.env`.
2. Run `npm run map` (needs Python 3). It downloads OpenStreetMap data into `tools/osm.json` and converts it to `public/map.json`.
3. Run `npm run dev`.

`npm run map:fetch` and `npm run map:build` run the two steps separately.

Buildings, roads, trees, parked vehicles, poles and overhead wires are all generated from the map data. Building heights are guessed (1–4 floors) because OpenStreetMap rarely has them, and the colour palettes suit Indian neighbourhoods.

## Controls

W/↑ gas · S/↓ brake & reverse · A D/←→ steer · Space handbrake · drag or Q/E rotate camera · F/V tilt · scroll zoom · double-click resets the camera · **View** selector (or **C**) switches between the isometric camera, a chase camera and a third-person view behind the car.

On phones and tablets, transparent arrow keys appear at the bottom of the screen in the keyboard layout (▲ on top, ◀ ▼ ▶ below); swipe the map to rotate the camera and pinch to zoom. The start screen shows the instructions for the current device.

Every round (after a crash, a delivery, **R** or **N**) starts a new random route. After a crash, any key, click or tap returns to the vehicle picker.

## Assets

Every model is built from code in its own file under `src/assets/`:

| File | Contents |
|---|---|
| `geo.js` | Shared helpers: `box`, `prism`, `limb`, `Parts`, colours |
| `palettes.js` | All colour palettes (walls, roofs, trees, shirts, hair, ...) |
| `vehicles/*.js` | `car`, `van`, `bus`, `truck`, `auto`, `bike` shapes |
| `pedestrian.js` | Pedestrian body parts |
| `tree.js`, `pole.js` | Tree, bush and electricity pole |
| `building.js` | Facades: windows, balconies, shopfronts, rooftop clutter |

The vehicle catalogue (sizes, mass, power, which shape each uses) is in `src/vehicles.js`.
Run `npm run dev` and open `/preview.html` to look at any asset on its own (drag to orbit).

## Data

Map data © OpenStreetMap contributors (ODbL).

## Graphics

PBR materials with clear-coat car paint, procedural grain/grime on buildings, roads and ground (`weather()` in `src/graphics.js`), a sky environment map for reflections, ACES tone mapping, soft shadows and bloom. The **HIGH/MEDIUM/LOW** button at the top cycles quality (saved in the browser; mobile defaults to LOW).

## Street details
Facades include iron grilles, arched gates, balconies with corrugated awnings, flex boards and exterior stairs (`src/assets/building.js`). Side streets are concrete with a tiled pavement strip; roads have potholes and patches. Poles carry street-light arms and meter boxes, some trees are coconut palms, and some bikes carry 2 or 3 riders.
