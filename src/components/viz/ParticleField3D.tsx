import { useEffect, useRef } from "react";
import {
  clamp,
  getThemeMode,
  observeElementVisibility,
  observeResizeDeferred,
  prefersReducedMotion,
  seededRand,
  subscribeThemeMode,
  type ThemeMode,
} from "./vizUtils";

export type HeroFormation = "supercell" | "doppler" | "blizzard" | "jetstream";

export const HERO_FORMATIONS: Array<{
  id: HeroFormation;
  label: string;
  subtitle: string;
  telemetryTag: string;
}> = [
  {
    id: "supercell",
    label: "Supercell",
    subtitle: "3D Rotating Mesocyclone, Anvil Canopy & Lightning",
    telemetryTag: "58 dBZ CORE · 74 kt UPDRAFT",
  },
  {
    id: "doppler",
    label: "Doppler Radar",
    subtitle: "Polar WSR-88D PPI Scope, Hook Echo & Bow-Echo Squall",
    telemetryTag: "KFTG DENVER · 0.5° TILT · 12 RPM",
  },
  {
    id: "blizzard",
    label: "Alpine Blizzard",
    subtitle: "Front Range Lidar Ridges, Spindrift Plumes & Shear",
    telemetryTag: "11,840 FT · -9°C · 42 kt WNW",
  },
  {
    id: "jetstream",
    label: "Jet Stream",
    subtitle: "Planetary Rossby Waves & Coriolis Cyclones",
    telemetryTag: "250 hPa · 148 kt ROSSBY WAVE",
  },
];

export interface ParticleHeroStats {
  fps: number;
  particles: number;
  renderer: "WebGL2" | "Canvas2D";
  formationLabel: string;
  telemetryTag: string;
}

interface ParticleField3DProps {
  formation: HeroFormation;
  paused: boolean;
  onStats?: (stats: ParticleHeroStats) => void;
}

const HERO_PARTICLE_COUNT = 26000;

function alpineRidgeHeight(lx: number, lz: number): number {
  const mainSpine =
    Math.exp(-Math.pow((lx - 0.6 + Math.sin(lz * 0.48) * 1.05) / 1.9, 2)) * 3.15;
  const westPeak =
    Math.exp(-Math.pow((lx + 2.5 - Math.cos(lz * 0.52) * 0.7) / 1.65, 2)) * 2.2;
  const eastPeak =
    Math.exp(-Math.pow((lx - 3.6 + Math.cos(lz * 0.42) * 0.65) / 1.75, 2)) * 2.05;
  const arete =
    (1.0 - Math.abs(Math.sin(lx * 0.62 + lz * 0.34))) * 0.72 +
    (1.0 - Math.abs(Math.sin(lx * 1.18 - lz * 0.86))) * 0.25;
  const envelope = Math.exp(-Math.pow(lx / 7.2, 4)) * Math.exp(-Math.pow(lz / 4.8, 4));
  return (mainSpine + westPeak + eastPeak + arete * 0.9) * envelope - 1.35;
}

