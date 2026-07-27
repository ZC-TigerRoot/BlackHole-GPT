import * as THREE from "./vendor/three.module.js";
import { OrbitControls } from "./vendor/OrbitControls.js";

const canvas = document.querySelector("#spacetime");
const bootScreen = document.querySelector("#boot-screen");
const bootMessage = document.querySelector("#boot-message");
const contextOverlay = document.querySelector("#context-overlay");
const toastElement = document.querySelector("#toast");
const url = new URL(window.location.href);
const shotMode = url.searchParams.get("shot") === "1";
const fixedShotTime = Number(url.searchParams.get("time") || 16.4);
const STATE_KEY = "gargantua-schwarzschild-v3";

const parameterDefinitions = [
  { id: "mass", label: "BLACK HOLE MASS", group: "SPACETIME", min: 0.72, max: 1.35, step: 0.01, value: 1.0, unit: "M" },
  { id: "lens", label: "CURVATURE STRENGTH", group: "SPACETIME", min: 0.72, max: 1.3, step: 0.01, value: 1.0, unit: "×" },
  { id: "fov", label: "OBSERVER FOV", group: "OBSERVER", min: 28, max: 68, step: 1, value: 37, unit: "°" },
  { id: "exposure", label: "EXPOSURE", group: "OBSERVER", min: 0.55, max: 1.85, step: 0.01, value: 1.05, unit: "EV" },
  { id: "diskInner", label: "INNER RADIUS", group: "ACCRETION DISK", min: 2.15, max: 6.2, step: 0.05, value: 3.05, unit: "M" },
  { id: "diskOuter", label: "OUTER RADIUS", group: "ACCRETION DISK", min: 8, max: 18, step: 0.1, value: 11.8, unit: "M" },
  { id: "diskTemp", label: "PEAK TEMPERATURE", group: "ACCRETION DISK", min: 4500, max: 18000, step: 100, value: 12800, unit: "K" },
  { id: "diskDensity", label: "OPTICAL DENSITY", group: "ACCRETION DISK", min: 0.2, max: 1.7, step: 0.01, value: 0.88, unit: "" },
  { id: "turbulence", label: "TURBULENCE", group: "ACCRETION DISK", min: 0, max: 2, step: 0.01, value: 0.82, unit: "" },
  { id: "diskThickness", label: "DISK SCALE HEIGHT", group: "ACCRETION DISK", min: 0.02, max: 0.55, step: 0.01, value: 0.16, unit: "M" },
  { id: "diskSpin", label: "KEPLERIAN FLOW", group: "ACCRETION DISK", min: 0, max: 1.35, step: 0.01, value: 1.0, unit: "×" },
  { id: "doppler", label: "DOPPLER BOOST", group: "RELATIVISTIC OPTICS", min: 0, max: 1.4, step: 0.01, value: 1.0, unit: "×" },
  { id: "redshift", label: "GRAVITATIONAL REDSHIFT", group: "RELATIVISTIC OPTICS", min: 0, max: 1.3, step: 0.01, value: 1.0, unit: "×" },
  { id: "steps", label: "INTEGRATION STEPS", group: "INTEGRATOR", min: 64, max: 240, step: 1, value: 144, unit: "" },
  { id: "stepSize", label: "AFFINE STEP SIZE", group: "INTEGRATOR", min: 0.035, max: 0.16, step: 0.001, value: 0.085, unit: "M" },
  { id: "bloomStrength", label: "HDR BLOOM", group: "OPTICAL PIPELINE", min: 0, max: 2.2, step: 0.01, value: 1.12, unit: "" },
  { id: "bloomRadius", label: "BLOOM RADIUS", group: "OPTICAL PIPELINE", min: 0.4, max: 3.4, step: 0.05, value: 1.55, unit: "px" },
  { id: "bloomThreshold", label: "BLOOM THRESHOLD", group: "OPTICAL PIPELINE", min: 0.25, max: 2.5, step: 0.01, value: 0.82, unit: "cd" },
  { id: "starDensity", label: "STAR DENSITY", group: "DEEP SKY", min: 0.15, max: 2.1, step: 0.01, value: 1.0, unit: "×" },
  { id: "galaxy", label: "MILKY WAY LUMINANCE", group: "DEEP SKY", min: 0, max: 2.2, step: 0.01, value: 0.74, unit: "" },
  { id: "grain", label: "FILM GRAIN", group: "OPTICAL PIPELINE", min: 0, max: 0.11, step: 0.001, value: 0.028, unit: "" },
];

const defaults = Object.fromEntries(parameterDefinitions.map((parameter) => [parameter.id, parameter.value]));
let restored = {};
try {
  restored = JSON.parse(localStorage.getItem(STATE_KEY) || "{}");
} catch {
  restored = {};
}

const state = {
  parameters: { ...defaults, ...(restored.parameters || {}) },
  quality: restored.quality || (matchMedia("(max-width: 760px)").matches ? "standard" : "high"),
  view: restored.view || "approach",
  debug: 0,
  cinematic: !matchMedia("(prefers-reduced-motion: reduce)").matches,
};

const qualityProfiles = {
  standard: { dpr: 1, maxSteps: 104, bloomPasses: 2, label: "STANDARD" },
  high: { dpr: 1.5, maxSteps: 168, bloomPasses: 3, label: "HIGH" },
  cinematic: { dpr: 2, maxSteps: 240, bloomPasses: 5, label: "CINEMATIC" },
};

const viewPresets = {
  approach: { position: [15.3, 1.95, 10.1], fov: 37 },
  grazing: { position: [15.8, 0.42, 5.4], fov: 34 },
  polar: { position: [0.01, 18.5, 0.01], fov: 47 },
  horizon: { position: [7.4, 1.6, 4.8], fov: 51 },
};

const fullScreenVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const raytraceFragment = `
  precision highp float;
  varying vec2 vUv;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform vec3 uCameraPosition;
  uniform vec3 uCameraForward;
  uniform vec3 uCameraRight;
  uniform vec3 uCameraUp;
  uniform float uTanHalfFov;
  uniform float uMass;
  uniform float uLens;
  uniform float uDiskInner;
  uniform float uDiskOuter;
  uniform float uDiskTemp;
  uniform float uDiskDensity;
  uniform float uTurbulence;
  uniform float uDiskThickness;
  uniform float uDiskSpin;
  uniform float uDoppler;
  uniform float uRedshift;
  uniform float uStepSize;
  uniform float uStarDensity;
  uniform float uGalaxy;
  uniform int uSteps;
  uniform int uDebug;

  #define MAX_STEPS 240
  #define PI 3.14159265359

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float value = 0.0;
    float amplitude = 0.55;
    for (int octave = 0; octave < 4; octave++) {
      value += amplitude * noise3(p);
      p = p * 2.03 + vec3(17.1, 7.7, 13.4);
      amplitude *= 0.48;
    }
    return value;
  }

  vec3 blackbody(float kelvin) {
    float t = clamp((kelvin - 1800.0) / 14500.0, 0.0, 1.0);
    vec3 ember = vec3(1.0, 0.075, 0.008);
    vec3 gold = vec3(1.0, 0.42, 0.055);
    vec3 whiteHot = vec3(1.0, 0.9, 0.68);
    vec3 blueWhite = vec3(0.72, 0.86, 1.0);
    vec3 warm = mix(ember, gold, smoothstep(0.0, 0.42, t));
    vec3 hot = mix(whiteHot, blueWhite, smoothstep(0.76, 1.0, t));
    return mix(warm, hot, smoothstep(0.35, 0.82, t));
  }

  vec3 deepSky(vec3 direction) {
    vec3 d = normalize(direction);
    vec2 spherical = vec2(
      atan(d.z, d.x) / (2.0 * PI) + 0.5,
      asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5
    );

    vec2 starGrid = vec2(1450.0, 725.0);
    vec2 cell = floor(spherical * starGrid);
    vec2 local = fract(spherical * starGrid) - 0.5;
    local.x *= 2.0;
    float seed = hash12(cell);
    float starGate = smoothstep(0.99955 - uStarDensity * 0.00038, 0.99998, seed);
    vec2 jitter = vec2(hash12(cell + 7.1), hash12(cell + 19.7)) - 0.5;
    float starCore = exp(-dot(local - jitter * 0.62, local - jitter * 0.62) * 420.0);
    float star = starGate * starCore * (1.0 + 5.5 * pow(seed, 20.0));
    vec3 starTint = mix(vec3(1.0, 0.61, 0.34), vec3(0.62, 0.78, 1.0), hash12(cell + 3.4));

    vec3 galaxyNormal = normalize(vec3(0.24, 0.91, -0.34));
    float latitude = abs(dot(d, galaxyNormal));
    float laneNoise = fbm(d * 5.2 + vec3(0.0, 0.0, 4.0));
    float fineNoise = fbm(d * 18.0);
    float band = exp(-latitude * (10.0 + laneNoise * 17.0));
    float dust = smoothstep(0.3, 0.78, laneNoise + fineNoise * 0.26);
    float core = pow(max(0.0, dot(d, normalize(vec3(-0.77, 0.11, 0.63)))), 12.0);
    vec3 galaxyColor = mix(vec3(0.025, 0.035, 0.075), vec3(0.31, 0.19, 0.11), dust);
    galaxyColor *= band * (0.12 + 1.42 * dust + core * 3.0) * uGalaxy;

    float nebula = pow(max(0.0, fbm(d * 3.5) - 0.53), 2.2) * 0.22;
    vec3 skyFloor = vec3(0.0015, 0.0021, 0.004) + nebula * vec3(0.12, 0.045, 0.15);
    return skyFloor + galaxyColor + star * starTint * 3.1;
  }

  vec4 diskRadiance(vec3 hit, vec3 rayDirection, float radiusM) {
    float angle = atan(hit.z, hit.x);
    float radial01 = clamp((radiusM - uDiskInner) / max(0.1, uDiskOuter - uDiskInner), 0.0, 1.0);
    float innerEdge = smoothstep(uDiskInner, uDiskInner + 0.32, radiusM);
    float outerEdge = 1.0 - smoothstep(uDiskOuter - 1.4, uDiskOuter, radiusM);
    float radialHeat = pow(max(uDiskInner / max(radiusM, uDiskInner), 0.001), 0.72);
    radialHeat *= pow(max(1.0 - sqrt(uDiskInner / max(radiusM, uDiskInner + 0.01)), 0.015), 0.22);

    vec3 flowPoint = vec3(
      hit.xz * (0.27 + uTurbulence * 0.055),
      angle * 1.7 - uTime * (0.11 + uDiskSpin * 0.13)
    );
    float turbulent = fbm(flowPoint * vec3(1.0, 1.0, 0.54));
    float filament = 0.5 + 0.5 * sin(
      angle * (10.0 + floor(radiusM * 0.42)) -
      radiusM * 2.15 +
      uTime * (0.7 + uDiskSpin * 0.8) +
      turbulent * 6.0
    );
    filament = pow(filament, 2.7);
    float clumps = mix(0.72, 1.38, turbulent) * mix(0.78, 1.42, filament * uTurbulence);

    vec3 tangent = normalize(vec3(-hit.z, 0.0, hit.x));
    float beta = min(0.64, sqrt(1.0 / max(radiusM, 2.15)) * uDiskSpin);
    float lineOfSight = dot(tangent, -rayDirection);
    float dopplerFactor = sqrt(max(0.05, 1.0 - beta * beta)) /
      max(0.18, 1.0 - beta * lineOfSight * uDoppler);
    float gravitational = sqrt(max(0.018, 1.0 - 2.0 / max(radiusM, 2.01)));
    float observedShift = dopplerFactor * mix(1.0, gravitational, clamp(uRedshift, 0.0, 1.3));

    float temperature = uDiskTemp * (0.32 + radialHeat * 0.95) * observedShift;
    vec3 emission = blackbody(temperature);
    float beaming = mix(1.0, pow(dopplerFactor, 3.0), clamp(uDoppler, 0.0, 1.4));
    float redshiftLoss = mix(1.0, gravitational * gravitational, clamp(uRedshift, 0.0, 1.0));
    float intensity = (0.12 + radialHeat * 2.5) * clumps * beaming * redshiftLoss;
    intensity *= innerEdge * outerEdge * (0.72 + (1.0 - radial01) * 0.62);

    float opacity = clamp(
      uDiskDensity * (0.15 + radialHeat * 0.48 + filament * 0.22) *
      (0.68 + uDiskThickness * 1.4),
      0.035,
      0.84
    ) * innerEdge * outerEdge;
    return vec4(emission * intensity, opacity);
  }

  void main() {
    vec2 pixel = (gl_FragCoord.xy - 0.5 * uResolution.xy) / uResolution.y;
    float aspectScale = uResolution.x / uResolution.y;
    vec3 rayDirection = normalize(
      uCameraForward +
      uCameraRight * pixel.x * 2.0 * uTanHalfFov +
      uCameraUp * pixel.y * 2.0 * uTanHalfFov
    );
    vec3 position = uCameraPosition;
    vec3 velocity = rayDirection;
    vec3 accumulated = vec3(0.0);
    float transmittance = 1.0;
    float horizon = 2.0 * uMass;
    float escapeRadius = 34.0 * uMass;
    float minRadiusM = length(position) / uMass;
    float diskHits = 0.0;
    float usedSteps = 0.0;
    float captured = 0.0;
    float escaped = 0.0;
    float lastDoppler = 1.0;
    float lastRedshift = 1.0;
    float affineDistance = 0.0;

    for (int iteration = 0; iteration < MAX_STEPS; iteration++) {
      if (iteration >= uSteps) break;
      usedSteps += 1.0;

      float radius = length(position);
      float radiusM = radius / uMass;
      minRadiusM = min(minRadiusM, radiusM);

      if (radius < horizon * 1.008) {
        captured = 1.0;
        break;
      }

      if (radius > escapeRadius && dot(position, velocity) > 0.0) {
        escaped = 1.0;
        break;
      }

      vec3 previous = position;
      vec3 angularMomentum = cross(position, velocity);
      float hSquared = dot(angularMomentum, angularMomentum);
      float affineStep = uStepSize * uMass * clamp(radiusM * 0.25, 0.42, 4.5);
      affineStep *= mix(1.0, 0.58, smoothstep(2.0, 4.0, radiusM) * (1.0 - smoothstep(4.0, 7.5, radiusM)));
      vec3 acceleration = -1.5 * uMass * uLens * hSquared * position /
        max(pow(radius, 5.0), 0.00001);

      velocity = normalize(velocity + acceleration * affineStep);
      position += velocity * affineStep;
      affineDistance += affineStep / uMass;

      if (previous.y * position.y < 0.0 && diskHits < 7.5) {
        float crossing = previous.y / (previous.y - position.y);
        vec3 hit = mix(previous, position, crossing);
        float hitRadiusM = length(hit.xz) / uMass;
        if (hitRadiusM > uDiskInner && hitRadiusM < uDiskOuter) {
          vec4 disk = diskRadiance(hit / uMass, velocity, hitRadiusM);
          accumulated += transmittance * disk.rgb * disk.a;
          transmittance *= 1.0 - disk.a * 0.73;
          diskHits += 1.0;

          vec3 tangent = normalize(vec3(-hit.z, 0.0, hit.x));
          float beta = min(0.64, sqrt(1.0 / max(hitRadiusM, 2.15)) * uDiskSpin);
          lastDoppler = sqrt(max(0.05, 1.0 - beta * beta)) /
            max(0.18, 1.0 - beta * dot(tangent, -velocity) * uDoppler);
          lastRedshift = sqrt(max(0.018, 1.0 - 2.0 / max(hitRadiusM, 2.01)));
        }
      }

      if (transmittance < 0.015 || affineDistance > 105.0) break;
    }

    vec3 background = captured > 0.5 ? vec3(0.0) : deepSky(normalize(velocity));
    vec3 color = accumulated + background * transmittance;

    float photonDwell = smoothstep(34.0, 118.0, usedSteps);
    float criticalTrace = exp(-abs(minRadiusM - 3.0) * 13.0) * photonDwell;
    criticalTrace *= 0.2 + min(1.0, diskHits) * 0.8;
    color += vec3(1.0, 0.24, 0.018) * criticalTrace * 1.05;

    if (uDebug == 1) {
      float t = usedSteps / float(MAX_STEPS);
      color = mix(vec3(0.01, 0.02, 0.08), vec3(1.0, 0.12, 0.01), smoothstep(0.1, 0.9, t));
    } else if (uDebug == 2) {
      float impact = length(cross(uCameraPosition, rayDirection)) / uMass;
      float critical = exp(-abs(impact - 5.196) * 2.6);
      color = mix(vec3(0.02, 0.04, 0.08), vec3(1.0, 0.66, 0.08), critical);
    } else if (uDebug == 3) {
      color = captured > 0.5 ? vec3(1.0, 0.08, 0.015) : vec3(0.018, 0.07, 0.13);
    } else if (uDebug == 4) {
      float h = min(diskHits / 5.0, 1.0);
      color = vec3(h, h * h * 0.45, 1.0 - h) * (0.3 + h);
    } else if (uDebug == 5) {
      color = vec3(
        smoothstep(0.7, 1.6, lastDoppler),
        exp(-abs(lastDoppler - 1.0) * 3.0),
        smoothstep(1.2, 0.55, lastDoppler)
      );
    } else if (uDebug == 6) {
      color = mix(vec3(0.3, 0.0, 0.02), vec3(0.9, 0.95, 1.0), lastRedshift);
    } else if (uDebug == 7) {
      color = captured > 0.5 ? vec3(0.0) : deepSky(normalize(velocity));
    } else if (uDebug == 8) {
      float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = vec3(smoothstep(0.8, 1.8, luminance));
    } else if (uDebug == 9) {
      float depth = clamp(minRadiusM / 14.0, 0.0, 1.0);
      color = mix(vec3(1.0, 0.05, 0.0), vec3(0.02, 0.16, 0.38), depth);
    }

    gl_FragColor = vec4(max(color, 0.0), 1.0);
  }
`;

