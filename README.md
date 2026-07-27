# GARGANTUA — Schwarzschild Black Hole Raytracer

A full-screen interactive Schwarzschild black hole rendered by a real-time
fragment shader. Every pixel advances a null ray through curved spacetime; the
event horizon, disk images, photon-ring structure, gravitational lensing, and
multiple disk crossings are produced by the geodesic integrator.

The actual application is a build-free native HTML/CSS/JavaScript project under
`public/gargantua/`. Three.js, OrbitControls, and the atmospheric audio loop are
vendored locally.

## Run the build-free static version

```bash
npm run serve:static
```

Open:

```text
http://localhost:8080/gargantua/
```

Any static server can serve `public/`; no compilation step is required for the
raytracer.

## Run the hosted development shell

```bash
npm install
npm run dev
```

Open `http://localhost:3000/`. The root route redirects to the same native
static application.

## Controls

- Drag: orbit the observer
- Scroll/pinch: change observer distance
- `Space`: cinematic camera loop
- `V`: cycle four view presets
- `Q`: cycle Standard / High / Cinematic quality
- `P`: open the 21-parameter panel
- `0`–`9`: switch debug views
- `M`: toggle the local atmospheric audio loop
- `S`: save a PNG frame
- `F`: fullscreen
- `R`: reset defaults
- `H`: keyboard guide

## Screenshot automation

Use the static URL with query parameters:

```text
/gargantua/?shot=1&view=horizon&quality=high&debug=0&time=12&ui=0
```

Supported parameters:

- `shot=1`: deterministic capture mode
- `view=approach|grazing|polar|horizon`
- `quality=standard|high|cinematic`
- `debug=0..9`
- `time=<seconds>`: freeze procedural animation time
- `ui=0`: hide the HUD

The page sets `html[data-ready="true"]` and dispatches `gargantua-ready` after a
stable frame. `window.__GARGANTUA__` exposes `setView`, `setQuality`, `setDebug`,
`setParam`, `getState`, `render`, and `capture`.

## Rendering pipeline

- Full-screen fragment shader with semi-implicit Schwarzschild null-geodesic
  integration, adaptive affine steps, `r=2M` capture, and repeated disk-plane
  intersections
- Procedural temperature, Keplerian flow, turbulence, Doppler beaming, and
  gravitational redshift
- Procedural stars and Milky Way evaluated along the escaped lensed ray
- Half-float HDR target, luminance extraction, separable bloom, ACES tone map,
  vignette, film grain, and radial chromatic aberration
- Retina-aware quality profiles, mobile defaults, persistent preferences, and
  WebGL context-loss recovery

## Verification

```bash
npm test
```

This builds the hosted shell and checks local-vendor completeness, audio
integrity, the geodesic shader, all 21 parameters, four views, ten debug modes,
quality profiles, persistence, recovery, and screenshot automation contracts.