const HERO_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec4 uWeights;
  uniform float uSweepAngle;
  uniform float uLightning;
  uniform float uLightMode;
  uniform vec3 uPointer;
  uniform float uPointerActive;
  uniform vec3 uPulseOrigin;
  uniform float uPulseAge;

  attribute vec3 aPosSupercell;
  attribute vec3 aPosDoppler;
  attribute vec3 aPosBlizzard;
  attribute vec3 aPosJet;
  attribute vec4 aReflectivity4;
  attribute vec4 aBehavior4;
  attribute float aSeed;

  varying float vReflectivity;
  varying float vRadarPing;
  varying float vScopeMix;
  varying float vLightningGlow;
  varying float vDepth;
  varying float vSeed;
  varying float vAlphaFade;

  void main() {
    vec3 pSuper = aPosSupercell;
    vec3 pDopp = aPosDoppler;
    vec3 pBlizz = aPosBlizzard;
    vec3 pJet = aPosJet;

    float roleFade = 1.0;
    float sizeScale = 1.0;

    // 1. Continuous cyclonic rotation for Supercell funnel & anvil
    if (uWeights.x > 0.02) {
      vec2 rel = pSuper.xz - vec2(1.6, 0.0);
      float r = length(rel);
      float angularVel = (0.35 + 1.4 / (0.6 + r * 0.45)) * uTime;
      float cs = cos(angularVel);
      float sn = sin(angularVel);
      pSuper.xz = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs) + vec2(1.6, 0.0);
      pSuper.y += sin(uTime * 1.4 + aSeed * 6.283) * 0.14 * uWeights.x;
    }

    // 2. Alpine Blizzard: ordered ridge contours + laminar spindrift plumes + fine coherent flurries
    if (uWeights.z > 0.02) {
      float behZ = aBehavior4.z;
      if (behZ > 0.25 && behZ < 0.75) {
        // Orographic spindrift streaming WNW -> ESE off mountain crests with smooth fade
        float flowT = fract(aSeed * 1.37 + uTime * (0.18 + 0.08 * sin(aSeed * 19.0)));
        pBlizz.x += flowT * 5.6;
        pBlizz.y += sin(flowT * 3.14159265) * 0.72 - flowT * 0.28;
        pBlizz.z += flowT * 0.75 + sin(flowT * 6.28318 + aSeed * 10.0) * 0.25;
        float fade = 0.25 + 0.75 * sin(flowT * 3.14159265);
        roleFade = mix(roleFade, fade, uWeights.z);
        sizeScale = mix(sizeScale, 0.98, uWeights.z);
      } else if (behZ >= 0.75) {
        // Delicate diagonal snow flurries with smooth spawn/dissolve
        float fallT = fract(aSeed * 2.13 + uTime * (0.12 + aSeed * 0.06));
        pBlizz.x += (fallT - 0.5) * 4.8;
        pBlizz.y -= (fallT - 0.5) * 4.2;
        pBlizz.z += sin(fallT * 6.28318 + aSeed * 14.0) * 0.35 + (fallT - 0.5) * 0.8;
        float fade = 0.2 + 0.7 * sin(fallT * 3.14159265);
        roleFade = mix(roleFade, fade, uWeights.z);
        sizeScale = mix(sizeScale, 0.78, uWeights.z);
      } else {
        // Luminous Lidar ridge contours
        sizeScale = mix(sizeScale, 1.05, uWeights.z);
      }
    }

    // 3. Rossby wave undulation in Jet Stream mode
    if (uWeights.w > 0.02) {
      float ang = atan(pJet.z, pJet.x - 1.6);
      float rossby = sin(ang * 4.0 - uTime * 1.55) * 0.28 * aBehavior4.w;
      pJet.y += rossby;
    }

    vec3 blended =
      pSuper * uWeights.x +
      pDopp * uWeights.y +
      pBlizz * uWeights.z +
      pJet * uWeights.w;

    // Subtle mid-morph swirl transition
    float wMax = max(max(uWeights.x, uWeights.y), max(uWeights.z, uWeights.w));
    float morphEnergy = clamp((1.0 - wMax) * 2.1, 0.0, 1.0);
    float phase = aSeed * 6.2831853 + uTime * 1.2;
    blended += vec3(
      sin(phase + blended.y * 0.6),
      cos(phase * 1.25 + blended.x * 0.5),
      sin(phase * 0.85 + blended.z * 0.6)
    ) * (morphEnergy * 1.65 + 0.015);

    // 4. Doppler Radar rotating beam phosphor illumination sweep (centered at CX = 2.65)
    float radarPing = 0.0;
    float scopeMix = 0.0;
    if (uWeights.y > 0.04) {
      vec2 rel = pDopp.xz - vec2(2.65, 0.0);
      float pAng = atan(rel.y, rel.x);
      float diffAng = mod(uSweepAngle - pAng + 6.2831853, 6.2831853);
      float beamEdge = exp(-diffAng * 12.0);
      float trail = exp(-diffAng * 2.3) * step(diffAng, 1.9);
      radarPing = clamp(trail * 0.85 + beamEdge * 0.75, 0.0, 1.25) * uWeights.y;

      float isScope = step(aBehavior4.y, 0.45);
      scopeMix = isScope * uWeights.y;
      sizeScale = mix(sizeScale, mix(1.12, 0.92, isScope), uWeights.y);
      blended.y += beamEdge * 0.14 * aBehavior4.y * uWeights.y;
    }

    // 5. 3D pointer wind-gust / cyclonic swirl interaction
    if (uPointerActive > 0.01) {
      vec3 diff = blended - uPointer;
      float dist = length(diff);
      float radius = 3.6;
      if (dist < radius && dist > 0.001) {
        float strength = pow(1.0 - dist / radius, 2.0) * uPointerActive;
        vec3 dir = normalize(diff);
        vec3 tang = normalize(cross(dir, vec3(0.0, 1.0, 0.25)));
        blended += tang * strength * 1.35 + dir * strength * 0.65;
      }
    }

    // 6. Click shockwave pulse
    float pulseWave = 0.0;
    if (uPulseAge >= 0.0 && uPulseAge < 2.2) {
      float waveRadius = uPulseAge * 7.5;
      float distToPulse = length(blended - uPulseOrigin);
      float ring = exp(-pow((distToPulse - waveRadius) * 1.15, 2.0));
      float fade = 1.0 - smoothstep(0.3, 2.2, uPulseAge);
      pulseWave = ring * fade;
      blended += normalize(blended - uPulseOrigin + vec3(0.0001)) * pulseWave * 0.8;
    }

    // Lightning flash centered in convective updrafts
    float coreDist = length(blended - vec3(1.6, 1.4, 0.0));
    float lGlow = uLightning * exp(-coreDist * 0.28) * (0.25 + 0.75 * uWeights.x);

    vec4 mvPosition = modelViewMatrix * vec4(blended, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float distToCam = max(1.0, -mvPosition.z);
    float baseSize = mix(1.25, 2.95, aSeed) * sizeScale;
    float themeScale = mix(1.0, 0.82, uLightMode);
    gl_PointSize = clamp(
      (baseSize + radarPing * 1.3 + pulseWave * 1.85 + lGlow * 1.25) * themeScale * uPixelRatio * (18.0 / distToCam),
      1.2,
      16.0
    );

    vReflectivity = clamp(dot(aReflectivity4, uWeights), 0.0, 1.0);
    vRadarPing = radarPing;
    vScopeMix = scopeMix;
    vLightningGlow = max(lGlow, pulseWave * 0.85);
    vDepth = clamp(distToCam / 26.0, 0.0, 1.0);
    vSeed = aSeed;
    vAlphaFade = roleFade;
  }
