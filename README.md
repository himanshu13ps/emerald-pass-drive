# Emerald Pass

A 2 km golden-hour drive over an original green mountain pass, in the browser.
The road starts in a valley meadow, climbs through forest, runs along a mountain
lake, then takes three hairpins up to an open alpine crest.

Built with [Three.js](https://threejs.org) and [Rapier](https://rapier.rs).
The road, terrain and all code are original to this project.

## Play

The latest build is published to GitHub Pages from `main`.

| Key | Action |
| --- | --- |
| W / ↑ | Throttle |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Handbrake |
| R | Reset to the road |
| C | Change camera |
| P | Autopilot on or off |
| H | Hide the HUD |

A gamepad also works: left stick steers, right trigger accelerates, left trigger brakes.

## Develop

```sh
npm install
npm run dev       # local server with hot reload
npm test          # drives the whole road with an autopilot in Node
npm run build     # static site in dist/
```

URL options for testing: `?at=<metres>` starts further along the road,
`?quality=low|medium|high` picks a preset (medium by default; resolution also scales down by itself when fps drops), `?autopilot` drives by itself, `?lite` is the same as `quality=low`.

## How it works

- `src/world/road.ts` defines the road as plan-view control points and a height
  profile, resampled every metre.
- `src/world/terrain.ts` builds the valley, mountains and lake basin from noise,
  then carves the road bed into the ground.
- `src/physics/` runs a Rapier ray-cast vehicle with our own engine, gearbox and
  driving assists ("sim-lite" handling).
- `src/render/` builds the meshes, sky and lighting.