const brightFragment = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  void main() {
    vec3 color = texture2D(tDiffuse, vUv).rgb;
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float contribution = smoothstep(uThreshold, uThreshold + 0.8, luminance);
    gl_FragColor = vec4(color * contribution, 1.0);
  }
`;

const blurFragment = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;
  uniform vec2 uDirection;
  uniform float uRadius;
  void main() {
    vec2 offset = uTexel * uDirection * uRadius;
    vec3 color = texture2D(tDiffuse, vUv).rgb * 0.227027;
    color += texture2D(tDiffuse, vUv + offset * 1.384615).rgb * 0.316216;
    color += texture2D(tDiffuse, vUv - offset * 1.384615).rgb * 0.316216;
    color += texture2D(tDiffuse, vUv + offset * 3.230769).rgb * 0.070270;
    color += texture2D(tDiffuse, vUv - offset * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(color, 1.0);
  }
`;

const finalFragment = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform vec2 uResolution;
  uniform float uBloomStrength;
  uniform float uExposure;
  uniform float uGrain;
  uniform float uTime;

  vec3 aces(vec3 value) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((value * (a * value + b)) / (value * (c * value + d) + e), 0.0, 1.0);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float radial = dot(centered, centered);
    vec2 aberration = centered * (0.0014 + radial * 0.0042);
    float red = texture2D(tScene, vUv + aberration).r;
    float green = texture2D(tScene, vUv).g;
    float blue = texture2D(tScene, vUv - aberration).b;
    vec3 hdr = vec3(red, green, blue);
    hdr += texture2D(tBloom, vUv).rgb * uBloomStrength;
    hdr *= uExposure;
    vec3 color = aces(hdr);
    color = pow(color, vec3(1.0 / 2.2));
    float vignette = smoothstep(0.86, 0.18, radial);
    color *= mix(0.42, 1.0, vignette);
    float grain = hash(gl_FragCoord.xy + fract(uTime) * 913.7) - 0.5;
    color += grain * uGrain * (0.35 + 0.65 * (1.0 - dot(color, vec3(0.333))));
    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