`;

const HERO_FRAGMENT_SHADER = /* glsl */ `
  uniform vec4 uWeights;
  uniform float uLightMode;
  uniform float uTime;

  varying float vReflectivity;
  varying float vRadarPing;
  varying float vScopeMix;
  varying float vLightningGlow;
  varying float vDepth;
  varying float vSeed;
  varying float vAlphaFade;

  vec3 nexradPalette(float t, float lightMode) {
    vec3 sky = lightMode > 0.5 ? vec3(0.01, 0.52, 0.88) : vec3(0.11, 0.56, 0.92);
    vec3 rain = lightMode > 0.5 ? vec3(0.04, 0.70, 0.44) : vec3(0.14, 0.84, 0.52);
    vec3 heavy = lightMode > 0.5 ? vec3(0.94, 0.54, 0.04) : vec3(0.98, 0.68, 0.10);
    vec3 hail = lightMode > 0.5 ? vec3(0.88, 0.14, 0.42) : vec3(0.98, 0.34, 0.62);

    if (t < 0.35) return mix(sky, rain, t / 0.35);
    if (t < 0.7) return mix(rain, heavy, (t - 0.35) / 0.35);
    return mix(heavy, hail, (t - 0.7) / 0.3);
  }

  vec3 blizzardPalette(float t, float lightMode) {
    vec3 valley = lightMode > 0.5 ? vec3(0.14, 0.28, 0.52) : vec3(0.20, 0.54, 0.88);
    vec3 slope = lightMode > 0.5 ? vec3(0.02, 0.56, 0.86) : vec3(0.36, 0.88, 1.00);
    vec3 crest = lightMode > 0.5 ? vec3(0.10, 0.22, 0.74) : vec3(0.96, 0.99, 1.00);
    return t < 0.5 ? mix(valley, slope, t * 2.0) : mix(slope, crest, (t - 0.5) * 2.0);
  }

  vec3 jetPalette(float t, float lightMode) {
    vec3 ocean = lightMode > 0.5 ? vec3(0.06, 0.36, 0.82) : vec3(0.10, 0.44, 0.82);
    vec3 cyan = lightMode > 0.5 ? vec3(0.01, 0.58, 0.86) : vec3(0.13, 0.83, 0.93);
    vec3 jet = lightMode > 0.5 ? vec3(0.94, 0.44, 0.05) : vec3(0.96, 0.62, 0.08);
    return t < 0.55 ? mix(ocean, cyan, t / 0.55) : mix(cyan, jet, (t - 0.55) / 0.45);
  }

  void main() {
    if (vAlphaFade <= 0.01) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float darkBokeh = pow(1.0 - d * 2.0, 1.32);
    float lightDisc = smoothstep(0.5, 0.14, d);
    float shape = mix(darkBokeh, lightDisc, uLightMode);

    vec3 cStorm = nexradPalette(vReflectivity, uLightMode);
    vec3 scopeCol = uLightMode > 0.5 ? vec3(0.08, 0.36, 0.56) : vec3(0.14, 0.56, 0.74);
    cStorm = mix(cStorm, scopeCol, vScopeMix * 0.85);

    vec3 cBlizz = blizzardPalette(vReflectivity, uLightMode);
    vec3 cJet = jetPalette(vReflectivity, uLightMode);

    float stormW = uWeights.x + uWeights.y;
    vec3 baseCol = cStorm * stormW + cBlizz * uWeights.z + cJet * uWeights.w;

    // Bright Doppler radar beam phosphor trail highlight
    vec3 pingCol = uLightMode > 0.5 ? vec3(0.02, 0.74, 0.56) : vec3(0.32, 0.98, 0.82);
    float pingWeight = vScopeMix > 0.5 ? clamp(vRadarPing * 0.88, 0.0, 0.92) : clamp(vRadarPing * 0.42, 0.0, 0.5);
    baseCol = mix(baseCol, pingCol, pingWeight);

    // Internal storm lightning flash
    vec3 flashCol = uLightMode > 0.5 ? vec3(0.38, 0.28, 0.95) : vec3(0.92, 0.97, 1.0);
    baseCol = mix(baseCol, flashCol, clamp(vLightningGlow, 0.0, 1.0));

    float twinkle = 0.93 + 0.07 * sin(uTime * 2.5 + vSeed * 24.0);
    float depthFade = uLightMode > 0.5 ? mix(0.90, 0.45, vDepth) : mix(0.92, 0.44, vDepth) * 0.88;
    float alpha = shape * depthFade * vAlphaFade;
    alpha = clamp(alpha + vRadarPing * mix(0.22, 0.34, uLightMode) + vLightningGlow * 0.35, 0.0, 1.0);

    gl_FragColor = vec4(baseCol * twinkle, alpha);
  }
