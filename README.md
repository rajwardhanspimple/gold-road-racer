# Gold Road: Drowned City Grand Prix

A browser arcade racer in a flooded, overgrown megacity, built with Three.js, React and Vite.
It grew out of [gold-road-racer](https://github.com/rajwardhanspimple/gold-road-racer), cloned untouched into `./gold-road-racer`.

## Run

```bash
npm install
npm run dev      # develop
npm run build    # single self-contained dist/index.html
```

## Play

| | Keyboard | Gamepad |
|---|---|---|
| Accelerate / brake | W S / arrows | RT / LT |
| Steer | A D / arrows | left stick |
| Drift (release for turbo) | Space | X / B |
| Nitro | Shift | RB / LB |
| Look back | B | right stick click |
| Camera / reset / pause | C / R / P | Back / Y / Start |
| Mute / quality / restart | M / Q / Backspace | |

Touch devices get on-screen controls with automatic throttle.

Modes: **Grand Prix** (seven rivals, three difficulties), **Time Trial** (ghost and medal laps), **Drift Attack** (90 seconds).
Medals earn stars that unlock paint colours.

## Layout

- `src/game/world/` scenery, track and car art, ported from the original by `scripts/port-world.cjs`
- `src/game/` physics, rivals, items, camera, effects, audio, race director (`engine.ts`)
- `src/ui/` menus and HUD