let renderer;
let hdrTarget;
let bloomTargetA;
let bloomTargetB;
let rayMaterial;
let brightMaterial;
let blurMaterial;
let finalMaterial;
let simCamera;
let controls;
let renderSize;
let bloomPasses = qualityProfiles[state.quality].bloomPasses;
let running = true;
let frameCount = 0;
let frameStart = performance.now();
let cinematicPhase = 0.61;
let lastUserMotion = performance.now();
let toastTimer;
let observerRadius = 12;
let observerInclination = 74;
let observerAzimuth = 0;

function createRenderScene(material, geometry, camera) {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { scene, camera };
}

function hasWebGL() {
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") || probe.getContext("webgl"));
  } catch {
    return false;
  }
}

function showFatal(message) {
  bootMessage.textContent = message;
  document.querySelector(".boot-screen p").textContent = "RENDERER UNAVAILABLE";
  document.querySelector(".boot-progress").style.display = "none";
  document.querySelector("#render-status").textContent = "OFFLINE";
}

if (!hasWebGL()) {
  showFatal("A WebGL-capable browser or GPU is required.");
  throw new Error("WebGL is unavailable");
}

function makeRenderTarget(width, height, type = THREE.HalfFloatType) {
  return new THREE.WebGLRenderTarget(width, height, {
    type,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
}

function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({
      parameters: state.parameters,
      quality: state.quality,
      view: state.view,
    }));
  } catch {
    // Local persistence is optional.
  }
}

function toast(message) {
  clearTimeout(toastTimer);
  toastElement.textContent = message;
  toastElement.classList.add("show");
  toastTimer = setTimeout(() => toastElement.classList.remove("show"), 1700);
}

function renderParameterControls() {
  const list = document.querySelector("#parameter-list");
  const groups = [...new Set(parameterDefinitions.map((parameter) => parameter.group))];
  for (const groupName of groups) {
    const group = document.createElement("section");
    group.className = "parameter-group";
    const title = document.createElement("h3");
    title.textContent = groupName;
    group.append(title);

    for (const definition of parameterDefinitions.filter((parameter) => parameter.group === groupName)) {
      const wrapper = document.createElement("div");
      wrapper.className = "parameter";
      const meta = document.createElement("div");
      meta.className = "parameter-meta";
      const label = document.createElement("label");
      label.htmlFor = `param-${definition.id}`;
      label.textContent = definition.label;
      const output = document.createElement("output");
      output.htmlFor = `param-${definition.id}`;
      output.dataset.output = definition.id;
      meta.append(label, output);

      const input = document.createElement("input");
      input.type = "range";
      input.id = `param-${definition.id}`;
      input.min = String(definition.min);
      input.max = String(definition.max);
      input.step = String(definition.step);
      input.value = String(state.parameters[definition.id]);
      input.dataset.param = definition.id;
      input.setAttribute("aria-label", definition.label);
      wrapper.append(meta, input);
      group.append(wrapper);
      updateParameterDisplay(definition.id, input);
    }
    list.append(group);
  }
}

