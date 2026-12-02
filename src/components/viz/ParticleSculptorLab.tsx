import { useEffect, useRef, useState } from "react";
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

export type SculptorFormation =
  | "supercell"
  | "hurricane"
  | "blizzard"
  | "doppler"
  | "jetstream";

export type PointerForceMode = "vortex" | "updraft" | "gust";
export type PaletteId = "nexrad" | "doppler" | "blizzard" | "ir";

const MAX_PARTICLES = 60000;

const FORMATIONS: Array<{ id: SculptorFormation; label: string; equation: string }> = [
  {
    id: "supercell",
    label: "Supercell Mesocyclone",
    equation: "ω(r) = Γ / (2πr) · Rotating updraft funnel, sheared anvil & lightning",
  },
  {
    id: "hurricane",
    label: "Hurricane Eyewall",
    equation: "Cat-5 stadium eyewall, logarithmic spiral rainbands & outflow cirrus",
  },
  {
    id: "blizzard",
    label: "Colorado Blizzard",
    equation: "u(z) wind-shear snow advection over Front Range terrain ridge",
  },
  {
    id: "doppler",
    label: "Doppler Storm Volume",
    equation: "3D NEXRAD volumetric echo cells swept by azimuthal radar beam",
  },
  {
    id: "jetstream",
    label: "Planetary Jet Stream",
    equation: "250 hPa Rossby waves: ψ(λ,φ,t) = −U y + A cos(kλ − ωt)",
  },
];

const PALETTES: Record<
  PaletteId,
  {
    label: string;
    dark: { a: [number, number, number]; b: [number, number, number]; c: [number, number, number] };
    light: { a: [number, number, number]; b: [number, number, number]; c: [number, number, number] };
  }
> = {
  nexrad: {
    label: "NEXRAD dBZ",
    dark: { a: [0.09, 0.68, 0.44], b: [0.96, 0.68, 0.08], c: [0.96, 0.28, 0.42] },
    light: { a: [0.04, 0.70, 0.48], b: [0.94, 0.54, 0.04], c: [0.90, 0.14, 0.36] },
  },
  doppler: {
    label: "Doppler Cyan",
    dark: { a: [0.06, 0.34, 0.84], b: [0.13, 0.83, 0.93], c: [0.96, 0.62, 0.08] },
    light: { a: [0.06, 0.36, 0.82], b: [0.01, 0.60, 0.88], c: [0.94, 0.46, 0.05] },
  },
  blizzard: {
    label: "Blizzard Ice",
    dark: { a: [0.14, 0.38, 0.68], b: [0.38, 0.84, 0.98], c: [0.94, 0.97, 1.0] },
    light: { a: [0.18, 0.32, 0.52], b: [0.02, 0.56, 0.88], c: [0.22, 0.38, 0.92] },
  },
  ir: {
    label: "IR Cloud-Top",
    dark: { a: [0.18, 0.24, 0.54], b: [0.68, 0.35, 0.86], c: [0.98, 0.86, 0.92] },
    light: { a: [0.20, 0.18, 0.66], b: [0.64, 0.20, 0.84], c: [0.90, 0.14, 0.48] },
  },
};