`;

function generateWeatherFormations(count: number) {
  const rand = seededRand(2026);
  const supercell = new Float32Array(count * 3);
  const doppler = new Float32Array(count * 3);
  const blizzard = new Float32Array(count * 3);
  const jetstream = new Float32Array(count * 3);
  const reflectivity4 = new Float32Array(count * 4);
  const behavior4 = new Float32Array(count * 4);
  const seeds = new Float32Array(count);

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const CX = 1.6;
  const CZ = 0.0;

  const blizzRidgeCols = 52;
  const blizzRidgePts = Math.floor(count * 0.5);
  const perRidge = Math.max(1, Math.floor(blizzRidgePts / blizzRidgeCols));

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const i4 = i * 4;
    const s = rand();
    seeds[i] = s;

    // ---------------------------------------------------------
    // 1. SUPERCELL MESOCYCLONE + ANVIL + RAIN SHAFT
    // ---------------------------------------------------------
    if (i < count * 0.42) {
      const h = rand();
      const y = -3.3 + h * 6.0;
      const r = 0.55 + Math.pow(h, 1.85) * 3.1 + (rand() - 0.5) * 0.42;
      const ang = h * 11.5 + rand() * Math.PI * 2;
      supercell[i3] = Math.cos(ang) * r + CX;
      supercell[i3 + 1] = y;
      supercell[i3 + 2] = Math.sin(ang) * r;
      reflectivity4[i4] = clamp(0.45 + (1 - Math.abs(h - 0.4)) * 0.55, 0, 1);
    } else if (i < count * 0.78) {
      const r = Math.sqrt(rand()) * 7.6;
      const ang = rand() * Math.PI * 2;
      const dome = Math.exp(-r * r * 0.045) * 1.1;
      supercell[i3] = Math.cos(ang) * r + 1.85;
      supercell[i3 + 1] = 2.65 + dome + (rand() - 0.5) * 0.85 * (1 - r / 10);
      supercell[i3 + 2] = Math.sin(ang) * r * 0.88;
      reflectivity4[i4] = clamp(0.18 + (1 - r / 7.6) * 0.65, 0, 1);
    } else if (i % 2 === 0) {
      const rx = 3.2 + (rand() - 0.5) * 2.8;
      const rz = (rand() - 0.5) * 3.4;
      supercell[i3] = rx + CX;
      supercell[i3 + 1] = -3.5 + rand() * 5.6;
      supercell[i3 + 2] = rz;
      reflectivity4[i4] = clamp(0.65 + rand() * 0.35, 0, 1);
    } else {
      const arm = i % 3;
      const t = rand();
      const r = 1.1 + t * 5.6;
      const ang = r * 1.1 + (arm * Math.PI * 2) / 3 + (rand() - 0.5) * 0.35;
      supercell[i3] = Math.cos(ang) * r + CX;
      supercell[i3 + 1] = -3.1 + (1 - t) * 1.1 + (rand() - 0.5) * 0.3;
      supercell[i3 + 2] = Math.sin(ang) * r;
      reflectivity4[i4] = clamp(0.25 + (1 - t) * 0.45, 0, 1);
    }

    // ---------------------------------------------------------
    // 2. DOPPLER RADAR: CLEAN PPI SCOPE + BOW ECHO + SOLID HOOK SUPERCELL
    // ---------------------------------------------------------
    const dopplerX = 2.65;
    const dopplerBaseY = -1.05;
    if (i < count * 0.28) {
      const scopeIdx = i;
      const scopeTotal = Math.floor(count * 0.28);
      if (scopeIdx < scopeTotal * 0.58) {
        // 4 razor-crisp concentric NEXRAD range rings
        const ring = (scopeIdx % 4) + 1;
        const r = ring * 1.38 + (rand() - 0.5) * 0.012;
        const a = rand() * Math.PI * 2;
        doppler[i3] = Math.cos(a) * r + dopplerX;
        doppler[i3 + 1] = dopplerBaseY;
        doppler[i3 + 2] = Math.sin(a) * r + CZ;
        reflectivity4[i4 + 1] = 0.16;
      } else if (scopeIdx < scopeTotal * 0.93) {
        // 12 radial azimuth spokes every 30°
        const spoke = scopeIdx % 12;
        const a = (spoke / 12) * Math.PI * 2 + (rand() - 0.5) * 0.004;
        const r = 0.25 + rand() * 5.25;
        doppler[i3] = Math.cos(a) * r + dopplerX;
        doppler[i3 + 1] = dopplerBaseY;
        doppler[i3 + 2] = Math.sin(a) * r + CZ;
        reflectivity4[i4 + 1] = 0.12;
      } else {
        // Central WSR-88D radome tower beacon
        const r = rand() * 0.18;
        const a = rand() * Math.PI * 2;
        doppler[i3] = Math.cos(a) * r + dopplerX;
        doppler[i3 + 1] = dopplerBaseY + rand() * 0.65;
        doppler[i3 + 2] = Math.sin(a) * r + CZ;
        reflectivity4[i4 + 1] = 0.34;
      }
      behavior4[i4 + 1] = 0.0;
    } else if (i < count * 0.62) {
      // Solid Volumetric Supercell Core + Filled Comma Hook Echo + Forward Rain Anvil
      const sub = rand();
      const hx = dopplerX + 1.15;
      const hz = -0.85;
      if (sub < 0.48) {
        // Solid filled convective core (gaussian density peaking in center -> no hollow donut!)
        const theta = rand() * Math.PI * 2;
        const rad = Math.sqrt(rand()) * 1.48;
        const h = Math.pow(rand(), 0.72);
        doppler[i3] = hx + Math.cos(theta) * rad * (1.0 + h * 0.25);
        doppler[i3 + 1] = dopplerBaseY + 0.35 + h * (3.65 - rad * 0.85);
        doppler[i3 + 2] = hz + Math.sin(theta) * rad * (0.9 + h * 0.2);
        reflectivity4[i4 + 1] = clamp(0.7 + (1 - rad / 1.48) * 0.3, 0, 1);
      } else if (sub < 0.74) {
        // Solid comma hook curling southwest out of core
        const u = rand();
        const curlAngle = Math.PI * 0.72 + u * Math.PI * 0.85;
        const armR = 0.8 + u * 1.15 + (rand() - 0.5) * 0.32 * (1 - u * 0.55);
        doppler[i3] = hx - 0.15 + Math.cos(curlAngle) * armR;
        doppler[i3 + 1] = dopplerBaseY + 0.25 + rand() * 1.55 * (1 - u * 0.45);
        doppler[i3 + 2] = hz + 0.25 + Math.sin(curlAngle) * armR;
        reflectivity4[i4 + 1] = clamp(0.55 + (1 - u) * 0.38, 0, 1);
      } else {
        // Forward-flank northeast stratiform precip shield
        const u = rand();
        const v = (rand() - 0.5) * (1.1 + u * 1.85);
        doppler[i3] = hx + 0.35 + u * 2.8;
        doppler[i3 + 1] = dopplerBaseY + 0.8 + (1 - u) * 1.65 + (rand() - 0.5) * 0.55;
        doppler[i3 + 2] = hz - u * 1.35 + v;
        reflectivity4[i4 + 1] = clamp(0.2 + (1 - u) * 0.48, 0, 1);
      }
      behavior4[i4 + 1] = 1.0;
    } else if (i < count * 0.88) {
      // Curved Multi-Cell Bow Echo Squall Line
      const t = rand() * 2 - 1;
      const arcAngle = -0.35 + t * 1.02;
      const bowR = 3.15;
      const bx = dopplerX - 0.95 + Math.cos(arcAngle) * bowR;
      const bz = 0.35 + Math.sin(arcAngle) * bowR;

      const isTrailing = rand() < 0.42;
      if (isTrailing) {
        const lag = rand() * 1.55;
        doppler[i3] = bx - Math.cos(arcAngle) * lag + (rand() - 0.5) * 0.22;
        doppler[i3 + 1] = dopplerBaseY + 0.35 + rand() * 1.25;
        doppler[i3 + 2] = bz - Math.sin(arcAngle) * lag + (rand() - 0.5) * 0.22;
        reflectivity4[i4 + 1] = clamp(0.2 + (1 - lag / 1.55) * 0.28, 0, 1);
      } else {
        const coreOff = (rand() - 0.5) * 0.55;
        const h = Math.pow(rand(), 0.72);
        const crestWeight = Math.cos(t * 1.15);
        doppler[i3] = bx + Math.cos(arcAngle) * coreOff;
        doppler[i3 + 1] = dopplerBaseY + 0.2 + h * (2.15 + crestWeight * 0.85);
        doppler[i3 + 2] = bz + Math.sin(arcAngle) * coreOff;
        reflectivity4[i4 + 1] = clamp(0.48 + crestWeight * 0.3 + (1 - Math.abs(coreOff) * 1.5) * 0.16, 0, 1);
      }
      behavior4[i4 + 1] = 1.0;
    } else {
      // Crisp Outflow Gust-Front Boundary Arc ahead of bow echo
      const t = rand() * 2 - 1;
      const arcAngle = -0.35 + t * 1.05;
      const outR = 4.15 + (rand() - 0.5) * 0.035;
      doppler[i3] = dopplerX - 0.95 + Math.cos(arcAngle) * outR;
      doppler[i3 + 1] = dopplerBaseY + 0.04 + rand() * 0.08;
      doppler[i3 + 2] = 0.35 + Math.sin(arcAngle) * outR;
      reflectivity4[i4 + 1] = 0.26;
      behavior4[i4 + 1] = 0.3;
    }

    // ---------------------------------------------------------
    // 3. ALPINE BLIZZARD: LUMINOUS LIDAR RIDGES + SPINDRIFT PLUMES + FLURRIES
    // ---------------------------------------------------------
    const blizzCenterX = 2.65;
    if (i < blizzRidgePts) {
      const col = Math.min(blizzRidgeCols - 1, Math.floor(i / perRidge));
      const rowFrac = (i % perRidge) / perRidge;
      const zFrac = col / (blizzRidgeCols - 1);
      const lx = -6.2 + rowFrac * 12.6 + (rand() - 0.5) * 0.03;
      const lz = -4.3 + zFrac * 8.6 + (rand() - 0.5) * 0.03;
      const h = alpineRidgeHeight(lx, lz);
      blizzard[i3] = lx + blizzCenterX;
      blizzard[i3 + 1] = h;
      blizzard[i3 + 2] = lz;
      reflectivity4[i4 + 2] = clamp((h + 1.35) / 3.85, 0.08, 1.0);
      behavior4[i4 + 2] = 0.0;
    } else if (i < count * 0.82) {
      let lx = (rand() - 0.5) * 9.0;
      let lz = (rand() - 0.5) * 7.2;
      let h = alpineRidgeHeight(lx, lz);
      for (let attempt = 0; attempt < 5 && h < 0.2; attempt++) {
        lx = -2.4 + rand() * 6.8;
        lz = (rand() - 0.5) * 6.2;
        h = alpineRidgeHeight(lx, lz);
      }
      blizzard[i3] = lx + blizzCenterX;
      blizzard[i3 + 1] = Math.max(0.05, h) + 0.06;
      blizzard[i3 + 2] = lz;
      reflectivity4[i4 + 2] = clamp(0.7 + rand() * 0.3, 0, 1);
      behavior4[i4 + 2] = 0.5;
    } else {
      blizzard[i3] = -3.8 + rand() * 11.6 + blizzCenterX - 1.4;
      blizzard[i3 + 1] = 0.1 + rand() * 3.8;
      blizzard[i3 + 2] = (rand() - 0.5) * 8.2;
      reflectivity4[i4 + 2] = 0.78 + rand() * 0.22;
      behavior4[i4 + 2] = 1.0;
    }

    // ---------------------------------------------------------
    // 4. JET STREAM: PLANETARY SPHERE + ROSSBY WAVES + POLAR ORBIT
    // ---------------------------------------------------------
    if (i < count * 0.52) {
      const n = Math.floor(count * 0.52);
      const yU = 1 - (2 * i) / n;
      const rU = Math.sqrt(Math.max(0, 1 - yU * yU));
      const theta = goldenAngle * i;
      const rad = 4.65 + (rand() - 0.5) * 0.16;
      jetstream[i3] = Math.cos(theta) * rU * rad + CX;
      jetstream[i3 + 1] = yU * rad;
      jetstream[i3 + 2] = Math.sin(theta) * rU * rad;
      reflectivity4[i4 + 3] = clamp(0.15 + Math.abs(yU) * 0.38, 0, 0.58);
      behavior4[i4 + 3] = 0.0;
    } else if (i < count * 0.88) {
      const band = i % 2 === 0 ? 0.55 : -0.45;
      const lon = rand() * Math.PI * 2;
      const lat = band + Math.sin(lon * 4.0) * 0.22 + (rand() - 0.5) * 0.16;
      const rad = 5.05 + (rand() - 0.5) * 0.25;
      jetstream[i3] = Math.cos(lat) * Math.cos(lon) * rad + CX;
      jetstream[i3 + 1] = Math.sin(lat) * rad;
      jetstream[i3 + 2] = Math.cos(lat) * Math.sin(lon) * rad;
      reflectivity4[i4 + 3] = clamp(0.68 + rand() * 0.32, 0, 1);
      behavior4[i4 + 3] = 1.0;
    } else {
      const a = rand() * Math.PI * 2;
      const r = 6.65 + (rand() - 0.5) * 0.22;
      const px = Math.cos(a) * r * 0.42;
      const py = Math.sin(a) * r;
      const pz = Math.cos(a) * r * 0.9;
      jetstream[i3] = px + CX;
      jetstream[i3 + 1] = py;
      jetstream[i3 + 2] = pz;
      reflectivity4[i4 + 3] = 0.45;
      behavior4[i4 + 3] = 0.0;
    }
  }

  return {
    supercell,
    doppler,
    blizzard,
    jetstream,
    reflectivity4,
    behavior4,
    seeds,
  };
}

function getFormationWeights(f: HeroFormation): [number, number, number, number] {
  switch (f) {
    case "supercell":
      return [1, 0, 0, 0];
    case "doppler":
      return [0, 1, 0, 0];
    case "blizzard":
      return [0, 0, 1, 0];
    case "jetstream":
      return [0, 0, 0, 1];
  }
}

export function ParticleField3D({ formation, paused, onStats }: ParticleField3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const formationRef = useRef<HeroFormation>(formation);
  const pausedRef = useRef<boolean>(paused);
  const onStatsRef = useRef(onStats);
  formationRef.current = formation;
  pausedRef.current = paused;
  onStatsRef.current = onStats;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let disposed = false;
    let rafId = 0;
    let visible = true;
    let theme: ThemeMode = getThemeMode();
    const reduced = prefersReducedMotion();

    const weights = [...getFormationWeights(formationRef.current)];
    let targetYaw = 0.18;
    let targetPitch = 0.24;
    let currentYaw = 0.18;
    let currentPitch = 0.24;
    let dragging = false;
    let lastPointerX = 0;
    let lastPointerY = 0;

    let pointerNdcX = 0;
    let pointerNdcY = 0;
    let pointerActive = 0;
    let pulseAge = 99;
    let pulseOrigin: [number, number, number] = [1.6, 0, 0];
    let lightningIntensity = 0;
    let nextLightningAt = 3.5;

    const unsubVisible = observeElementVisibility(container, (isVis) => {
      visible = isVis;
    });

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointerActive = 1;

      if (dragging) {
        const dx = e.clientX - lastPointerX;
        const dy = e.clientY - lastPointerY;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        targetYaw += dx * 0.0055;
        targetPitch = clamp(targetPitch + dy * 0.004, -0.35, 0.85);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      pulseAge = 0;
      pulseOrigin = [pointerNdcX * 6.5 + 1.6, pointerNdcY * 3.5, 0];
      lightningIntensity = 1.0;
    };

    const handlePointerUp = () => {
      dragging = false;
    };

    const handlePointerLeave = () => {
      dragging = false;
      pointerActive = 0;
    };

    container.addEventListener("pointermove", handlePointerMove);
    container.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointerup", handlePointerUp);
    container.addEventListener("pointerleave", handlePointerLeave);

    let cleanupRender: (() => void) | null = null;

    async function initThreeOrFallback() {
      const buffers = generateWeatherFormations(HERO_PARTICLE_COUNT);

      try {
        const THREE = await import("three");
        if (disposed || !canvas || !container) return;

        // Opaque canvas + setClearColor prevents Chromium light-mode compositing ash artifacts
        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: false,
          antialias: true,
          powerPreference: "high-performance",
        });

        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(pixelRatio);
        renderer.setClearColor(theme === "light" ? 0xe5edf7 : 0x05080d, 1);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
        camera.position.set(0, 1.8, 16.5);

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(buffers.supercell.slice(), 3));
        geometry.setAttribute("aPosSupercell", new THREE.BufferAttribute(buffers.supercell, 3));
        geometry.setAttribute("aPosDoppler", new THREE.BufferAttribute(buffers.doppler, 3));
        geometry.setAttribute("aPosBlizzard", new THREE.BufferAttribute(buffers.blizzard, 3));
        geometry.setAttribute("aPosJet", new THREE.BufferAttribute(buffers.jetstream, 3));
        geometry.setAttribute("aReflectivity4", new THREE.BufferAttribute(buffers.reflectivity4, 4));
        geometry.setAttribute("aBehavior4", new THREE.BufferAttribute(buffers.behavior4, 4));
        geometry.setAttribute("aSeed", new THREE.BufferAttribute(buffers.seeds, 1));

        const material = new THREE.ShaderMaterial({
          vertexShader: HERO_VERTEX_SHADER,
          fragmentShader: HERO_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: theme === "dark" ? THREE.AdditiveBlending : THREE.NormalBlending,
          uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: pixelRatio },
            uWeights: { value: new THREE.Vector4(...weights) },
            uSweepAngle: { value: 0 },
            uLightning: { value: 0 },
            uPointer: { value: new THREE.Vector3(1.6, 0, 0) },
            uPointerActive: { value: 0 },
            uPulseOrigin: { value: new THREE.Vector3(...pulseOrigin) },
            uPulseAge: { value: 99 },
            uLightMode: { value: theme === "light" ? 1.0 : 0.0 },
          },
        });

        const points = new THREE.Points(geometry, material);
        scene.add(points);

        const updateSize = () => {
          if (!container) return;
          const w = Math.max(1, container.clientWidth);
          const h = Math.max(1, container.clientHeight);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h, false);
        };
        updateSize();

        const unsubResize = observeResizeDeferred(container, updateSize);
        const unsubTheme = subscribeThemeMode((nextTheme) => {
          theme = nextTheme;
          renderer.setClearColor(nextTheme === "light" ? 0xe5edf7 : 0x05080d, 1);
          material.uniforms.uLightMode.value = nextTheme === "light" ? 1.0 : 0.0;
          material.blending =
            nextTheme === "dark" ? THREE.AdditiveBlending : THREE.NormalBlending;
          material.needsUpdate = true;
        });

        const raycaster = new THREE.Raycaster();
        const ndcVec = new THREE.Vector2();
        const hitPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const hitPoint = new THREE.Vector3();

        let simTime = 0;
        let lastTs = performance.now();
        let frameCount = 0;
        let fpsAccum = 0;
        let currentFps = 60;

        const tick = (now: number) => {
          if (disposed) return;
          rafId = requestAnimationFrame(tick);

          const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
          lastTs = now;
          if (!visible || document.hidden) return;

          const activePaused = pausedRef.current || reduced;
          if (!activePaused) {
            simTime += dt;
            if (pulseAge < 3.0) pulseAge += dt;
            if (simTime > nextLightningAt) {
              lightningIntensity = 0.95;
              nextLightningAt = simTime + 3.2 + Math.random() * 4.5;
            }
            lightningIntensity *= Math.pow(0.04, dt);
            if (!dragging) targetYaw += dt * 0.07;
          }

          const targetW = getFormationWeights(formationRef.current);
          for (let i = 0; i < 4; i++) {
            weights[i] += (targetW[i] - weights[i]) * Math.min(1, dt * 4.5);
          }

          currentYaw += (targetYaw - currentYaw) * Math.min(1, dt * 6);
          currentPitch += (targetPitch - currentPitch) * Math.min(1, dt * 6);
          points.rotation.y = currentYaw + pointerNdcX * 0.08;
          points.rotation.x = currentPitch - pointerNdcY * 0.05;

          if (pointerActive > 0.01) {
            ndcVec.set(pointerNdcX, pointerNdcY);
            raycaster.setFromCamera(ndcVec, camera);
            if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
              const localHit = points.worldToLocal(hitPoint.clone());
              material.uniforms.uPointer.value.lerp(localHit, Math.min(1, dt * 14));
            }
          }

          material.uniforms.uTime.value = simTime;
          material.uniforms.uWeights.value.set(weights[0], weights[1], weights[2], weights[3]);
          material.uniforms.uSweepAngle.value = (simTime * 1.45) % (Math.PI * 2);
          material.uniforms.uLightning.value = lightningIntensity;
          material.uniforms.uPointerActive.value +=
            (pointerActive - material.uniforms.uPointerActive.value) * Math.min(1, dt * 8);
          material.uniforms.uPulseOrigin.value.set(...pulseOrigin);
          material.uniforms.uPulseAge.value = pulseAge;

          renderer.render(scene, camera);

          frameCount++;
          fpsAccum += dt;
          if (fpsAccum >= 0.45) {
            currentFps = Math.round(frameCount / fpsAccum);
            frameCount = 0;
            fpsAccum = 0;
            const meta =
              HERO_FORMATIONS.find((f) => f.id === formationRef.current) ?? HERO_FORMATIONS[0];
            onStatsRef.current?.({
              fps: activePaused ? 0 : currentFps,
              particles: HERO_PARTICLE_COUNT,
              renderer: "WebGL2",
              formationLabel: meta.label,
              telemetryTag: meta.telemetryTag,
            });
          }
        };

        const initMeta =
          HERO_FORMATIONS.find((f) => f.id === formationRef.current) ?? HERO_FORMATIONS[0];
        onStatsRef.current?.({
          fps: reduced ? 0 : 60,
          particles: HERO_PARTICLE_COUNT,
          renderer: "WebGL2",
          formationLabel: initMeta.label,
          telemetryTag: initMeta.telemetryTag,
        });
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);

        cleanupRender = () => {
          unsubResize();
          unsubTheme();
          geometry.dispose();
          material.dispose();
          renderer.dispose();
        };
        return;
      } catch {
        // Fallback to Canvas2D 3D projection below
      }

      if (disposed || !canvas || !container) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const fallbackCount = 1300;
      const step = Math.floor(HERO_PARTICLE_COUNT / fallbackCount);
      let width = 1;
      let height = 1;

      const resize2D = () => {
        if (!container || !canvas || !ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = Math.max(1, container.clientWidth);
        height = Math.max(1, container.clientHeight);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize2D();
      const unsubResize2D = observeResizeDeferred(container, resize2D);
      const unsubTheme2D = subscribeThemeMode((nextTheme) => {
        theme = nextTheme;
      });

      let simTime = 0;
      let lastTs = performance.now();

      const tick2D = (now: number) => {
        if (disposed) return;
        rafId = requestAnimationFrame(tick2D);
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        if (!visible || document.hidden) return;

        if (!pausedRef.current && !reduced) {
          simTime += dt;
          if (!dragging) targetYaw += dt * 0.09;
        }
        currentYaw += (targetYaw - currentYaw) * Math.min(1, dt * 6);
        currentPitch += (targetPitch - currentPitch) * Math.min(1, dt * 6);

        const targetW = getFormationWeights(formationRef.current);
        for (let k = 0; k < 4; k++) {
          weights[k] += (targetW[k] - weights[k]) * Math.min(1, dt * 4.5);
        }

        ctx.clearRect(0, 0, width, height);
        const cosY = Math.cos(currentYaw);
        const sinY = Math.sin(currentYaw);
        const cosX = Math.cos(currentPitch);
        const sinX = Math.sin(currentPitch);
        const fov = Math.min(width, height) * 1.15;

        for (let i = 0; i < HERO_PARTICLE_COUNT; i += step) {
          const idx = i * 3;
          const idx4 = i * 4;
          const px =
            buffers.supercell[idx] * weights[0] +
            buffers.doppler[idx] * weights[1] +
            buffers.blizzard[idx] * weights[2] +
            buffers.jetstream[idx] * weights[3];
          const py =
            buffers.supercell[idx + 1] * weights[0] +
            buffers.doppler[idx + 1] * weights[1] +
            buffers.blizzard[idx + 1] * weights[2] +
            buffers.jetstream[idx + 1] * weights[3];
          const pz =
            buffers.supercell[idx + 2] * weights[0] +
            buffers.doppler[idx + 2] * weights[1] +
            buffers.blizzard[idx + 2] * weights[2] +
            buffers.jetstream[idx + 2] * weights[3];

          const rx = px * cosY - pz * sinY;
          const rz1 = px * sinY + pz * cosY;
          const ry = py * cosX - rz1 * sinX;
          const rz = py * sinX + rz1 * cosX + 16.5;

          if (rz <= 1) continue;
          const scale = fov / rz;
          const sx = width * 0.52 + rx * scale;
          const sy = height * 0.5 - ry * scale;
          const ref =
            buffers.reflectivity4[idx4] * weights[0] +
            buffers.reflectivity4[idx4 + 1] * weights[1] +
            buffers.reflectivity4[idx4 + 2] * weights[2] +
            buffers.reflectivity4[idx4 + 3] * weights[3];
          ctx.fillStyle =
            ref > 0.72
              ? theme === "light"
                ? "#be123c"
                : "#fb7185"
              : ref > 0.35
                ? theme === "light"
                  ? "#047857"
                  : "#34d399"
                : theme === "light"
                  ? "#0369a1"
                  : "#22d3ee";
          ctx.globalAlpha = clamp(1.1 - rz / 28, 0.25, 0.9);
          ctx.beginPath();
          ctx.arc(sx, sy, clamp(scale * 0.048, 1.2, 3.5), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      };

      const initMeta =
        HERO_FORMATIONS.find((f) => f.id === formationRef.current) ?? HERO_FORMATIONS[0];
      onStatsRef.current?.({
        fps: reduced ? 0 : 28,
        particles: fallbackCount,
        renderer: "Canvas2D",
        formationLabel: initMeta.label,
        telemetryTag: initMeta.telemetryTag,
      });
      rafId = requestAnimationFrame(tick2D);

      cleanupRender = () => {
        unsubResize2D();
        unsubTheme2D();
      };
    }

    initThreeOrFallback();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      unsubVisible();
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      container.removeEventListener("pointerleave", handlePointerLeave);
      cleanupRender?.();
    };
  }, []);

  return (
    <div ref={containerRef} className="hero-stage__canvas-wrap">
      <canvas
        ref={canvasRef}
        className="hero-stage__canvas"
        aria-label={`Interactive 3D weather particle canvas displaying ${formation}`}
      />
    </div>
  );
}