function formatParameter(definition, value) {
  let digits = 0;
  if (definition.step < 0.01) digits = 3;
  else if (definition.step < 1) digits = 2;
  const formatted = Number(value).toFixed(digits);
  return `${formatted}<em>${definition.unit}</em>`;
}

function updateParameterDisplay(id, input) {
  const definition = parameterDefinitions.find((parameter) => parameter.id === id);
  const output = document.querySelector(`[data-output="${id}"]`);
  if (output) output.innerHTML = formatParameter(definition, state.parameters[id]);
  if (input) {
    const fill = ((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100;
    input.style.setProperty("--fill", `${fill}%`);
  }
}

function initializeRenderer() {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
    failIfMajorPerformanceCaveat: false,
  });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 1);

  simCamera = new THREE.PerspectiveCamera(state.parameters.fov, innerWidth / innerHeight, 0.05, 120);
  controls = new OrbitControls(simCamera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.enablePan = false;
  controls.minDistance = 5.1;
  controls.maxDistance = 24;
  controls.rotateSpeed = 0.45;
  controls.zoomSpeed = 0.62;
  controls.target.set(0, 0, 0);

  controls.addEventListener("start", () => {
    state.cinematic = false;
    lastUserMotion = performance.now();
    updateCinemaUI();
  });
  controls.addEventListener("change", updateTelemetry);

  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneGeometry(2, 2);
  renderSize = new THREE.Vector2();

  rayMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uCameraPosition: { value: new THREE.Vector3() },
      uCameraForward: { value: new THREE.Vector3(0, 0, -1) },
      uCameraRight: { value: new THREE.Vector3(1, 0, 0) },
      uCameraUp: { value: new THREE.Vector3(0, 1, 0) },
      uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(state.parameters.fov * 0.5)) },
      uMass: { value: state.parameters.mass },
      uLens: { value: state.parameters.lens },
      uDiskInner: { value: state.parameters.diskInner },
      uDiskOuter: { value: state.parameters.diskOuter },
      uDiskTemp: { value: state.parameters.diskTemp },
      uDiskDensity: { value: state.parameters.diskDensity },
      uTurbulence: { value: state.parameters.turbulence },
      uDiskThickness: { value: state.parameters.diskThickness },
      uDiskSpin: { value: state.parameters.diskSpin },
      uDoppler: { value: state.parameters.doppler },
      uRedshift: { value: state.parameters.redshift },
      uStepSize: { value: state.parameters.stepSize },
      uStarDensity: { value: state.parameters.starDensity },
      uGalaxy: { value: state.parameters.galaxy },
      uSteps: { value: state.parameters.steps },
      uDebug: { value: state.debug },
    },
    vertexShader: fullScreenVertex,
    fragmentShader: raytraceFragment,
    depthTest: false,
    depthWrite: false,
  });

  brightMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uThreshold: { value: state.parameters.bloomThreshold },
    },
    vertexShader: fullScreenVertex,
    fragmentShader: brightFragment,
    depthTest: false,
    depthWrite: false,
  });

  blurMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2(1, 1) },
      uDirection: { value: new THREE.Vector2(1, 0) },
      uRadius: { value: state.parameters.bloomRadius },
    },
    vertexShader: fullScreenVertex,
    fragmentShader: blurFragment,
    depthTest: false,
    depthWrite: false,
  });

  finalMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uBloomStrength: { value: state.parameters.bloomStrength },
      uExposure: { value: state.parameters.exposure },
      uGrain: { value: state.parameters.grain },
      uTime: { value: 0 },
    },
    vertexShader: fullScreenVertex,
    fragmentShader: finalFragment,
    depthTest: false,
    depthWrite: false,
  });

  const rayPass = createRenderScene(rayMaterial, geometry, quadCamera);
  const brightPass = createRenderScene(brightMaterial, geometry, quadCamera);
  const blurPass = createRenderScene(blurMaterial, geometry, quadCamera);
  const finalPass = createRenderScene(finalMaterial, geometry, quadCamera);
  window.__renderPasses = { rayPass, brightPass, blurPass, finalPass };

  applyQuality(state.quality, false);
  applyView(state.view, false);
  resize();
}