const WEATHER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uTurbulence;
  uniform float uPointSize;
  uniform float uMorph;
  uniform float uSweepAngle;
  uniform float uLightning;
  uniform float uLightMode;
  uniform float uCycloneSpin;
  uniform float uBlizzardAdvect;
  uniform float uJetWave;
  uniform float uDopplerActive;
  uniform vec3 uPointer;
  uniform float uPointerStrength;
  uniform float uPointerMode; // 0 = vortex, 1 = updraft, 2 = gust
  uniform vec3 uPulseOrigin;
  uniform float uPulseAge;

  attribute vec3 aTarget;
  attribute float aSeed;
  attribute float aReflectivity;
  attribute float aDynamicFlag;

  varying float vReflectivity;
  varying float vDepth;
  varying float vEnergy;
  varying float vRadarPing;
  varying float vScopeMix;
  varying float vRoleFade;

  void main() {
    vec3 pos = mix(position, aTarget, uMorph);

    float morphArc = 4.0 * uMorph * (1.0 - uMorph);
    float phase = aSeed * 6.2831853 + uTime * 1.35;
    float roleFade = 1.0;
    float sizeScale = 1.0;

    // 1. Cyclonic differential spin (Supercell & Hurricane)
    if (uCycloneSpin > 0.01) {
      float r = length(pos.xz);
      float omega = (0.35 + 1.55 / (0.65 + r * 0.45)) * uTime * uCycloneSpin;
      float cs = cos(omega);
      float sn = sin(omega);
      pos.xz = vec2(pos.x * cs - pos.z * sn, pos.x * sn + pos.z * cs);
    }

    // 2. Blizzard ordered ridges + smooth orographic spindrift plumes + fine flurries
    if (uBlizzardAdvect > 0.05) {
      if (aDynamicFlag > 0.25 && aDynamicFlag < 0.75) {
        float flowT = fract(aSeed * 1.37 + uTime * (0.16 + 0.08 * sin(aSeed * 19.0)));
        pos.x += flowT * 5.8 * uBlizzardAdvect;
        pos.y += (sin(flowT * 3.14159265) * 0.58 - flowT * 0.36) * uBlizzardAdvect;
        pos.z += (flowT * 0.8 + sin(flowT * 6.28318 + aSeed * 10.0) * 0.24) * uBlizzardAdvect;
        roleFade = mix(roleFade, sin(flowT * 3.14159265) * 0.88, uBlizzardAdvect);
        sizeScale = mix(sizeScale, 0.74, uBlizzardAdvect);
      } else if (aDynamicFlag >= 0.75) {
        float fallT = fract(aSeed * 2.13 + uTime * (0.11 + aSeed * 0.06));
        pos.x += (fallT - 0.5) * 4.8 * uBlizzardAdvect;
        pos.y -= (fallT - 0.5) * 4.0 * uBlizzardAdvect;
        pos.z += (sin(fallT * 6.28318 + aSeed * 14.0) * 0.3 + (fallT - 0.5) * 0.85) * uBlizzardAdvect;
        roleFade = mix(roleFade, sin(fallT * 3.14159265) * 0.72, uBlizzardAdvect);
        sizeScale = mix(sizeScale, 0.56, uBlizzardAdvect);
      } else {
        sizeScale = mix(sizeScale, 0.76, uBlizzardAdvect);
      }
    }

    // 3. Rossby jet-stream wave undulation
    if (uJetWave > 0.05 && aDynamicFlag > 0.5) {
      float lon = atan(pos.z, pos.x);
      pos.y += sin(lon * 4.0 - uTime * 1.75) * 0.34 * uJetWave;
    }

    // 4. Wind shear / atmospheric turbulence
    vec3 shear = vec3(
      sin(phase + pos.y * 0.65),
      cos(phase * 1.2 + pos.z * 0.55),
      sin(phase * 0.85 + pos.x * 0.65)
    );
    pos += shear * (uTurbulence * 0.28 + morphArc * 1.75);

    // 5. Azimuthal NEXRAD Doppler beam illumination & polar scope styling
    float radarPing = 0.0;
    float scopeMix = 0.0;
    if (uDopplerActive > 0.05) {
      float pAng = atan(pos.z, pos.x);
      float diffAng = mod(uSweepAngle - pAng + 6.2831853, 6.2831853);
      float beamEdge = exp(-diffAng * 12.0);
      float trail = exp(-diffAng * 2.3) * step(diffAng, 1.9);
      radarPing = clamp(trail * 0.8 + beamEdge * 0.7, 0.0, 1.2) * uDopplerActive;
      float isScope = step(aDynamicFlag, 0.45);
      scopeMix = isScope * uDopplerActive;
      sizeScale = mix(sizeScale, mix(0.92, 0.68, isScope), uDopplerActive);
      pos.y += beamEdge * 0.14 * aDynamicFlag * uDopplerActive;
    }

    // 6. 3D interactive cursor wind force
    float forceEnergy = 0.0;
    if (uPointerStrength > 0.01) {
      vec3 diff = pos - uPointer;
      float dist = length(diff);
      float rad = 4.2;
      if (dist < rad && dist > 0.001) {
        float falloff = pow(1.0 - dist / rad, 2.0) * uPointerStrength;
        vec3 dir = normalize(diff);
        vec3 tang = normalize(cross(dir, vec3(0.0, 1.0, 0.25)));
        if (uPointerMode < 0.5) {
          pos += tang * falloff * 2.3 + dir * falloff * 0.5;
        } else if (uPointerMode < 1.5) {
          pos += vec3(0.0, 1.0, 0.0) * falloff * 2.4 - dir * falloff * 0.7;
        } else {
          pos += dir * falloff * 2.2;
        }
        forceEnergy = falloff;
      }
    }

    // 7. Shockwave + volumetric storm lightning flash
    if (uPulseAge >= 0.0 && uPulseAge < 2.2) {
      float wR = uPulseAge * 8.2;
      float dP = length(pos - uPulseOrigin);
      float ring = exp(-pow((dP - wR) * 1.1, 2.0)) * (1.0 - smoothstep(0.4, 2.2, uPulseAge));
      pos += normalize(pos - uPulseOrigin + vec3(0.0001)) * ring * 1.15;
      forceEnergy = max(forceEnergy, ring);
    }

    float flash = uLightning * exp(-length(pos - vec3(0.0, 1.1, 0.0)) * 0.26);
    forceEnergy = max(forceEnergy, flash);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float camDist = max(1.2, -mvPos.z);
    float themeScale = mix(1.0, 0.82, uLightMode);
    gl_PointSize = clamp(
      ((1.25 + aSeed * 1.75) * sizeScale + radarPing * 1.3 + forceEnergy * 1.65) * themeScale * uPointSize * uPixelRatio * (16.5 / camDist),
      1.2,
      17.0
    );

    vReflectivity = aReflectivity;
    vDepth = clamp(camDist / 28.0, 0.0, 1.0);
    vEnergy = forceEnergy;
    vRadarPing = radarPing;
    vScopeMix = scopeMix;
    vRoleFade = roleFade;
  }