function updateUniforms() {
  const p = state.parameters;
  const profile = qualityProfiles[state.quality];
  rayMaterial.uniforms.uMass.value = p.mass;
  rayMaterial.uniforms.uLens.value = p.lens;
  rayMaterial.uniforms.uDiskInner.value = Math.min(p.diskInner, p.diskOuter - 0.5);
  rayMaterial.uniforms.uDiskOuter.value = Math.max(p.diskOuter, p.diskInner + 0.5);
  rayMaterial.uniforms.uDiskTemp.value = p.diskTemp;
  rayMaterial.uniforms.uDiskDensity.value = p.diskDensity;
  rayMaterial.uniforms.uTurbulence.value = p.turbulence;
  rayMaterial.uniforms.uDiskThickness.value = p.diskThickness;
  rayMaterial.uniforms.uDiskSpin.value = p.diskSpin;
  rayMaterial.uniforms.uDoppler.value = p.doppler;
  rayMaterial.uniforms.uRedshift.value = p.redshift;
  rayMaterial.uniforms.uStepSize.value = p.stepSize;
  rayMaterial.uniforms.uStarDensity.value = p.starDensity;
  rayMaterial.uniforms.uGalaxy.value = p.galaxy;
  rayMaterial.uniforms.uSteps.value = Math.min(Math.round(p.steps), profile.maxSteps);
  rayMaterial.uniforms.uDebug.value = state.debug;
  rayMaterial.uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(p.fov * 0.5));
  brightMaterial.uniforms.uThreshold.value = p.bloomThreshold;
  blurMaterial.uniforms.uRadius.value = p.bloomRadius;
  finalMaterial.uniforms.uBloomStrength.value = p.bloomStrength;
  finalMaterial.uniforms.uExposure.value = p.exposure;
  finalMaterial.uniforms.uGrain.value = p.grain;
  document.querySelector("#step-readout").textContent = `${rayMaterial.uniforms.uSteps.value} STEPS`;
}

function applyQuality(quality, notify = true) {
  if (!qualityProfiles[quality]) return;
  state.quality = quality;
  const profile = qualityProfiles[quality];
  const deviceDpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(Math.min(deviceDpr, profile.dpr));
  bloomPasses = profile.bloomPasses;
  document.querySelectorAll("[data-quality]").forEach((button) => {
    button.classList.toggle("active", button.dataset.quality === quality);
  });
  resize();
  updateUniforms();
  saveState();
  if (notify) toast(`${profile.label} QUALITY · ${Math.min(deviceDpr, profile.dpr).toFixed(1)}× DPR`);
}

function applyView(name, notify = true) {
  const preset = viewPresets[name];
  if (!preset) return;
  state.view = name;
  state.cinematic = false;
  simCamera.position.fromArray(preset.position);
  controls.target.set(0, 0, 0);
  controls.update();
  cinematicPhase = Math.atan2(simCamera.position.z, simCamera.position.x);
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === name);
  });
  updateCinemaUI();
  updateTelemetry();
  saveState();
  if (notify) toast(`OBSERVER PRESET · ${name.toUpperCase()}`);
}

function updateCinemaUI() {
  const toggle = document.querySelector("#cinema-toggle");
  toggle.classList.toggle("active", state.cinematic);
  document.querySelector("#cinema-status").textContent = state.cinematic ? "CINEMATIC LOOP" : "MANUAL ORBIT";
}

function toggleCinema() {
  state.cinematic = !state.cinematic;
  if (state.cinematic) {
    cinematicPhase = Math.atan2(simCamera.position.z, simCamera.position.x);
    toast("CINEMATIC CAMERA RESUMED");
  } else {
    toast("MANUAL ORBIT ENABLED");
  }
  updateCinemaUI();
}

function updateTelemetry() {
  const position = simCamera.position;
  observerRadius = position.length();
  observerInclination = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(position.y / observerRadius, -1, 1)));
  observerAzimuth = THREE.MathUtils.radToDeg(Math.atan2(position.z, position.x));
  document.querySelector("#observer-distance").innerHTML = `${observerRadius.toFixed(2)} <em>M</em>`;
  document.querySelector("#observer-inclination").textContent =
    `θ ${observerInclination.toFixed(1)}° / φ ${observerAzimuth.toFixed(1)}°`;
}

function resize() {
  if (!renderer) return;
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.getDrawingBufferSize(renderSize);
  const targetType = renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const bloomWidth = Math.max(1, Math.floor(renderSize.x * 0.5));
  const bloomHeight = Math.max(1, Math.floor(renderSize.y * 0.5));

  if (!hdrTarget) {
    hdrTarget = makeRenderTarget(renderSize.x, renderSize.y, targetType);
    bloomTargetA = makeRenderTarget(bloomWidth, bloomHeight, targetType);
    bloomTargetB = makeRenderTarget(bloomWidth, bloomHeight, targetType);
  } else {
    hdrTarget.setSize(renderSize.x, renderSize.y);
    bloomTargetA.setSize(bloomWidth, bloomHeight);
    bloomTargetB.setSize(bloomWidth, bloomHeight);
  }

  simCamera.aspect = innerWidth / innerHeight;
  simCamera.updateProjectionMatrix();
  rayMaterial.uniforms.uResolution.value.copy(renderSize);
  finalMaterial.uniforms.uResolution.value.copy(renderSize);
  blurMaterial.uniforms.uTexel.value.set(1 / bloomWidth, 1 / bloomHeight);
}

function updateCamera(time) {
  if (state.cinematic && !shotMode) {
    cinematicPhase += 0.000055 * Math.min(40, time.deltaMs);
    const radius = 17.2 + Math.sin(time.elapsed * 0.071) * 1.4;
    const vertical = 3.1 + Math.sin(time.elapsed * 0.047) * 2.05;
    simCamera.position.set(
      Math.cos(cinematicPhase) * radius,
      vertical,
      Math.sin(cinematicPhase) * radius
    );
    controls.target.y = Math.sin(time.elapsed * 0.043) * 0.22;
  } else if (shotMode) {
    const preset = viewPresets[state.view] || viewPresets.approach;
    simCamera.position.fromArray(preset.position);
    controls.target.set(0, 0, 0);
  }
  controls.update();
  simCamera.updateMatrixWorld();

  const forward = new THREE.Vector3();
  simCamera.getWorldDirection(forward);
  const right = new THREE.Vector3().setFromMatrixColumn(simCamera.matrixWorld, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(simCamera.matrixWorld, 1).normalize();
  rayMaterial.uniforms.uCameraPosition.value.copy(simCamera.position);
  rayMaterial.uniforms.uCameraForward.value.copy(forward);
  rayMaterial.uniforms.uCameraRight.value.copy(right);
  rayMaterial.uniforms.uCameraUp.value.copy(up);
}

function renderFrame(timeSeconds, deltaMs) {
  const elapsed = shotMode ? fixedShotTime : timeSeconds;
  updateCamera({ elapsed, deltaMs });
  updateUniforms();
  rayMaterial.uniforms.uTime.value = elapsed;
  finalMaterial.uniforms.uTime.value = elapsed;

  const { rayPass, brightPass, blurPass, finalPass } = window.__renderPasses;
  renderer.setRenderTarget(hdrTarget);
  renderer.render(rayPass.scene, rayPass.camera);

  brightMaterial.uniforms.tDiffuse.value = hdrTarget.texture;
  renderer.setRenderTarget(bloomTargetA);
  renderer.render(brightPass.scene, brightPass.camera);

  let source = bloomTargetA;
  let destination = bloomTargetB;
  for (let pass = 0; pass < bloomPasses; pass += 1) {
    blurMaterial.uniforms.tDiffuse.value = source.texture;
    blurMaterial.uniforms.uDirection.value.set(pass % 2 === 0 ? 1 : 0, pass % 2 === 0 ? 0 : 1);
    renderer.setRenderTarget(destination);
    renderer.render(blurPass.scene, blurPass.camera);
    const swap = source;
    source = destination;
    destination = swap;
  }

  finalMaterial.uniforms.tScene.value = hdrTarget.texture;
  finalMaterial.uniforms.tBloom.value = source.texture;
  renderer.setRenderTarget(null);
  renderer.render(finalPass.scene, finalPass.camera);
}

let previousFrame = performance.now();
function animate(now) {
  if (!running) return;
  const delta = now - previousFrame;
  previousFrame = now;
  renderFrame(now * 0.001, delta);
  frameCount += 1;

  if (now - frameStart > 700) {
    const fps = Math.round((frameCount * 1000) / (now - frameStart));
    document.querySelector("#fps-readout").textContent = `${fps} FPS`;
    frameCount = 0;
    frameStart = now;
  }

  requestAnimationFrame(animate);
}

function setParameter(id, value, persist = true) {
  const definition = parameterDefinitions.find((parameter) => parameter.id === id);
  if (!definition) return false;
  const clamped = THREE.MathUtils.clamp(Number(value), definition.min, definition.max);
  state.parameters[id] = clamped;
  const input = document.querySelector(`[data-param="${id}"]`);
  if (input) input.value = String(clamped);
  updateParameterDisplay(id, input);
  updateUniforms();
  if (id === "fov") {
    simCamera.fov = clamped;
    simCamera.updateProjectionMatrix();
  }
  if (persist) saveState();
  return true;
}

function resetParameters() {
  state.parameters = { ...defaults };
  for (const definition of parameterDefinitions) {
    setParameter(definition.id, definition.value, false);
  }
  state.debug = 0;
  document.querySelector("#debug-mode").value = "0";
  applyQuality(matchMedia("(max-width: 760px)").matches ? "standard" : "high", false);
  applyView("approach", false);
  state.cinematic = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  updateCinemaUI();
  saveState();
  toast("SIMULATION DEFAULTS RESTORED");
}

function setDebugMode(mode, notify = true) {
  state.debug = THREE.MathUtils.clamp(Math.round(Number(mode)), 0, 9);
  document.querySelector("#debug-mode").value = String(state.debug);
  rayMaterial.uniforms.uDebug.value = state.debug;
  if (notify) toast(state.debug === 0 ? "BEAUTY VIEW" : `DEBUG VIEW ${state.debug}`);
}

function setPanel(open) {
  const panel = document.querySelector("#parameter-panel");
  const button = document.querySelector("#panel-toggle");
  panel.classList.toggle("open", open);
  panel.setAttribute("aria-hidden", String(!open));
  button.setAttribute("aria-expanded", String(open));
}

function setHelp(open) {
  const modal = document.querySelector("#help-modal");
  modal.classList.toggle("open", open);
  modal.setAttribute("aria-hidden", String(!open));
}

async function toggleMusic() {
  const audio = document.querySelector("#ambience");
  const button = document.querySelector("#music-toggle");
  if (audio.paused) {
    audio.volume = 0;
    try {
      await audio.play();
      button.classList.add("active");
      const fade = setInterval(() => {
        audio.volume = Math.min(0.32, audio.volume + 0.025);
        if (audio.volume >= 0.32) clearInterval(fade);
      }, 60);
      toast("ATMOSPHERIC DRONE · ON");
    } catch {
      toast("AUDIO PLAYBACK REQUIRES A TAP");
    }
  } else {
    audio.pause();
    button.classList.remove("active");
    toast("ATMOSPHERIC DRONE · OFF");
  }
}

function capture() {
  renderFrame(shotMode ? fixedShotTime : performance.now() * 0.001, 16);
  const anchor = document.createElement("a");
  anchor.download = `gargantua-${state.view}-${Date.now()}.png`;
  anchor.href = canvas.toDataURL("image/png");
  anchor.click();
  toast("FRAME CAPTURED · PNG");
  return anchor.href;
}

function cycleView() {
  const names = Object.keys(viewPresets);
  const next = names[(names.indexOf(state.view) + 1) % names.length];
  applyView(next);
}

function cycleQuality() {
  const names = Object.keys(qualityProfiles);
  const next = names[(names.indexOf(state.quality) + 1) % names.length];
  applyQuality(next);
}

function bindInterface() {
  document.querySelector("#parameter-list").addEventListener("input", (event) => {
    const input = event.target.closest("[data-param]");
    if (input) setParameter(input.dataset.param, input.value);
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => applyView(button.dataset.view));
  });
  document.querySelectorAll("[data-quality]").forEach((button) => {
    button.addEventListener("click", () => applyQuality(button.dataset.quality));
  });
  document.querySelector("#cinema-toggle").addEventListener("click", toggleCinema);
  document.querySelector("#panel-toggle").addEventListener("click", () => setPanel(true));
  document.querySelector("#panel-close").addEventListener("click", () => setPanel(false));
  document.querySelector("#reset-button").addEventListener("click", resetParameters);
  document.querySelector("#help-toggle").addEventListener("click", () => setHelp(true));
  document.querySelector("#help-close").addEventListener("click", () => setHelp(false));
  document.querySelector("#help-modal").addEventListener("click", (event) => {
    if (event.target.id === "help-modal") setHelp(false);
  });
  document.querySelector("#debug-mode").addEventListener("change", (event) => setDebugMode(event.target.value));
  document.querySelector("#music-toggle").addEventListener("click", toggleMusic);
  document.querySelector("#capture-button").addEventListener("click", capture);
  document.querySelector("#restore-button").addEventListener("click", () => location.reload());

  addEventListener("resize", resize, { passive: true });
  addEventListener("keydown", (event) => {
    if (event.target.matches("input, select")) return;
    const key = event.key.toLowerCase();
    if (event.code === "Space") {
      event.preventDefault();
      toggleCinema();
    } else if (/^[0-9]$/.test(key)) {
      setDebugMode(Number(key));
    } else if (key === "v") cycleView();
    else if (key === "q") cycleQuality();
    else if (key === "p") setPanel(!document.querySelector("#parameter-panel").classList.contains("open"));
    else if (key === "h") setHelp(!document.querySelector("#help-modal").classList.contains("open"));
    else if (key === "m") toggleMusic();
    else if (key === "s") capture();
    else if (key === "r") resetParameters();
    else if (key === "f") document.documentElement.requestFullscreen?.();
    else if (key === "escape") {
      setPanel(false);
      setHelp(false);
    }
  });

  let idleTimer;
  const wakeInterface = () => {
    document.body.classList.remove("ui-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!document.querySelector("#parameter-panel").classList.contains("open") &&
          !document.querySelector("#help-modal").classList.contains("open")) {
        document.body.classList.add("ui-idle");
      }
    }, 12000);
  };
  addEventListener("pointermove", wakeInterface, { passive: true });
  addEventListener("pointerdown", wakeInterface, { passive: true });
  wakeInterface();

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    running = false;
    contextOverlay.classList.add("open");
    contextOverlay.setAttribute("aria-hidden", "false");
    document.querySelector("#render-status").textContent = "CONTEXT LOST";
    document.documentElement.dataset.ready = "false";
  });

  canvas.addEventListener("webglcontextrestored", () => {
    contextOverlay.classList.remove("open");
    contextOverlay.setAttribute("aria-hidden", "true");
    document.querySelector("#render-status").textContent = "RESTORED";
    running = true;
    resize();
    requestAnimationFrame(animate);
    setTimeout(() => {
      document.querySelector("#render-status").textContent = "NOMINAL";
      document.documentElement.dataset.ready = "true";
    }, 600);
  });
}