`;

const WEATHER_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform float uLightMode;

  varying float vReflectivity;
  varying float vDepth;
  varying float vEnergy;
  varying float vRadarPing;
  varying float vScopeMix;
  varying float vRoleFade;

  void main() {
    if (vRoleFade <= 0.01) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float darkBokeh = pow(1.0 - d * 2.0, 1.38);
    float lightDisc = smoothstep(0.5, 0.16, d);
    float shape = mix(darkBokeh, lightDisc, uLightMode);

    vec3 col = vReflectivity < 0.5
      ? mix(uColorA, uColorB, vReflectivity * 2.0)
      : mix(uColorB, uColorC, (vReflectivity - 0.5) * 2.0);

    vec3 scopeCol = uLightMode > 0.5 ? vec3(0.08, 0.36, 0.56) : vec3(0.14, 0.56, 0.74);
    col = mix(col, scopeCol, vScopeMix * 0.85);

    vec3 pingCol = uLightMode > 0.5 ? vec3(0.02, 0.74, 0.56) : vec3(0.32, 0.98, 0.82);
    float pingWeight = vScopeMix > 0.5 ? clamp(vRadarPing * 0.88, 0.0, 0.92) : clamp(vRadarPing * 0.45, 0.0, 0.55);
    col = mix(col, pingCol, pingWeight);

    vec3 flashCol = uLightMode > 0.5 ? vec3(0.30, 0.20, 0.88) : vec3(0.95, 0.98, 1.0);
    col = mix(col, flashCol, clamp(vEnergy * 0.9, 0.0, 1.0));

    float depthFade = uLightMode > 0.5 ? mix(0.90, 0.45, vDepth) : mix(0.92, 0.42, vDepth) * 0.9;
    float alpha = shape * depthFade * vRoleFade;
    alpha = clamp(alpha + vRadarPing * mix(0.22, 0.34, uLightMode) + vEnergy * 0.3, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

function labRidgeHeight(lx: number, lz: number): number {
  const mainSpine =
    Math.exp(-Math.pow((lx + Math.sin(lz * 0.48) * 1.1) / 1.85, 2)) * 3.1;
  const westPeak =
    Math.exp(-Math.pow((lx + 3.0 - Math.cos(lz * 0.52) * 0.7) / 1.65, 2)) * 2.15;
  const eastPeak =
    Math.exp(-Math.pow((lx - 3.1 + Math.cos(lz * 0.44) * 0.7) / 1.75, 2)) * 1.95;
  const arete =
    (1.0 - Math.abs(Math.sin(lx * 0.62 + lz * 0.34))) * 0.7 +
    (1.0 - Math.abs(Math.sin(lx * 1.18 - lz * 0.86))) * 0.24;
  const envelope = Math.exp(-Math.pow(lx / 7.2, 4)) * Math.exp(-Math.pow(lz / 4.8, 4));
  return (mainSpine + westPeak + eastPeak + arete * 0.9) * envelope - 1.35;
}

function computeWeatherFormation(
  type: SculptorFormation,
  count: number
): { positions: Float32Array; reflectivity: Float32Array; dynamicFlag: Float32Array } {
  const positions = new Float32Array(count * 3);
  const reflectivity = new Float32Array(count);
  const dynamicFlag = new Float32Array(count);
  const rand = seededRand(5150 + type.charCodeAt(0) * 101);

  if (type === "supercell") {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const t = rand();
      if (i < count * 0.44) {
        const y = -4.0 + t * 7.6;
        const funnelR = 0.55 + Math.pow((y + 4.1) / 8.2, 1.95) * 3.4 + (rand() - 0.5) * 0.42;
        const ang = y * 2.1 + rand() * Math.PI * 2;
        positions[i3] = Math.cos(ang) * funnelR;
        positions[i3 + 1] = y;
        positions[i3 + 2] = Math.sin(ang) * funnelR;
        reflectivity[i] = clamp(0.42 + (1 - Math.abs(t - 0.45)) * 0.58, 0, 1);
      } else if (i < count * 0.8) {
        const r = Math.sqrt(rand()) * 7.1;
        const ang = rand() * Math.PI * 2;
        positions[i3] = Math.cos(ang) * r + 0.45;
        positions[i3 + 1] = 3.55 + (rand() - 0.5) * 1.15 * (1 - r / 9.2);
        positions[i3 + 2] = Math.sin(ang) * r * 0.9;
        reflectivity[i] = clamp(0.18 + (1 - r / 7.1) * 0.65, 0, 1);
      } else {
        positions[i3] = 2.8 + (rand() - 0.5) * 3.2;
        positions[i3 + 1] = -4.0 + rand() * 7.2;
        positions[i3 + 2] = (rand() - 0.5) * 3.5;
        reflectivity[i] = clamp(0.65 + rand() * 0.35, 0, 1);
      }
    }
    return { positions, reflectivity, dynamicFlag };
  }

  if (type === "hurricane") {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      if (i < count * 0.45) {
        // Sloping stadium eyewall around calm central eye (r = 1.35..2.9)
        const h = rand();
        const y = -2.4 + h * 5.2;
        const eyeR = 1.35 + h * 1.45 + (rand() - 0.5) * 0.35;
        const ang = rand() * Math.PI * 2;
        positions[i3] = Math.cos(ang) * eyeR;
        positions[i3 + 1] = y;
        positions[i3 + 2] = Math.sin(ang) * eyeR;
        reflectivity[i] = clamp(0.65 + (1 - h) * 0.35, 0, 1);
      } else {
        // Logarithmic spiral rainbands + cirrus outflow shield
        const band = i % 4;
        const t = Math.pow(rand(), 0.78);
        const r = 2.4 + t * 6.0;
        const ang = -Math.log(r) * 2.6 + (band * Math.PI * 2) / 4 + (rand() - 0.5) * 0.42;
        const h = (1 - t) * 2.2 - 1.5 + (rand() - 0.5) * 0.65;
        positions[i3] = Math.cos(ang) * r;
        positions[i3 + 1] = h;
        positions[i3 + 2] = Math.sin(ang) * r;
        reflectivity[i] = clamp(0.2 + (1 - t) * 0.68, 0, 1);
      }
    }
    return { positions, reflectivity, dynamicFlag };
  }

  if (type === "blizzard") {
    const ridgeCols = 54;
    const ridgeTotal = Math.floor(count * 0.5);
    const perRidge = Math.max(1, Math.floor(ridgeTotal / ridgeCols));
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      if (i < ridgeTotal) {
        const col = Math.min(ridgeCols - 1, Math.floor(i / perRidge));
        const rowFrac = (i % perRidge) / perRidge;
        const zFrac = col / (ridgeCols - 1);
        const lx = -6.8 + rowFrac * 13.6 + (rand() - 0.5) * 0.03;
        const lz = -4.4 + zFrac * 8.8 + (rand() - 0.5) * 0.03;
        const h = labRidgeHeight(lx, lz);
        positions[i3] = lx;
        positions[i3 + 1] = h;
        positions[i3 + 2] = lz;
        reflectivity[i] = clamp((h + 1.35) / 3.85, 0.1, 1.0);
        dynamicFlag[i] = 0;
      } else if (i < count * 0.82) {
        let lx = (rand() - 0.5) * 9.0;
        let lz = (rand() - 0.5) * 7.2;
        let h = labRidgeHeight(lx, lz);
        for (let attempt = 0; attempt < 5 && h < 0.2; attempt++) {
          lx = -4.0 + rand() * 8.0;
          lz = (rand() - 0.5) * 6.2;
          h = labRidgeHeight(lx, lz);
        }
        positions[i3] = lx;
        positions[i3 + 1] = Math.max(0.05, h) + 0.06;
        positions[i3 + 2] = lz;
        reflectivity[i] = clamp(0.66 + rand() * 0.34, 0, 1);
        dynamicFlag[i] = 0.5;
      } else {
        positions[i3] = (rand() - 0.5) * 13.5;
        positions[i3 + 1] = -0.3 + rand() * 4.2;
        positions[i3 + 2] = (rand() - 0.5) * 8.6;
        reflectivity[i] = 0.72 + rand() * 0.28;
        dynamicFlag[i] = 1;
      }
    }
    return { positions, reflectivity, dynamicFlag };
  }

  if (type === "doppler") {
    const scopeTotal = Math.floor(count * 0.28);
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      if (i < scopeTotal) {
        if (i < scopeTotal * 0.58) {
          const ring = (i % 4) + 1;
          const r = ring * 1.55 + (rand() - 0.5) * 0.014;
          const a = rand() * Math.PI * 2;
          positions[i3] = Math.cos(a) * r;
          positions[i3 + 1] = -2.25;
          positions[i3 + 2] = Math.sin(a) * r;
          reflectivity[i] = 0.14;
        } else if (i < scopeTotal * 0.93) {
          const spoke = i % 12;
          const a = (spoke / 12) * Math.PI * 2 + (rand() - 0.5) * 0.004;
          const r = 0.28 + rand() * 5.95;
          positions[i3] = Math.cos(a) * r;
          positions[i3 + 1] = -2.25;
          positions[i3 + 2] = Math.sin(a) * r;
          reflectivity[i] = 0.1;
        } else {
          const r = rand() * 0.2;
          const a = rand() * Math.PI * 2;
          positions[i3] = Math.cos(a) * r;
          positions[i3 + 1] = -2.25 + rand() * 0.65;
          positions[i3 + 2] = Math.sin(a) * r;
          reflectivity[i] = 0.28;
        }
        dynamicFlag[i] = 0;
      } else if (i < count * 0.58) {
        const sub = rand();
        const hx = 1.15;
        const hz = -0.85;
        if (sub < 0.48) {
          const theta = rand() * Math.PI * 2;
          const rad = Math.sqrt(rand()) * 1.48;
          const h = Math.pow(rand(), 0.72);
          positions[i3] = hx + Math.cos(theta) * rad * (1.0 + h * 0.25);
          positions[i3 + 1] = -1.9 + h * (3.65 - rad * 0.85);
          positions[i3 + 2] = hz + Math.sin(theta) * rad * (0.9 + h * 0.2);
          reflectivity[i] = clamp(0.7 + (1 - rad / 1.48) * 0.3, 0, 1);
        } else if (sub < 0.74) {
          const u = rand();
          const curlAngle = Math.PI * 0.72 + u * Math.PI * 0.85;
          const armR = 0.8 + u * 1.15 + (rand() - 0.5) * 0.32 * (1 - u * 0.55);
          positions[i3] = hx - 0.15 + Math.cos(curlAngle) * armR;
          positions[i3 + 1] = -2.0 + rand() * 1.55 * (1 - u * 0.45);
          positions[i3 + 2] = hz + 0.25 + Math.sin(curlAngle) * armR;
          reflectivity[i] = clamp(0.55 + (1 - u) * 0.38, 0, 1);
        } else {
          const u = rand();
          const v = (rand() - 0.5) * (1.2 + u * 1.9);
          positions[i3] = hx + 0.4 + u * 3.1;
          positions[i3 + 1] = 0.2 + (1 - u) * 1.85 + (rand() - 0.5) * 0.7;
          positions[i3 + 2] = hz - u * 1.6 + v;
          reflectivity[i] = clamp(0.22 + (1 - u) * 0.46, 0, 1);
        }
        dynamicFlag[i] = 1;
      } else if (i < count * 0.86) {
        const t = rand() * 2 - 1;
        const arcAngle = -0.35 + t * 1.05;
        const bowR = 3.55;
        const bx = -1.15 + Math.cos(arcAngle) * bowR;
        const bz = 0.35 + Math.sin(arcAngle) * bowR;
        if (rand() < 0.38) {
          const lag = rand() * 1.85;
          positions[i3] = bx - Math.cos(arcAngle) * lag + (rand() - 0.5) * 0.22;
          positions[i3 + 1] = -1.6 + rand() * 1.35;
          positions[i3 + 2] = bz - Math.sin(arcAngle) * lag + (rand() - 0.5) * 0.22;
          reflectivity[i] = clamp(0.18 + (1 - lag / 1.85) * 0.28, 0, 1);
        } else {
          const coreOff = (rand() - 0.5) * 0.52;
          const h = Math.pow(rand(), 0.78);
          const crestWeight = Math.cos(t * 1.15);
          positions[i3] = bx + Math.cos(arcAngle) * coreOff;
          positions[i3 + 1] = -1.75 + h * (2.25 + crestWeight * 0.9);
          positions[i3 + 2] = bz + Math.sin(arcAngle) * coreOff;
          reflectivity[i] = clamp(0.45 + crestWeight * 0.32 + (1 - Math.abs(coreOff) * 1.6) * 0.16, 0, 1);
        }
        dynamicFlag[i] = 1;
      } else {
        const t = rand() * 2 - 1;
        const arcAngle = -0.35 + t * 1.08;
        const outR = 4.65 + (rand() - 0.5) * 0.04;
        positions[i3] = -1.15 + Math.cos(arcAngle) * outR;
        positions[i3 + 1] = -2.18 + rand() * 0.14;
        positions[i3 + 2] = 0.35 + Math.sin(arcAngle) * outR;
        reflectivity[i] = 0.22;
        dynamicFlag[i] = 0.3;
      }
    }
    return { positions, reflectivity, dynamicFlag };
  }

  // Planetary Jet Stream
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    if (i < count * 0.54) {
      const n = Math.floor(count * 0.54);
      const yU = 1 - (2 * i) / n;
      const rU = Math.sqrt(Math.max(0, 1 - yU * yU));
      const theta = goldenAngle * i;
      const rad = 4.35 + (rand() - 0.5) * 0.16;
      positions[i3] = Math.cos(theta) * rU * rad;
      positions[i3 + 1] = yU * rad;
      positions[i3 + 2] = Math.sin(theta) * rU * rad;
      reflectivity[i] = clamp((yU + 1) * 0.45, 0, 1);
    } else {
      const band = i % 2 === 0 ? 0.52 : -0.44;
      const lon = rand() * Math.PI * 2;
      const lat = band + Math.sin(lon * 4.0) * 0.22 + (rand() - 0.5) * 0.16;
      const rad = 4.75 + (rand() - 0.5) * 0.24;
      positions[i3] = Math.cos(lat) * Math.cos(lon) * rad;
      positions[i3 + 1] = Math.sin(lat) * rad;
      positions[i3 + 2] = Math.cos(lat) * Math.sin(lon) * rad;
      reflectivity[i] = 0.72 + rand() * 0.28;
      dynamicFlag[i] = 1;
    }
  }
  return { positions, reflectivity, dynamicFlag };
}

export function ParticleSculptorLab() {
  const [formation, setFormation] = useState<SculptorFormation>("supercell");
  const [particleCount, setParticleCount] = useState<number>(36000);
  const [turbulence, setTurbulence] = useState<number>(0.45);
  const [pointSize, setPointSize] = useState<number>(1.15);
  const [orbitSpeed, setOrbitSpeed] = useState<number>(0.42);
  const [pointerMode, setPointerMode] = useState<PointerForceMode>("vortex");
  const [palette, setPalette] = useState<PaletteId>("nexrad");
  const [paused, setPaused] = useState<boolean>(false);
  const [fpsReadout, setFpsReadout] = useState<number>(60);
  const [rendererType, setRendererType] = useState<"WebGL2" | "Canvas2D">("WebGL2");

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement>(null);

  const controlsRef = useRef({
    formation,
    particleCount,
    turbulence,
    pointSize,
    orbitSpeed,
    pointerMode,
    palette,
    paused,
  });
  controlsRef.current = {
    formation,
    particleCount,
    turbulence,
    pointSize,
    orbitSpeed,
    pointerMode,
    palette,
    paused,
  };

  const triggerMorphRef = useRef<((next: SculptorFormation) => void) | null>(null);
  const zoomDeltaRef = useRef<number>(0);
  const strikeTriggerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    let disposed = false;
    let rafId = 0;
    let visible = true;
    let theme: ThemeMode = getThemeMode();
    const reduced = prefersReducedMotion();

    let yaw = 0.2;
    let pitch = 0.18;
    let camDistance = 14.5;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let pointerNdcX = 0;
    let pointerNdcY = 0;
    let pointerStrength = 0;
    let pulseAge = 99;
    let pulseOrigin: [number, number, number] = [0, 0, 0];
    let lightningIntensity = 0;

    strikeTriggerRef.current = () => {
      pulseAge = 0;
      pulseOrigin = [0, 0.8, 0];
      lightningIntensity = 1.0;
    };

    const unsubVisible = observeElementVisibility(stage, (v) => {
      visible = v;
    });

    const onMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointerStrength = 1;
      if (dragging) {
        yaw += (e.clientX - lastX) * 0.006;
        pitch = clamp(pitch + (e.clientY - lastY) * 0.005, -0.95, 0.95);
        lastX = e.clientX;
        lastY = e.clientY;
      }
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement)?.closest("button")) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      pulseAge = 0;
      pulseOrigin = [pointerNdcX * 5, pointerNdcY * 4, 0];
      lightningIntensity = 1.0;
    };
    const onUp = () => {
      dragging = false;
    };
    const onLeave = () => {
      dragging = false;
      pointerStrength = 0;
    };

    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    stage.addEventListener("pointerleave", onLeave);

    const frameTimesMs = new Array<number>(64).fill(16.6);
    let cleanupFn: (() => void) | null = null;

    const drawScope = (avgMs: number) => {
      const scope = scopeCanvasRef.current;
      if (!scope) return;
      const ctx = scope.getContext("2d");
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(180, scope.clientWidth);
      const h = 58;
      scope.width = Math.round(w * dpr);
      scope.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      frameTimesMs.shift();
      frameTimesMs.push(clamp(avgMs, 2, 50));

      ctx.clearRect(0, 0, w, h);
      const y16 = h - (16.6 / 45) * h;
      ctx.strokeStyle = "rgba(245, 158, 11, 0.45)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y16);
      ctx.lineTo(w, y16);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      frameTimesMs.forEach((ms, idx) => {
        const x = (idx / (frameTimesMs.length - 1)) * w;
        const y = h - clamp((ms / 45) * h, 2, h - 2);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = theme === "light" ? "#0284c7" : "#22d3ee";
      ctx.lineWidth = 1.75;
      ctx.stroke();
    };

    async function initThree() {
      const initial = computeWeatherFormation(controlsRef.current.formation, MAX_PARTICLES);
      const seeds = new Float32Array(MAX_PARTICLES);
      const rand = seededRand(888);
      for (let i = 0; i < MAX_PARTICLES; i++) seeds[i] = rand();

      try {
        const THREE = await import("three");
        if (disposed || !stage || !canvas) return;
        setRendererType("WebGL2");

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
        camera.position.set(0, 0.9, camDistance);

        const geometry = new THREE.BufferGeometry();
        const posAttr = new THREE.BufferAttribute(initial.positions.slice(), 3);
        const targetAttr = new THREE.BufferAttribute(initial.positions.slice(), 3);
        const colorAttr = new THREE.BufferAttribute(initial.reflectivity.slice(), 1);
        const flagAttr = new THREE.BufferAttribute(initial.dynamicFlag.slice(), 1);
        geometry.setAttribute("position", posAttr);
        geometry.setAttribute("aTarget", targetAttr);
        geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
        geometry.setAttribute("aReflectivity", colorAttr);
        geometry.setAttribute("aDynamicFlag", flagAttr);
        geometry.setDrawRange(0, controlsRef.current.particleCount);

        const palEntry = PALETTES[controlsRef.current.palette];
        const pal = theme === "light" ? palEntry.light : palEntry.dark;
        const material = new THREE.ShaderMaterial({
          vertexShader: WEATHER_VERTEX_SHADER,
          fragmentShader: WEATHER_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: theme === "dark" ? THREE.AdditiveBlending : THREE.NormalBlending,
          uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: pixelRatio },
            uTurbulence: { value: controlsRef.current.turbulence },
            uPointSize: { value: controlsRef.current.pointSize },
            uMorph: { value: 1 },
            uSweepAngle: { value: 0 },
            uLightning: { value: 0 },
            uCycloneSpin: { value: 1 },
            uBlizzardAdvect: { value: 0 },
            uJetWave: { value: 0 },
            uDopplerActive: { value: 0 },
            uPointer: { value: new THREE.Vector3() },
            uPointerStrength: { value: 0 },
            uPointerMode: { value: 0 },
            uPulseOrigin: { value: new THREE.Vector3() },
            uPulseAge: { value: 99 },
            uColorA: { value: new THREE.Color(...pal.a) },
            uColorB: { value: new THREE.Color(...pal.b) },
            uColorC: { value: new THREE.Color(...pal.c) },
            uLightMode: { value: theme === "light" ? 1.0 : 0.0 },
          },
        });

        const points = new THREE.Points(geometry, material);
        scene.add(points);

        let morphProgress = 1;
        triggerMorphRef.current = (nextFormation: SculptorFormation) => {
          const currentPos = posAttr.array as Float32Array;
          const prevTarget = targetAttr.array as Float32Array;
          for (let i = 0; i < currentPos.length; i++) {
            currentPos[i] = currentPos[i] + (prevTarget[i] - currentPos[i]) * morphProgress;
          }
          const nextBuf = computeWeatherFormation(nextFormation, MAX_PARTICLES);
          (targetAttr.array as Float32Array).set(nextBuf.positions);
          (colorAttr.array as Float32Array).set(nextBuf.reflectivity);
          (flagAttr.array as Float32Array).set(nextBuf.dynamicFlag);
          posAttr.needsUpdate = true;
          targetAttr.needsUpdate = true;
          colorAttr.needsUpdate = true;
          flagAttr.needsUpdate = true;
          morphProgress = 0;
        };

        const resize = () => {
          if (!stage) return;
          const w = Math.max(1, stage.clientWidth);
          const h = Math.max(1, stage.clientHeight);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h, false);
        };
        resize();
        const unsubResize = observeResizeDeferred(stage, resize);

        const unsubTheme = subscribeThemeMode((next) => {
          theme = next;
          renderer.setClearColor(next === "light" ? 0xe5edf7 : 0x05080d, 1);
          material.uniforms.uLightMode.value = next === "light" ? 1.0 : 0.0;
          material.blending = next === "dark" ? THREE.AdditiveBlending : THREE.NormalBlending;
          material.needsUpdate = true;
        });

        const raycaster = new THREE.Raycaster();
        const ndc = new THREE.Vector2();
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const hit = new THREE.Vector3();

        let simTime = 0;
        let lastTs = performance.now();
        let fpsAccum = 0;
        let frames = 0;
        let nextAutoFlash = 4.2;

        const tick = (now: number) => {
          if (disposed) return;
          rafId = requestAnimationFrame(tick);

          const rawDt = now - lastTs;
          const dt = Math.min(0.05, Math.max(0.001, rawDt / 1000));
          lastTs = now;
          if (!visible || document.hidden) return;

          const cfg = controlsRef.current;
          if (zoomDeltaRef.current !== 0) {
            camDistance = clamp(camDistance + zoomDeltaRef.current, 7.5, 24);
            zoomDeltaRef.current = 0;
          }
          camera.position.z += (camDistance - camera.position.z) * Math.min(1, dt * 8);

          const isPaused = cfg.paused || reduced;
          if (!isPaused) {
            simTime += dt;
            if (!dragging) yaw += dt * cfg.orbitSpeed;
            if (pulseAge < 3.0) pulseAge += dt;
            if (
              (cfg.formation === "supercell" || cfg.formation === "hurricane") &&
              simTime > nextAutoFlash
            ) {
              lightningIntensity = 0.85;
              nextAutoFlash = simTime + 3.6 + Math.random() * 4.5;
            }
            lightningIntensity *= Math.pow(0.04, dt);
          }
          if (morphProgress < 1) {
            morphProgress = Math.min(1, morphProgress + dt * 1.45);
          }

          points.rotation.y = yaw;
          points.rotation.x = pitch;
          geometry.setDrawRange(0, cfg.particleCount);

          if (pointerStrength > 0.01) {
            ndc.set(pointerNdcX, pointerNdcY);
            raycaster.setFromCamera(ndc, camera);
            if (raycaster.ray.intersectPlane(plane, hit)) {
              const localHit = points.worldToLocal(hit.clone());
              material.uniforms.uPointer.value.lerp(localHit, Math.min(1, dt * 16));
            }
          }

          const palObj = PALETTES[cfg.palette];
          const pCols = theme === "light" ? palObj.light : palObj.dark;
          material.uniforms.uColorA.value.setRGB(...pCols.a);
          material.uniforms.uColorB.value.setRGB(...pCols.b);
          material.uniforms.uColorC.value.setRGB(...pCols.c);
          material.uniforms.uTime.value = simTime;
          material.uniforms.uTurbulence.value = cfg.turbulence;
          material.uniforms.uPointSize.value = cfg.pointSize;
          material.uniforms.uMorph.value = 1 - Math.pow(1 - morphProgress, 3);
          material.uniforms.uSweepAngle.value = (simTime * 1.55) % (Math.PI * 2);
          material.uniforms.uLightning.value = lightningIntensity;

          const lerpRate = Math.min(1, dt * 4);
          const wantSpin = cfg.formation === "supercell" || cfg.formation === "hurricane" ? 1 : 0;
          const wantBliz = cfg.formation === "blizzard" ? 1 : 0;
          const wantJet = cfg.formation === "jetstream" ? 1 : 0;
          const wantDopp = cfg.formation === "doppler" ? 1 : 0;

          material.uniforms.uCycloneSpin.value +=
            (wantSpin - material.uniforms.uCycloneSpin.value) * lerpRate;
          material.uniforms.uBlizzardAdvect.value +=
            (wantBliz - material.uniforms.uBlizzardAdvect.value) * lerpRate;
          material.uniforms.uJetWave.value +=
            (wantJet - material.uniforms.uJetWave.value) * lerpRate;
          material.uniforms.uDopplerActive.value +=
            (wantDopp - material.uniforms.uDopplerActive.value) * lerpRate;

          material.uniforms.uPointerStrength.value +=
            (pointerStrength - material.uniforms.uPointerStrength.value) * Math.min(1, dt * 8);
          material.uniforms.uPointerMode.value =
            cfg.pointerMode === "vortex" ? 0 : cfg.pointerMode === "updraft" ? 1 : 2;
          material.uniforms.uPulseOrigin.value.set(...pulseOrigin);
          material.uniforms.uPulseAge.value = pulseAge;

          renderer.render(scene, camera);

          frames++;
          fpsAccum += dt;
          if (fpsAccum >= 0.3) {
            const fps = isPaused ? 0 : Math.round(frames / fpsAccum);
            const avgMs = (fpsAccum * 1000) / Math.max(1, frames);
            setFpsReadout(fps);
            drawScope(avgMs);
            frames = 0;
            fpsAccum = 0;
          }
        };

        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);

        cleanupFn = () => {
          unsubResize();
          unsubTheme();
          geometry.dispose();
          material.dispose();
          renderer.dispose();
        };
        return;
      } catch {
        // Fallback below
      }

      if (disposed || !stage || !canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      setRendererType("Canvas2D");

      let currentBuf = computeWeatherFormation(controlsRef.current.formation, 1600);
      triggerMorphRef.current = (next) => {
        currentBuf = computeWeatherFormation(next, 1600);
      };

      let width = 1;
      let height = 1;
      const resize2D = () => {
        if (!stage || !canvas || !ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = Math.max(1, stage.clientWidth);
        height = Math.max(1, stage.clientHeight);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize2D();
      const unsubResize2D = observeResizeDeferred(stage, resize2D);

      let lastTs = performance.now();
      const tick2D = (now: number) => {
        if (disposed) return;
        rafId = requestAnimationFrame(tick2D);
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        if (!visible || document.hidden) return;
        const cfg = controlsRef.current;
        if (!cfg.paused && !reduced && !dragging) yaw += dt * cfg.orbitSpeed;

        ctx.clearRect(0, 0, width, height);
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const fov = Math.min(width, height) * 1.1;
        const palObj = PALETTES[cfg.palette];
        const pal = theme === "light" ? palObj.light : palObj.dark;

        for (let i = 0; i < 1600; i++) {
          const i3 = i * 3;
          const x = currentBuf.positions[i3];
          const y = currentBuf.positions[i3 + 1];
          const z = currentBuf.positions[i3 + 2];
          const rx = x * cosY - z * sinY;
          const rz = x * sinY + z * cosY + camDistance;
          if (rz <= 1) continue;
          const s = fov / rz;
          const sx = width * 0.5 + rx * s;
          const sy = height * 0.5 - y * s;
          const m = currentBuf.reflectivity[i];
          const col = m > 0.65 ? pal.c : m > 0.32 ? pal.b : pal.a;
          ctx.fillStyle = `rgb(${Math.round(col[0] * 255)},${Math.round(col[1] * 255)},${Math.round(col[2] * 255)})`;
          ctx.globalAlpha = clamp(1.1 - rz / 28, 0.25, 0.9);
          ctx.beginPath();
          ctx.arc(sx, sy, 1.8 * cfg.pointSize, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      };
      rafId = requestAnimationFrame(tick2D);
      cleanupFn = () => unsubResize2D();
    }

    initThree();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      unsubVisible();
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      stage.removeEventListener("pointerleave", onLeave);
      cleanupFn?.();
    };
  }, []);

  const handleSelectFormation = (next: SculptorFormation) => {
    setFormation(next);
    triggerMorphRef.current?.(next);
  };

  const activeMeta = FORMATIONS.find((f) => f.id === formation) ?? FORMATIONS[0];

  return (
    <div>
      <div className="pill-group" style={{ marginBottom: "1rem" }}>
        {FORMATIONS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={formation === f.id ? "pill pill--active" : "pill"}
            onClick={() => handleSelectFormation(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="lab-studio">
        <div ref={stageRef} className="lab-stage">
          <canvas
            ref={canvasRef}
            aria-label={`Interactive 3D weather GPU particle studio running ${activeMeta.label}`}
          />

          <div className="topo-overlay-bar">
            <span className="status-pill status-pill--cyan">
              {rendererType} · {(particleCount / 1000).toFixed(0)}k particles · Drag to orbit
            </span>
            <div className="pill-group">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => strikeTriggerRef.current?.()}
              >
                Lightning / Gust ⚡
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  zoomDeltaRef.current = -2.0;
                }}
                aria-label="Zoom in"
              >
                +
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  zoomDeltaRef.current = 2.0;
                }}
                aria-label="Zoom out"
              >
                −
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? "Play" : "Pause"}
              </button>
            </div>
          </div>

          <div className="lab-stage__hud">
            <span>{activeMeta.equation}</span>
            <span className="tabular" style={{ color: "var(--accent)" }}>
              {paused ? "PAUSED" : `${fpsReadout} FPS`}
            </span>
          </div>
        </div>

        <aside className="lab-sidebar" aria-label="Atmospheric shader parameters">
          <div className="panel__header">
            <span>Atmospheric GPU Controls</span>
            <span className="mono">{PALETTES[palette].label}</span>
          </div>

          <div className="slider-row">
            <div className="slider-row__head">
              <label htmlFor="sculptor-count">Hydrometeor / Particle Count</label>
              <span className="tabular">{particleCount.toLocaleString()}</span>
            </div>
            <input
              id="sculptor-count"
              type="range"
              min={12000}
              max={60000}
              step={4000}
              value={particleCount}
              onChange={(e) => setParticleCount(Number(e.target.value))}
            />
          </div>

          <div className="slider-row">
            <div className="slider-row__head">
              <label htmlFor="sculptor-turb">Wind Shear / Turbulence</label>
              <span className="tabular">{turbulence.toFixed(2)}</span>
            </div>
            <input
              id="sculptor-turb"
              type="range"
              min={0}
              max={1.8}
              step={0.05}
              value={turbulence}
              onChange={(e) => setTurbulence(Number(e.target.value))}
            />
          </div>

          <div className="slider-row">
            <div className="slider-row__head">
              <label htmlFor="sculptor-size">Particle Bloom Scale</label>
              <span className="tabular">{pointSize.toFixed(2)}×</span>
            </div>
            <input
              id="sculptor-size"
              type="range"
              min={0.6}
              max={2.4}
              step={0.05}
              value={pointSize}
              onChange={(e) => setPointSize(Number(e.target.value))}
            />
          </div>

          <div className="slider-row">
            <div className="slider-row__head">
              <label htmlFor="sculptor-orbit">Auto-Orbit Angular Speed</label>
              <span className="tabular">{orbitSpeed.toFixed(2)} rad/s</span>
            </div>
            <input
              id="sculptor-orbit"
              type="range"
              min={0}
              max={1.6}
              step={0.05}
              value={orbitSpeed}
              onChange={(e) => setOrbitSpeed(Number(e.target.value))}
            />
          </div>

          <div>
            <div className="slider-row__head" style={{ marginBottom: "0.45rem" }}>
              <span>3D Cursor Wind Force</span>
            </div>
            <div className="pill-group">
              {(["vortex", "updraft", "gust"] as PointerForceMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={pointerMode === mode ? "pill pill--active" : "pill"}
                  onClick={() => setPointerMode(mode)}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="slider-row__head" style={{ marginBottom: "0.45rem" }}>
              <span>Meteorological Color Ramp</span>
            </div>
            <div className="pill-group">
              {(Object.keys(PALETTES) as PaletteId[]).map((pId) => (
                <button
                  key={pId}
                  type="button"
                  className={palette === pId ? "pill pill--active" : "pill"}
                  onClick={() => setPalette(pId)}
                >
                  {PALETTES[pId].label}
                </button>
              ))}
            </div>
          </div>

          <div className="sparkline-box">
            <div className="slider-row__head" style={{ marginBottom: "0.3rem" }}>
              <span>Frame-Time Oscilloscope</span>
              <span className="dim">16.6ms target</span>
            </div>
            <canvas ref={scopeCanvasRef} aria-hidden="true" />
          </div>
        </aside>
      </div>

      <details className="code-drawer">
        <summary>Inspect live weather GLSL shaders ({particleCount.toLocaleString()} GPU vertices)</summary>
        <pre>
          <code>{`// === WEATHER VERTEX SHADER ===\n${WEATHER_VERTEX_SHADER.trim()}\n\n// === WEATHER FRAGMENT SHADER ===\n${WEATHER_FRAGMENT_SHADER.trim()}`}</code>
        </pre>
      </details>
    </div>
  );
}