function applyUrlAutomation() {
  const requestedView = url.searchParams.get("view");
  const requestedQuality = url.searchParams.get("quality");
  const requestedDebug = url.searchParams.get("debug");
  if (viewPresets[requestedView]) applyView(requestedView, false);
  if (qualityProfiles[requestedQuality]) applyQuality(requestedQuality, false);
  if (requestedDebug !== null) setDebugMode(requestedDebug, false);
  if (url.searchParams.get("ui") === "0") document.body.classList.add("ui-hidden");
  if (shotMode) state.cinematic = false;
  updateCinemaUI();
}

function markReady() {
  renderFrame(shotMode ? fixedShotTime : performance.now() * 0.001, 16);
  requestAnimationFrame(() => {
    renderFrame(shotMode ? fixedShotTime : performance.now() * 0.001, 16);
    document.documentElement.dataset.ready = "true";
    window.__GARGANTUA__.screenshotReady = true;
    bootScreen.classList.add("done");
    dispatchEvent(new CustomEvent("gargantua-ready", {
      detail: { quality: state.quality, view: state.view, debug: state.debug },
    }));
  });
}

function initialize() {
  renderParameterControls();
  initializeRenderer();
  bindInterface();
  applyUrlAutomation();
  updateUniforms();
  updateTelemetry();

  window.__GARGANTUA__ = {
    version: "1.0.0",
    renderer: "Schwarzschild null-geodesic / RK semi-implicit",
    screenshotReady: false,
    setView: (name) => applyView(name, false),
    setQuality: (quality) => applyQuality(quality, false),
    setDebug: (mode) => setDebugMode(mode, false),
    setParam: (id, value) => setParameter(id, value),
    getState: () => JSON.parse(JSON.stringify(state)),
    capture,
    render: () => renderFrame(shotMode ? fixedShotTime : performance.now() * 0.001, 16),
  };

  markReady();
  previousFrame = performance.now();
  requestAnimationFrame(animate);
}

addEventListener("error", (event) => {
  console.error("[GARGANTUA]", event.error || event.message);
  document.querySelector("#render-status").textContent = "ERROR";
});

addEventListener("unhandledrejection", (event) => {
  console.error("[GARGANTUA]", event.reason);
  document.querySelector("#render-status").textContent = "ERROR";
});

try {
  initialize();
} catch (error) {
  console.error("[GARGANTUA] Initialization failed", error);
  showFatal("Shader initialization failed. Try updating your graphics driver.");
}
