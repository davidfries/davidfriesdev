import { useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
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

interface StormLandmark {
  id: string;
  name: string;
  lat: number;
  lon: number;
  kind: string;
}

interface StormWaterway {
  id: string;
  name: string;
  kind: "creek" | "highway";
  coords: Array<[number, number]>;
}

interface HailCoreSample {
  lon: number;
  lat: number;
  peakLon: number;
  peakLat: number;
  maxDbz: number;
  hailCoreCells?: number;
  giantHailCells?: number;
  estHailInches: number;
  updraftStrength?: number;
  hailStrength?: number;
}

interface StormRadarFrameRaw {
  validUtc: string;
  maxDbz: number;
  severeCells: number;
  hailCoreCells: number;
  giantHailCells: number;
  activeCells: number;
  hailCore: HailCoreSample | null;
  dbzB64: string;
  srmIndex: number;
}

interface StormSrmFrameRaw {
  validUtc: string;
  dataB64: string;
}

interface HailTrackPoint {
  validUtc: string;
  lon: number;
  lat: number;
  maxDbz: number;
  hailCoreCells: number;
  giantHailCells: number;
  estHailInches: number;
  updraftStrength: number;
  hailStrength: number;
}

interface StormWarning {
  id: string;
  phenomena: "TO" | "SV" | "FA";
  phenomenaLabel: string;
  eventId: number;
  issueUtc: string;
  expireUtc: string;
  windTag: string | null;
  hailTag: string | null;
  polygon: Array<[number, number]>;
}

interface StormLsr {
  validUtc: string;
  lat: number;
  lon: number;
  typeCode: string;
  typeText: string;
  magnitude: number | null;
  unit: string | null;
  city: string;
  state: string;
  remark: string;
}

interface StormMetar {
  validUtc: string;
  tempF: number | null;
  dewpointF: number | null;
  windDirDeg: number | null;
  windKt: number | null;
  gustKt: number | null;
  altimeterInHg: number | null;
  mslpHpa: number | null;
  visibilityMi: number | null;
  wxCodes: string | null;
  rawMetar: string;
}

interface StormEra5Hour {
  validUtc: string;
  tempC: number;
  dewpointC: number;
  mslpHpa: number;
  wind10mKmh: number;
  windDir10mDeg: number;
  wind100mKmh: number;
  windDir100mDeg: number;
  gust10mKmh: number;
  precipMm: number;
}

interface UpperAirHour {
  validUtc: string;
  tempC: number;
  dewpointC: number;
  dewpointF: number;
  capeJkg: number;
  surfacePressureHpa: number;
  pwatMm: number;
  pwatIn: number;
  t700C: number;
  t500C: number;
  lapse700to500Ckm: number;
  shearSfc500Kt: number;
  shear700to500Kt: number;
  shearSfc250Kt: number;
  wind10mDirDeg: number;
  wind10mKt: number;
  wind700DirDeg: number;
  wind700Kt: number;
  wind500DirDeg: number;
  wind500Kt: number;
  wind250DirDeg: number;
  wind250Kt: number;
}

interface LongmontHailRawDataset {
  event: {
    id: string;
    title: string;
    subtitle: string;
    date: string;
    utcDate: string;
    wfo: string;
    radarSite: string;
    radarLat: number;
    radarLon: number;
    timezoneLabel: string;
  };
  bounds: {
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
    cols: number;
    rows: number;
  };
  landmarks: StormLandmark[];
  waterways: StormWaterway[];
  frames: StormRadarFrameRaw[];
  srmFrames: StormSrmFrameRaw[];
  hailTrack: HailTrackPoint[];
  warnings: StormWarning[];
  lsrReports: StormLsr[];
  metars: StormMetar[];
  era5Hourly: StormEra5Hour[];
  upperAirHourly: UpperAirHour[];
  sources: string[];
}

interface DecodedFrame extends StormRadarFrameRaw {
  validMs: number;
  dbz: Uint8Array;
}

interface DecodedSrmFrame extends StormSrmFrameRaw {
  validMs: number;
  srm: Uint8Array;
}

interface DecodedHailTrackPoint extends HailTrackPoint {
  validMs: number;
}

interface DecodedDataset extends LongmontHailRawDataset {
  decodedFrames: DecodedFrame[];
  decodedSrm: DecodedSrmFrame[];
  decodedHailTrack: DecodedHailTrackPoint[];
}

type RadarProduct = "dbz" | "hail" | "srm";
type CameraPresetId = "iso" | "core" | "anatomy" | "top";

const WORLD_W = 10.6;
const WORLD_D = 8.5;
const MAX_POOL = 34000;
const UPDRAFT_COUNT = 1800;
const HAIL_SHAFT_COUNT = 1500;
const HELIX_STEPS = 72;

const INFLOW_OFFSET_X = 0.44;
const INFLOW_OFFSET_Z = 0.34;
const TILT_DX = -0.38;
const TILT_DZ = -0.3;

const BOOKMARKS = [
  { id: "genesis", label: "03:47Z Foothills Genesis", hhmm: "03:47" },
  { id: "tower", label: "04:07Z Updraft Building", hhmm: "04:07" },
  { id: "ignition", label: "04:20Z Hail Core Ignition", hhmm: "04:20" },
  { id: "surge", label: '04:50Z 1.75" Longmont', hhmm: "04:50" },
  { id: "peak", label: "05:06Z 73 dBZ Peak Core", hhmm: "05:06" },
  { id: "giant", label: '05:16Z 2.00"+ Giant Hail', hhmm: "05:16" },
];

const EXPLAINER_STAGES: Array<{
  id: string;
  windowLabel: string;
  tag: string;
  title: string;
  body: string;
  startUtc: string;
  endUtc: string;
  jumpHhmm: string;
  preset: CameraPresetId;
  product?: RadarProduct;
}> = [
  {
    id: "genesis",
    windowLabel: "03:42Z–04:17Z",
    tag: "Stage 1",
    title: "1. Smooth Foothills Genesis",
    body: "Easterly/SE upslope pushed 48–53°F dew points up the Boulder foothills, gradually building cumulus towers from 35 dBZ at 03:47Z to 58 dBZ by 04:17Z.",
    startUtc: "2023-05-10T03:42:00Z",
    endUtc: "2023-05-10T04:18:59Z",
    jumpHhmm: "04:07",
    preset: "iso",
  },
  {
    id: "tilt",
    windowLabel: "04:20Z–04:48Z",
    tag: "Stage 2",
    title: "2. Hail Core Ignition & Tilted Updraft",
    body: "30–35 kt vertical wind shear tilted the rotating updraft downshear, keeping warm SE inflow separated from falling precipitation as the hail core ignited at 04:20Z (64 dBZ).",
    startUtc: "2023-05-10T04:19:00Z",
    endUtc: "2023-05-10T04:48:59Z",
    jumpHhmm: "04:20",
    preset: "anatomy",
    product: "hail",
  },
  {
    id: "vault",
    windowLabel: "04:50Z–05:13Z",
    tag: "Stage 3",
    title: "3. 73 dBZ Hail Vault & CC Drop",
    body: "PWAT surged past 1.00\", feeding supercooled water into the −10°C to −30°C Hail Growth Zone. Tumbling 2\"+ stones spiked reflectivity to 73 dBZ and caused a dual-pol CC drop.",
    startUtc: "2023-05-10T04:49:00Z",
    endUtc: "2023-05-10T05:14:59Z",
    jumpHhmm: "05:06",
    preset: "anatomy",
    product: "hail",
  },
  {
    id: "fallout",
    windowLabel: "05:16Z–05:55Z",
    tag: "Stage 4",
    title: '4. Back-Building & 2.00"+ Fallout',
    body: "Western-flank regeneration slowed eastward exit across Longmont, Erie & Frederick, unloading 2.00\" hen-egg hail deep enough to shovel and cooling KLMO 10°F.",
    startUtc: "2023-05-10T05:15:00Z",
    endUtc: "2023-05-10T06:00:00Z",
    jumpHhmm: "05:16",
    preset: "core",
  },
];

const INGREDIENTS_CARDS: Array<{
  title: string;
  metric: string;
  body: string;
}> = [
  {
    title: "Correlation Coefficient (CC / ρhv)",
    metric: "~0.84–0.93 Hail Drop",
    body: "Pure rain drops share uniform shape (CC ~0.98–0.99). Wet, irregular, tumbling 2.00\"+ hailstones scatter radar pulses differently in H/V polarizations, producing a localized CC drop inside 65–73 dBZ cores (distinct from <0.75 tornado debris).",
  },
  {
    title: "Precipitable Water (PWAT)",
    metric: '0.80" → 1.06" (~200% Norm)',
    body: "Total column moisture surged from 20.3 mm (0.80\") at 04Z to 27.0 mm (1.06\") by 06Z — roughly double early-May norms at 5,050 ft. High PWAT saturated the updraft with supercooled liquid water for rapid wet-growth hail layering.",
  },
  {
    title: "Wind Directions & Clockwise Veering",
    metric: "ENE/SE Sfc → SSW/SW Aloft",
    body: "Winds veered ~130° clockwise with height: ENE–ESE (73°–103°) upslope at the surface into a 23 kt SE (133°) 700 hPa low-level jet, turning SSW (199°–206°, 29–33 kt) at 500 hPa and SW (208°–222°, 38–44 kt) at 250 hPa.",
  },
  {
    title: "Vertical Wind Shear",
    metric: "30–35 kt Sfc–500 · 49 kt Deep",
    body: "Strong speed and directional shear curved the hodograph to spin up a rotating supercell updraft and tilted the convective tower downshear, dropping heavy hail north/west of the warm SE inflow instead of choking the cell.",
  },
  {
    title: "Dew Points & Instability",
    metric: "Td 48° → 55°F · 1,900 J/kg CAPE",
    body: "Rich Front Range dew points (48.6°F rising to 53–55°F at 5,050 ft, equal to ~60°F+ moisture at sea level) under −13.5°C 500 hPa air (~8°C/km lapse rate) built 1,900 J/kg CAPE and sustained elevated nocturnal hail growth past 11 PM MDT.",
  },
];

const STORM_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uLightMode;
  uniform float uLightning;

  attribute float aNorm;
  attribute float aAlpha;
  attribute float aSeed;
  attribute float aCore;

  varying float vNorm;
  varying float vAlpha;
  varying float vDepth;
  varying float vFlash;
  varying float vRole;

  void main() {
    vec3 pos = position;

    float role = 0.0;
    if (aCore > 3.5) role = 4.0;
    else if (aCore > 2.5) role = 3.0;
    else if (aCore > 1.5) role = 2.0;

    float coreWeight = role < 1.0 ? clamp(aCore, 0.0, 1.0) : 0.8;
    float phase = aSeed * 6.2831853 + uTime * (1.25 + coreWeight * 2.3);

    if (role < 1.0) {
      pos.x += (0.011 + coreWeight * 0.032) * cos(phase * 0.85);
      pos.y += (0.014 + coreWeight * 0.045) * sin(phase);
      pos.z += (0.011 + coreWeight * 0.028) * sin(phase * 1.15);
    } else if (role < 2.5) {
      pos.x += 0.014 * cos(phase * 1.7);
      pos.y += 0.016 * sin(phase * 1.9);
      pos.z += 0.014 * sin(phase * 1.5);
    }

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float camDist = max(1.0, -mvPos.z);
    float themeScale = mix(1.0, 0.88, uLightMode);
    float sizeFactor = mix(1.85, 3.05, coreWeight) * (0.76 + aSeed * 0.62);
    if (role > 1.5 && role < 2.5) {
      sizeFactor = 2.4 * (0.72 + aSeed * 0.62);
    } else if (role >= 2.5) {
      sizeFactor = 2.75 * (0.75 + aSeed * 0.55);
    }

    gl_PointSize = aAlpha > 0.01
      ? clamp(sizeFactor * themeScale * uPixelRatio * (13.0 / camDist), 1.6, 16.0)
      : 0.0;

    vNorm = aNorm;
    vAlpha = aAlpha;
    vDepth = clamp(camDist / 26.0, 0.0, 1.0);
    vFlash = role < 1.0 ? uLightning * coreWeight * step(0.84, aSeed) : 0.0;
    vRole = role;
  }
`;

const STORM_FRAGMENT_SHADER = /* glsl */ `
  uniform float uLightMode;
  uniform float uProductMode;

  varying float vNorm;
  varying float vAlpha;
  varying float vDepth;
  varying float vFlash;
  varying float vRole;

  vec3 dbzRamp(float t, float light) {
    vec3 cyan = light > 0.5 ? vec3(0.01, 0.56, 0.84) : vec3(0.18, 0.80, 0.96);
    vec3 green = light > 0.5 ? vec3(0.04, 0.66, 0.34) : vec3(0.10, 0.84, 0.44);
    vec3 yellow = light > 0.5 ? vec3(0.92, 0.58, 0.02) : vec3(0.98, 0.82, 0.14);
    vec3 red = light > 0.5 ? vec3(0.86, 0.12, 0.16) : vec3(0.98, 0.24, 0.26);
    vec3 magenta = light > 0.5 ? vec3(0.76, 0.08, 0.72) : vec3(0.96, 0.36, 0.94);
    vec3 hailIce = light > 0.5 ? vec3(0.58, 0.10, 0.72) : vec3(0.99, 0.88, 1.0);

    if (t < 0.26) return mix(cyan, green, t / 0.26);
    if (t < 0.52) return mix(green, yellow, (t - 0.26) / 0.26);
    if (t < 0.74) return mix(yellow, red, (t - 0.52) / 0.22);
    if (t < 0.92) return mix(red, magenta, (t - 0.74) / 0.18);
    return mix(magenta, hailIce, clamp((t - 0.92) / 0.08, 0.0, 1.0));
  }

  vec3 srmRamp(float t, float light) {
    vec3 brightIn = light > 0.5 ? vec3(0.02, 0.74, 0.34) : vec3(0.08, 0.96, 0.44);
    vec3 darkIn = light > 0.5 ? vec3(0.04, 0.48, 0.26) : vec3(0.05, 0.60, 0.28);
    vec3 neutral = light > 0.5 ? vec3(0.45, 0.52, 0.60) : vec3(0.46, 0.52, 0.58);
    vec3 darkOut = light > 0.5 ? vec3(0.74, 0.12, 0.14) : vec3(0.72, 0.12, 0.12);
    vec3 brightOut = light > 0.5 ? vec3(0.94, 0.12, 0.20) : vec3(1.0, 0.22, 0.24);
    vec3 alias = light > 0.5 ? vec3(0.58, 0.08, 0.76) : vec3(0.82, 0.26, 0.96);

    if (t < 0.40) return mix(brightIn, darkIn, t / 0.40);
    if (t < 0.54) return neutral;
    if (t < 0.92) return mix(darkOut, brightOut, (t - 0.54) / 0.38);
    return alias;
  }

  vec3 updraftRamp(float t, float light) {
    vec3 baseCol = light > 0.5 ? vec3(0.02, 0.62, 0.58) : vec3(0.13, 0.88, 0.80);
    vec3 midCol = light > 0.5 ? vec3(0.86, 0.48, 0.02) : vec3(0.99, 0.74, 0.18);
    vec3 hgzCol = light > 0.5 ? vec3(0.62, 0.12, 0.78) : vec3(0.98, 0.86, 1.0);
    if (t < 0.45) return mix(baseCol, midCol, t / 0.45);
    return mix(midCol, hgzCol, clamp((t - 0.45) / 0.55, 0.0, 1.0));
  }

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float darkBokeh = pow(1.0 - d * 2.0, 1.45);
    float lightDisc = smoothstep(0.5, 0.14, d);
    float shape = mix(darkBokeh, lightDisc, uLightMode);
    if (vRole > 1.5) {
      shape = smoothstep(0.5, 0.08, d);
    }

    vec3 col;
    if (vRole > 3.5) {
      col = updraftRamp(vNorm, uLightMode);
    } else if (vRole > 2.5) {
      vec3 inflowA = uLightMode > 0.5 ? vec3(0.02, 0.58, 0.44) : vec3(0.08, 0.88, 0.62);
      vec3 inflowB = uLightMode > 0.5 ? vec3(0.01, 0.56, 0.78) : vec3(0.22, 0.86, 0.98);
      col = mix(inflowA, inflowB, clamp(vNorm, 0.0, 1.0));
    } else if (vRole > 1.5) {
      vec3 iceBright = uLightMode > 0.5 ? vec3(0.68, 0.10, 0.78) : vec3(0.98, 0.92, 1.0);
      vec3 iceCore = uLightMode > 0.5 ? vec3(0.86, 0.16, 0.64) : vec3(0.95, 0.48, 0.98);
      col = mix(iceCore, iceBright, clamp(vNorm, 0.0, 1.0));
    } else if (uProductMode > 0.5 && uProductMode < 1.5) {
      col = srmRamp(vNorm, uLightMode);
    } else {
      col = dbzRamp(vNorm, uLightMode);
    }

    vec3 lightningCol = vec3(0.96, 0.98, 1.0);
    col = mix(col, lightningCol, clamp(vFlash * 0.85, 0.0, 0.85));

    float depthFade = uLightMode > 0.5 ? mix(0.94, 0.54, vDepth) : mix(0.96, 0.50, vDepth);
    float alpha = clamp(shape * vAlpha * depthFade, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

function decodeB64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function lonToX(lon: number, bounds: LongmontHailRawDataset["bounds"]): number {
  return ((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon) - 0.5) * WORLD_W;
}

function latToZ(lat: number, bounds: LongmontHailRawDataset["bounds"]): number {
  return ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat) - 0.5) * WORLD_D;
}

function degToCompass(deg: number): string {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round(((deg % 360) / 22.5)) % 16];
}

function interpolateHailTrack(
  hailTrack: DecodedHailTrackPoint[],
  currentMs: number
): {
  lon: number;
  lat: number;
  maxDbz: number;
  estHailInches: number;
  hailCoreCells: number;
  updraftStrength: number;
  hailStrength: number;
  progress: number;
} | null {
  if (!hailTrack.length) return null;
  const firstMs = hailTrack[0].validMs;
  if (currentMs < firstMs) return null;

  const last = hailTrack[hailTrack.length - 1];
  const progress = clamp((currentMs - firstMs) / Math.max(1, last.validMs - firstMs), 0, 1);

  if (currentMs >= last.validMs) {
    return {
      lon: last.lon,
      lat: last.lat,
      maxDbz: last.maxDbz,
      estHailInches: last.estHailInches,
      hailCoreCells: last.hailCoreCells,
      updraftStrength: last.updraftStrength ?? 1,
      hailStrength: last.hailStrength ?? 1,
      progress: 1,
    };
  }

  for (let i = 0; i < hailTrack.length - 1; i++) {
    const a = hailTrack[i];
    const b = hailTrack[i + 1];
    if (currentMs >= a.validMs && currentMs <= b.validMs) {
      const t = (currentMs - a.validMs) / Math.max(1, b.validMs - a.validMs);
      return {
        lon: a.lon + (b.lon - a.lon) * t,
        lat: a.lat + (b.lat - a.lat) * t,
        maxDbz: Math.round(a.maxDbz + (b.maxDbz - a.maxDbz) * t),
        estHailInches:
          Math.round((a.estHailInches + (b.estHailInches - a.estHailInches) * t) * 20) / 20,
        hailCoreCells: Math.round(a.hailCoreCells + (b.hailCoreCells - a.hailCoreCells) * t),
        updraftStrength:
          (a.updraftStrength ?? clamp((a.maxDbz - 32) / 36, 0, 1)) * (1 - t) +
          (b.updraftStrength ?? clamp((b.maxDbz - 32) / 36, 0, 1)) * t,
        hailStrength:
          (a.hailStrength ?? clamp((a.maxDbz - 56) / 14, 0, 1)) * (1 - t) +
          (b.hailStrength ?? clamp((b.maxDbz - 56) / 14, 0, 1)) * t,
        progress,
      };
    }
  }

  return null;
}

function formatUtcAndMdt(ms: number): { utc: string; mdt: string } {
  const d = new Date(ms);
  const utcH = String(d.getUTCHours()).padStart(2, "0");
  const utcM = String(d.getUTCMinutes()).padStart(2, "0");
  const mdtDate = new Date(ms - 6 * 3600 * 1000);
  const h24 = mdtDate.getUTCHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const m = String(mdtDate.getUTCMinutes()).padStart(2, "0");
  return {
    utc: `${utcH}:${utcM}Z`,
    mdt: `${h12}:${m} ${ampm} MDT`,
  };
}

function srmCodeToNorm(code: number): { norm: number; strength: number } {
  if (code >= 1 && code <= 6) {
    return {
      norm: 0.04 + ((code - 1) / 5) * 0.34,
      strength: 1 - (code - 1) / 6,
    };
  }
  if (code === 7 || code === 8) {
    return { norm: 0.47, strength: 0.18 };
  }
  if (code >= 9 && code <= 14) {
    return {
      norm: 0.58 + ((code - 9) / 5) * 0.33,
      strength: (code - 8) / 6,
    };
  }
  if (code === 15) {
    return { norm: 0.97, strength: 1.0 };
  }
  return { norm: 0.47, strength: 0 };
}

function writeSwathColor(buf: Uint8Array, off: number, peakDbz: number) {
  if (peakDbz < 55) {
    buf[off] = 0;
    buf[off + 1] = 0;
    buf[off + 2] = 0;
    buf[off + 3] = 0;
    return;
  }
  if (peakDbz < 60) {
    buf[off] = 245;
    buf[off + 1] = 158;
    buf[off + 2] = 11;
    buf[off + 3] = 90;
  } else if (peakDbz < 65) {
    buf[off] = 192;
    buf[off + 1] = 38;
    buf[off + 2] = 211;
    buf[off + 3] = 160;
  } else if (peakDbz < 69) {
    buf[off] = 232;
    buf[off + 1] = 75;
    buf[off + 2] = 249;
    buf[off + 3] = 208;
  } else {
    buf[off] = 253;
    buf[off + 1] = 186;
    buf[off + 2] = 248;
    buf[off + 3] = 236;
  }
}

export function LongmontHail3D() {
  const [dataset, setDataset] = useState<DecodedDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [timelinePos, setTimelinePos] = useState<number>(2); // 03:52Z smooth genesis start
  const [playing, setPlaying] = useState<boolean>(true);
  const [playSpeed, setPlaySpeed] = useState<number>(1);
  const [product, setProduct] = useState<RadarProduct>("dbz");
  const [minDbz, setMinDbz] = useState<number>(20);
  const [heightScale, setHeightScale] = useState<number>(1.3);
  const [showUpdraft, setShowUpdraft] = useState<boolean>(true);
  const [showSwath, setShowSwath] = useState<boolean>(true);
  const [showHailTrack, setShowHailTrack] = useState<boolean>(true);
  const [showWarnings, setShowWarnings] = useState<boolean>(true);
  const [showLsrs, setShowLsrs] = useState<boolean>(true);
  const [showLandmarks, setShowLandmarks] = useState<boolean>(true);
  const [rendererMode, setRendererMode] = useState<"WebGL2" | "Canvas2D">("WebGL2");
  const [fps, setFps] = useState<number>(60);
  const [activeParticleCount, setActiveParticleCount] = useState<number>(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const coreBadgeRef = useRef<HTMLDivElement | null>(null);
  const inflowTagRef = useRef<HTMLDivElement | null>(null);
  const updraftTagRef = useRef<HTMLDivElement | null>(null);
  const shaftTagRef = useRef<HTMLDivElement | null>(null);
  const setCameraPresetRef = useRef<((preset: CameraPresetId) => void) | null>(null);
  const timelineRef = useRef<number>(2);

  const controlsRef = useRef({
    playing: true,
    playSpeed: 1,
    product: "dbz" as RadarProduct,
    minDbz: 20,
    heightScale: 1.3,
    showUpdraft: true,
    showSwath: true,
    showHailTrack: true,
    showWarnings: true,
    showLsrs: true,
    showLandmarks: true,
    needsRebuild: true,
  });

  useEffect(() => {
    const prev = controlsRef.current;
    const visualChanged =
      prev.product !== product ||
      prev.minDbz !== minDbz ||
      Math.abs(prev.heightScale - heightScale) > 0.001 ||
      prev.showUpdraft !== showUpdraft ||
      prev.showSwath !== showSwath ||
      prev.showHailTrack !== showHailTrack ||
      prev.showWarnings !== showWarnings ||
      prev.showLsrs !== showLsrs;
    controlsRef.current = {
      playing,
      playSpeed,
      product,
      minDbz,
      heightScale,
      showUpdraft,
      showSwath,
      showHailTrack,
      showWarnings,
      showLsrs,
      showLandmarks,
      needsRebuild: prev.needsRebuild || visualChanged,
    };
  }, [
    playing,
    playSpeed,
    product,
    minDbz,
    heightScale,
    showUpdraft,
    showSwath,
    showHailTrack,
    showWarnings,
    showLsrs,
    showLandmarks,
  ]);

  useEffect(() => {
    timelineRef.current = timelinePos;
    controlsRef.current.needsRebuild = true;
  }, [timelinePos]);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setPlaying(false);
    }
    let cancelled = false;

    fetch("/data/longmont-2023-05-09.json")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<LongmontHailRawDataset>;
      })
      .then((raw) => {
        if (cancelled) return;
        const decodedFrames: DecodedFrame[] = raw.frames.map((f) => ({
          ...f,
          validMs: Date.parse(f.validUtc),
          dbz: decodeB64Bytes(f.dbzB64),
        }));
        const decodedSrm: DecodedSrmFrame[] = raw.srmFrames.map((s) => ({
          ...s,
          validMs: Date.parse(s.validUtc),
          srm: decodeB64Bytes(s.dataB64),
        }));
        const decodedHailTrack: DecodedHailTrackPoint[] = raw.hailTrack.map((h) => ({
          ...h,
          validMs: Date.parse(h.validUtc),
        }));

        // Start cleanly at 03:52Z so users watch the entire smooth foothills genesis -> 04:20Z -> 73 dBZ lifecycle
        const genesisIdx = decodedFrames.findIndex((f) => f.validUtc.includes("03:52"));
        const initialIdx = genesisIdx >= 0 ? genesisIdx : 1;
        timelineRef.current = initialIdx;
        setTimelinePos(initialIdx);
        setDataset({
          ...raw,
          decodedFrames,
          decodedSrm,
          decodedHailTrack,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Failed to load Longmont storm JSON");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const currentState = useMemo(() => {
    if (!dataset || !dataset.decodedFrames.length) return null;
    const frames = dataset.decodedFrames;
    const clampedPos = clamp(timelinePos, 0, frames.length - 1);
    const i0 = Math.floor(clampedPos);
    const i1 = Math.min(frames.length - 1, Math.ceil(clampedPos));
    const frac = clampedPos - i0;
    const f0 = frames[i0];
    const f1 = frames[i1];
    const currentMs = f0.validMs + (f1.validMs - f0.validMs) * frac;
    const formatted = formatUtcAndMdt(currentMs);
    const nearestFrame = frac < 0.5 ? f0 : f1;
    const maxDbz = Math.round(f0.maxDbz * (1 - frac) + f1.maxDbz * frac);
    const hailCoreCells = Math.round(f0.hailCoreCells * (1 - frac) + f1.hailCoreCells * frac);
    const giantHailCells = Math.round(f0.giantHailCells * (1 - frac) + f1.giantHailCells * frac);

    const activeWarnings = dataset.warnings.filter((w) => {
      const s = Date.parse(w.issueUtc);
      const e = Date.parse(w.expireUtc);
      return currentMs >= s && currentMs <= e;
    });

    const activeHailCore = interpolateHailTrack(dataset.decodedHailTrack, currentMs);

    const unlockedLsrs = dataset.lsrReports
      .filter((r) => Date.parse(r.validUtc) <= currentMs)
      .reverse();

    let maxVerifiedHailIn = 0;
    for (const r of unlockedLsrs) {
      if (r.typeCode === "H" && r.magnitude && r.magnitude > maxVerifiedHailIn) {
        maxVerifiedHailIn = r.magnitude;
      }
    }

    let latestMetar = dataset.metars[0] ?? null;
    for (const m of dataset.metars) {
      if (Date.parse(m.validUtc) <= currentMs) latestMetar = m;
    }

    const upperList = dataset.upperAirHourly || [];
    let nearestUpperAir = upperList[0] ?? null;
    let bestUpperDiff = Infinity;
    for (const u of upperList) {
      const diff = Math.abs(Date.parse(u.validUtc) - currentMs);
      if (diff < bestUpperDiff) {
        bestUpperDiff = diff;
        nearestUpperAir = u;
      }
    }
    const peakPrestormCape = upperList.reduce(
      (mx, u) => (u.capeJkg > mx ? u.capeJkg : mx),
      0
    );

    // Modeled expected Dual-Pol Correlation Coefficient (rho_hv) inside core
    let estCc = "0.99 (Rain)";
    if (maxDbz >= 68) {
      estCc = "0.84–0.90 (Hail Drop)";
    } else if (maxDbz >= 62) {
      estCc = "0.89–0.94 (Wet Hail)";
    } else if (maxDbz >= 55) {
      estCc = "0.95–0.97 (Mixed)";
    }

    return {
      currentMs,
      ...formatted,
      nearestFrame,
      maxDbz,
      hailCoreCells,
      giantHailCells,
      activeWarnings,
      activeHailCore,
      unlockedLsrs: unlockedLsrs.slice(0, 7),
      totalUnlockedLsrs: unlockedLsrs.length,
      maxVerifiedHailIn,
      latestMetar,
      nearestUpperAir,
      peakPrestormCape,
      estCc,
      srmUtc: dataset.decodedSrm[nearestFrame.srmIndex]?.validUtc ?? nearestFrame.validUtc,
    };
  }, [dataset, timelinePos]);

  const sparkline = useMemo(() => {
    if (!dataset?.decodedFrames.length) return null;
    const w = 260;
    const h = 68;
    const padX = 6;
    const padY = 8;
    const frames = dataset.decodedFrames;
    const n = frames.length;
    const minDbzPlot = 30;
    const maxDbzPlot = 76;

    const toX = (i: number) => padX + (i / Math.max(1, n - 1)) * (w - padX * 2);
    const toY = (dbz: number) =>
      h -
      padY -
      (clamp(dbz - minDbzPlot, 0, maxDbzPlot - minDbzPlot) / (maxDbzPlot - minDbzPlot)) *
        (h - padY * 2);

    const dbzPts = frames.map((f, i) => `${toX(i).toFixed(1)},${toY(f.maxDbz).toFixed(1)}`);
    const dbzPath = `M ${dbzPts.join(" L ")}`;

    const maxCells = Math.max(1, ...frames.map((f) => f.hailCoreCells));
    const areaPts = [
      `${toX(0).toFixed(1)},${(h - padY).toFixed(1)}`,
      ...frames.map((f, i) => {
        const y = h - padY - (f.hailCoreCells / maxCells) * (h - padY * 2) * 0.72;
        return `${toX(i).toFixed(1)},${y.toFixed(1)}`;
      }),
      `${toX(n - 1).toFixed(1)},${(h - padY).toFixed(1)}`,
    ];
    const areaPath = `M ${areaPts.join(" L ")} Z`;

    const y60 = toY(60);
    const ignitionIdx = frames.findIndex((f) => f.validUtc.includes("04:20"));
    const x0420 = ignitionIdx >= 0 ? toX(ignitionIdx) : toX(11);

    return { w, h, padY, dbzPath, areaPath, y60, x0420, toX };
  }, [dataset]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas || !dataset) return;
    const storm = dataset;

    let disposed = false;
    let rafId = 0;
    let visible = true;
    let theme: ThemeMode = getThemeMode();
    const reduced = prefersReducedMotion();

    let yaw = -0.24;
    let pitch = 0.6;
    let camDistance = 12.1;
    let targetX = 0.05;
    let targetZ = -0.05;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const unsubVisible = observeElementVisibility(stage, (v) => {
      visible = v;
    });

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement)?.closest("button")) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      yaw -= (e.clientX - lastX) * 0.0065;
      pitch = clamp(pitch + (e.clientY - lastY) * 0.0055, 0.22, 1.48);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };

    stage.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);

    let cleanupFn: (() => void) | null = null;

    async function initThree() {
      try {
        const THREE = await import("three");
        if (disposed || !stage || !canvas) return;
        setRendererMode("WebGL2");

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
        const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 100);

        let activeCoreCached: ReturnType<typeof interpolateHailTrack> = null;

        setCameraPresetRef.current = (preset: CameraPresetId) => {
          if (preset === "iso") {
            yaw = -0.24;
            pitch = 0.6;
            camDistance = 12.1;
            targetX = 0.05;
            targetZ = -0.05;
          } else if (preset === "top") {
            yaw = 0.0;
            pitch = 1.46;
            camDistance = 12.4;
            targetX = 0.0;
            targetZ = 0.0;
          } else if (preset === "core") {
            yaw = 0.24;
            pitch = 0.44;
            camDistance = 6.7;
            targetX = activeCoreCached
              ? lonToX(activeCoreCached.lon, storm.bounds)
              : lonToX(-105.05, storm.bounds);
            targetZ = activeCoreCached
              ? latToZ(activeCoreCached.lat, storm.bounds)
              : latToZ(40.13, storm.bounds);
          } else if (preset === "anatomy") {
            yaw = 0.42;
            pitch = 0.34;
            camDistance = 5.4;
            const cx = activeCoreCached
              ? lonToX(activeCoreCached.lon, storm.bounds)
              : lonToX(-105.05, storm.bounds);
            const cz = activeCoreCached
              ? latToZ(activeCoreCached.lat, storm.bounds)
              : latToZ(40.13, storm.bounds);
            targetX = cx + INFLOW_OFFSET_X * 0.45;
            targetZ = cz + INFLOW_OFFSET_Z * 0.45;
          }
        };

        // 1. Static Ground Plane, Lat/Lon Grid & KFTG Radar Range Arcs
        const staticGroup = new THREE.Group();
        scene.add(staticGroup);

        const groundGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D);
        groundGeo.rotateX(-Math.PI / 2);
        const groundMat = new THREE.MeshBasicMaterial({
          color: theme === "light" ? 0xdbe6f3 : 0x09111c,
        });
        staticGroup.add(new THREE.Mesh(groundGeo, groundMat));

        const gridVerts: number[] = [];
        for (let i = 0; i <= 10; i++) {
          const x = -WORLD_W / 2 + (i / 10) * WORLD_W;
          gridVerts.push(x, 0.006, -WORLD_D / 2, x, 0.006, WORLD_D / 2);
        }
        for (let i = 0; i <= 8; i++) {
          const z = -WORLD_D / 2 + (i / 8) * WORLD_D;
          gridVerts.push(-WORLD_W / 2, 0.006, z, WORLD_W / 2, 0.006, z);
        }
        const gridGeo = new THREE.BufferGeometry();
        gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(gridVerts, 3));
        const gridMat = new THREE.LineBasicMaterial({
          color: theme === "light" ? 0xb8cae0 : 0x162536,
          transparent: true,
          opacity: theme === "light" ? 0.65 : 0.72,
        });
        staticGroup.add(new THREE.LineSegments(gridGeo, gridMat));

        const ringLines: THREE.LineSegments[] = [];
        const ringMat = new THREE.LineBasicMaterial({
          color: theme === "light" ? 0x6482a6 : 0x224360,
          transparent: true,
          opacity: 0.45,
        });
        for (const degR of [0.5, 0.68, 0.86]) {
          const rVerts: number[] = [];
          const steps = 128;
          for (let s = 0; s < steps; s++) {
            const a0 = (s / steps) * Math.PI * 2;
            const a1 = ((s + 1) / steps) * Math.PI * 2;
            const lon0 = storm.event.radarLon + Math.cos(a0) * (degR / 0.766);
            const lat0 = storm.event.radarLat + Math.sin(a0) * degR;
            const lon1 = storm.event.radarLon + Math.cos(a1) * (degR / 0.766);
            const lat1 = storm.event.radarLat + Math.sin(a1) * degR;
            const px0 = lonToX(lon0, storm.bounds);
            const pz0 = latToZ(lat0, storm.bounds);
            const px1 = lonToX(lon1, storm.bounds);
            const pz1 = latToZ(lat1, storm.bounds);
            if (
              Math.abs(px0) <= WORLD_W * 0.5 &&
              Math.abs(pz0) <= WORLD_D * 0.5 &&
              Math.abs(px1) <= WORLD_W * 0.5 &&
              Math.abs(pz1) <= WORLD_D * 0.5
            ) {
              rVerts.push(px0, 0.012, pz0, px1, 0.012, pz1);
            }
          }
          if (rVerts.length >= 6) {
            const rg = new THREE.BufferGeometry();
            rg.setAttribute("position", new THREE.Float32BufferAttribute(rVerts, 3));
            const rl = new THREE.LineSegments(rg, ringMat);
            ringLines.push(rl);
            staticGroup.add(rl);
          }
        }

        // 2. Cumulative Ground Hail Swath DataTexture
        const { cols, rows } = storm.bounds;
        const swathPixels = new Uint8Array(cols * rows * 4);
        const swathTex = new THREE.DataTexture(swathPixels, cols, rows, THREE.RGBAFormat);
        swathTex.flipY = true;
        swathTex.magFilter = THREE.LinearFilter;
        swathTex.minFilter = THREE.LinearFilter;
        swathTex.needsUpdate = true;

        const swathGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D);
        swathGeo.rotateX(-Math.PI / 2);
        const swathMat = new THREE.MeshBasicMaterial({
          map: swathTex,
          transparent: true,
          depthWrite: false,
          opacity: theme === "light" ? 0.62 : 0.78,
        });
        const swathMesh = new THREE.Mesh(swathGeo, swathMat);
        swathMesh.position.y = 0.028;
        scene.add(swathMesh);

        // 3. St. Vrain Creek, Boulder Creek & I-25 Corridor
        const creekMat = new THREE.LineBasicMaterial({
          color: theme === "light" ? 0x0284c7 : 0x38bdf8,
          transparent: true,
          opacity: theme === "light" ? 0.7 : 0.6,
        });
        const highwayMat = new THREE.LineBasicMaterial({
          color: theme === "light" ? 0x64748b : 0x475569,
          transparent: true,
          opacity: theme === "light" ? 0.58 : 0.55,
        });
        const waterwayObjects: THREE.Line[] = [];
        for (const way of storm.waterways) {
          const pts = way.coords.map(
            ([lon, lat]) =>
              new THREE.Vector3(lonToX(lon, storm.bounds), 0.022, latToZ(lat, storm.bounds))
          );
          const wg = new THREE.BufferGeometry().setFromPoints(pts);
          const line = new THREE.Line(wg, way.kind === "highway" ? highwayMat : creekMat);
          waterwayObjects.push(line);
          staticGroup.add(line);
        }

        // 4. NWS Warning Polygons
        const warningEntries: Array<{
          warning: StormWarning;
          line: THREE.LineLoop;
          issueMs: number;
          expireMs: number;
        }> = [];
        for (const w of storm.warnings) {
          const yElev = w.phenomena === "TO" ? 0.14 : w.phenomena === "SV" ? 0.095 : 0.055;
          const colorHex =
            w.phenomena === "TO" ? 0xf43f5e : w.phenomena === "SV" ? 0xf59e0b : 0x0ea5e9;
          const pts = w.polygon.map(
            ([lon, lat]) =>
              new THREE.Vector3(lonToX(lon, storm.bounds), yElev, latToZ(lat, storm.bounds))
          );
          const wg = new THREE.BufferGeometry().setFromPoints(pts);
          const wm = new THREE.LineBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: w.phenomena === "SV" ? 0.85 : 0.68,
          });
          const loop = new THREE.LineLoop(wg, wm);
          scene.add(loop);
          warningEntries.push({
            warning: w,
            line: loop,
            issueMs: Date.parse(w.issueUtc),
            expireMs: Date.parse(w.expireUtc),
          });
        }

        // 5. Continuous Primary Storm & Hail Core Track (03:47Z genesis -> 05:55Z exit)
        const trackGroup = new THREE.Group();
        scene.add(trackGroup);
        const trackFullPts = storm.decodedHailTrack.map(
          (pt) => new THREE.Vector3(lonToX(pt.lon, storm.bounds), 0.048, latToZ(pt.lat, storm.bounds))
        );
        const trackFullGeo = new THREE.BufferGeometry().setFromPoints(trackFullPts);
        const trackFullMat = new THREE.LineBasicMaterial({
          color: 0xd946ef,
          transparent: true,
          opacity: 0.32,
        });
        trackGroup.add(new THREE.Line(trackFullGeo, trackFullMat));

        const trackProgressGeo = new THREE.BufferGeometry();
        trackProgressGeo.setAttribute(
          "position",
          new THREE.BufferAttribute(new Float32Array((storm.decodedHailTrack.length + 2) * 3), 3)
        );
        const trackProgressMat = new THREE.LineBasicMaterial({
          color: 0xf472b6,
        });
        const trackProgressLine = new THREE.Line(trackProgressGeo, trackProgressMat);
        trackGroup.add(trackProgressLine);

        // 6. Tilted Updraft Anatomy Group (Helical Streamlines + 0C & HGZ Altitude Rings)
        const updraftGroup = new THREE.Group();
        scene.add(updraftGroup);

        const helixGeos: THREE.BufferGeometry[] = [];
        const helixMats: THREE.LineBasicMaterial[] = [];
        const helixColors = [0xf59e0b, 0x22d3ee];
        for (let h = 0; h < 2; h++) {
          const hg = new THREE.BufferGeometry();
          hg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(HELIX_STEPS * 3), 3));
          const hm = new THREE.LineBasicMaterial({
            color: helixColors[h],
            transparent: true,
            opacity: 0.82,
          });
          helixGeos.push(hg);
          helixMats.push(hm);
          updraftGroup.add(new THREE.Line(hg, hm));
        }

        const buildRingGeo = (radius: number) => {
          const verts: number[] = [];
          const segs = 48;
          for (let s = 0; s <= segs; s++) {
            const a = (s / segs) * Math.PI * 2;
            verts.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
          }
          const rg = new THREE.BufferGeometry();
          rg.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
          return rg;
        };

        const freezingRingGeo = buildRingGeo(0.48);
        const freezingRingMat = new THREE.LineBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.72,
        });
        const freezingRingLine = new THREE.Line(freezingRingGeo, freezingRingMat);
        updraftGroup.add(freezingRingLine);

        const hgzRingGeo = buildRingGeo(0.62);
        const hgzRingMat = new THREE.LineBasicMaterial({
          color: 0xe879f9,
          transparent: true,
          opacity: 0.85,
        });
        const hgzRingLine = new THREE.Line(hgzRingGeo, hgzRingMat);
        updraftGroup.add(hgzRingLine);

        // 7. Size-Scaled NWS Local Storm Report 3D Markers
        const lsrGroup = new THREE.Group();
        scene.add(lsrGroup);
        const lsrGeo = new THREE.OctahedronGeometry(0.068, 0);
        const lsrEntries: Array<{ validMs: number; mesh: THREE.Mesh }> = [];
        for (const lsr of storm.lsrReports) {
          const mag = lsr.magnitude || 0;
          let colorHex = 0x38bdf8;
          let scale = 0.88;
          if (lsr.typeCode === "H") {
            if (mag >= 2.0) {
              colorHex = 0xe879f9;
              scale = 1.65;
            } else if (mag >= 1.5) {
              colorHex = 0xf43f5e;
              scale = 1.25;
            } else {
              colorHex = 0x06b6d4;
              scale = 0.92;
            }
          }
          const lm = new THREE.MeshBasicMaterial({ color: colorHex });
          const mesh = new THREE.Mesh(lsrGeo, lm);
          mesh.scale.setScalar(scale);
          mesh.position.set(
            lonToX(lsr.lon, storm.bounds),
            0.12 * scale,
            latToZ(lsr.lat, storm.bounds)
          );
          lsrGroup.add(mesh);
          lsrEntries.push({ validMs: Date.parse(lsr.validUtc), mesh });
        }

        // 8. Volumetric Storm + Tilted Updraft + Inflow + Falling Hail Particle Cloud
        const totalPool = MAX_POOL;
        const posArray = new Float32Array(totalPool * 3);
        const normArray = new Float32Array(totalPool);
        const alphaArray = new Float32Array(totalPool);
        const seedArray = new Float32Array(totalPool);
        const coreArray = new Float32Array(totalPool);

        const rand = seededRand(20230509);
        for (let i = 0; i < totalPool; i++) {
          seedArray[i] = rand();
        }

        const stormGeo = new THREE.BufferGeometry();
        const posAttr = new THREE.BufferAttribute(posArray, 3);
        const normAttr = new THREE.BufferAttribute(normArray, 1);
        const alphaAttr = new THREE.BufferAttribute(alphaArray, 1);
        const seedAttr = new THREE.BufferAttribute(seedArray, 1);
        const coreAttr = new THREE.BufferAttribute(coreArray, 1);
        stormGeo.setAttribute("position", posAttr);
        stormGeo.setAttribute("aNorm", normAttr);
        stormGeo.setAttribute("aAlpha", alphaAttr);
        stormGeo.setAttribute("aSeed", seedAttr);
        stormGeo.setAttribute("aCore", coreAttr);

        const stormMat = new THREE.ShaderMaterial({
          vertexShader: STORM_VERTEX_SHADER,
          fragmentShader: STORM_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: theme === "dark" ? THREE.AdditiveBlending : THREE.NormalBlending,
          uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: pixelRatio },
            uLightMode: { value: theme === "light" ? 1.0 : 0.0 },
            uLightning: { value: 0.0 },
            uProductMode: { value: 0.0 },
          },
        });

        const stormPoints = new THREE.Points(stormGeo, stormMat);
        stormPoints.frustumCulled = false;
        scene.add(stormPoints);

        const cellJitter = seededRand(8821);
        const jitterPairs = new Float32Array(cols * rows * 12 * 3);
        for (let i = 0; i < jitterPairs.length; i++) {
          jitterPairs[i] = cellJitter();
        }

        const runningMaxGrid = new Float32Array(cols * rows);
        let lastSwathPos = -1;

        const rebuildVolume = (tPos: number, elapsedSec: number) => {
          const frames = storm.decodedFrames;
          const clamped = clamp(tPos, 0, frames.length - 1);
          const i0 = Math.floor(clamped);
          const i1 = Math.min(frames.length - 1, Math.ceil(clamped));
          const frac = clamped - i0;
          const f0 = frames[i0];
          const f1 = frames[i1];
          const currentMs = f0.validMs + (f1.validMs - f0.validMs) * frac;

          const nearestSrm = storm.decodedSrm[frac < 0.5 ? f0.srmIndex : f1.srmIndex]?.srm;
          const {
            product: activeProduct,
            minDbz: thresholdDbz,
            heightScale: hScale,
            showUpdraft: updraftEnabled,
          } = controlsRef.current;

          swathMesh.visible = controlsRef.current.showSwath;
          if (controlsRef.current.showSwath && Math.abs(clamped - lastSwathPos) > 0.05) {
            lastSwathPos = clamped;
            runningMaxGrid.fill(0);
            for (let k = 0; k <= i0; k++) {
              const dbzArr = frames[k].dbz;
              for (let cIdx = 0; cIdx < cols * rows; cIdx++) {
                if (dbzArr[cIdx] > runningMaxGrid[cIdx]) {
                  runningMaxGrid[cIdx] = dbzArr[cIdx];
                }
              }
            }
            if (frac > 0.05 && i1 !== i0) {
              for (let cIdx = 0; cIdx < cols * rows; cIdx++) {
                const interp = f0.dbz[cIdx] * (1 - frac) + f1.dbz[cIdx] * frac;
                if (interp > runningMaxGrid[cIdx]) runningMaxGrid[cIdx] = interp;
              }
            }
            for (let r = 0; r < rows; r++) {
              const texR = rows - 1 - r;
              for (let c = 0; c < cols; c++) {
                writeSwathColor(swathPixels, (texR * cols + c) * 4, runningMaxGrid[r * cols + c]);
              }
            }
            swathTex.needsUpdate = true;
          }

          const cellW = WORLD_W / cols;
          const cellD = WORLD_D / rows;
          const maxWeatherBudget = totalPool - HAIL_SHAFT_COUNT - UPDRAFT_COUNT;

          let ptr = 0;

          for (let r = 0; r < rows && ptr < maxWeatherBudget; r++) {
            const zBase = ((r + 0.5) / rows - 0.5) * WORLD_D;
            for (let c = 0; c < cols && ptr < maxWeatherBudget; c++) {
              const cellIdx = r * cols + c;
              const v0 = f0.dbz[cellIdx];
              const v1 = f1.dbz[cellIdx];
              const dbz = v0 * (1 - frac) + v1 * frac;

              if (dbz < thresholdDbz) continue;
              if (activeProduct === "hail" && dbz < 46) continue;

              const xBase = ((c + 0.5) / cols - 0.5) * WORLD_W;
              const dbzNorm = clamp((dbz - 15) / 58, 0, 1);
              // Soft fade-in at threshold so nascent cells grow smoothly without popping in
              const edgeFade = clamp((dbz - thresholdDbz) / 8, 0.08, 1);

              let layers = 2;
              if (dbz >= 65) layers = 12;
              else if (dbz >= 60) layers = 10;
              else if (dbz >= 52) layers = 7;
              else if (dbz >= 40) layers = 4;

              if (activeProduct === "hail" && dbz < 52) {
                layers = 1;
              }

              let cellNorm = dbzNorm;
              let cellAlpha = (0.72 + dbzNorm * 0.28) * edgeFade;
              if (activeProduct === "srm" && nearestSrm) {
                const sCode = nearestSrm[cellIdx];
                if (sCode === 0) continue;
                const mapped = srmCodeToNorm(sCode);
                cellNorm = mapped.norm;
                cellAlpha = (0.52 + mapped.strength * 0.46) * edgeFade;
              } else if (activeProduct === "hail") {
                cellAlpha = (dbz >= 60 ? 0.92 : dbz >= 55 ? 0.44 : 0.12) * edgeFade;
              }

              const stormTop = (0.24 + Math.pow(dbzNorm, 1.42) * 2.55) * hScale;
              const isCore = dbz >= 60 ? 1.0 : dbz >= 52 ? 0.55 : 0.0;

              for (let l = 0; l < layers && ptr < maxWeatherBudget; l++) {
                const jOff = ((cellIdx * 12 + l) % (cols * rows * 12)) * 3;
                const jx = (jitterPairs[jOff] - 0.5) * cellW * 1.15;
                const jy = (l + jitterPairs[jOff + 1]) / layers;
                const jz = (jitterPairs[jOff + 2] - 0.5) * cellD * 1.15;

                const p3 = ptr * 3;
                posArray[p3] = xBase + jx;
                posArray[p3 + 1] = 0.12 + jy * stormTop;
                posArray[p3 + 2] = zBase + jz;
                normArray[ptr] = cellNorm;
                alphaArray[ptr] = cellAlpha;
                coreArray[ptr] = isCore;
                ptr++;
              }
            }
          }

          // Smooth continuous genesis -> tilted rotating updraft -> 2"+ falling hail shaft
          const activeCore = interpolateHailTrack(storm.decodedHailTrack, currentMs);
          updraftGroup.visible = updraftEnabled && activeCore !== null;

          if (activeCore) {
            const cx = lonToX(activeCore.lon, storm.bounds);
            const cz = latToZ(activeCore.lat, storm.bounds);
            const uStr = clamp(activeCore.updraftStrength, 0, 1);
            const hStr = clamp(activeCore.hailStrength, 0, 1);

            // A. Falling Hail Curtain & Elevated Hail Growth Vault (scales smoothly with hailStrength)
            if (hStr > 0.02) {
              const shaftCount = Math.floor(HAIL_SHAFT_COUNT * (0.12 + hStr * 0.88));
              const shaftTop = (1.15 + hStr * 0.95) * hScale;
              const shaftRadius = 0.1 + hStr * 0.28;

              for (let k = 0; k < shaftCount && ptr < totalPool; k++) {
                const s = seedArray[ptr];
                const angle = k * 2.39996 + elapsedSec * (k % 3 === 0 ? 1.8 : 0.65);

                if (k < shaftCount * 0.65) {
                  const fallFrac = (((s - elapsedSec * 0.88) % 1) + 1) % 1;
                  const rad = shaftRadius * (0.25 + 0.75 * Math.sqrt((k % 37) / 37));
                  const p3 = ptr * 3;
                  posArray[p3] = cx + Math.cos(angle) * rad;
                  posArray[p3 + 1] = 0.03 + fallFrac * shaftTop;
                  posArray[p3 + 2] = cz + Math.sin(angle) * rad;
                  normArray[ptr] = 0.55 + hStr * 0.45;
                  alphaArray[ptr] =
                    (activeProduct === "srm" ? 0.35 : 0.94) * clamp(hStr * 1.4, 0.15, 1);
                  coreArray[ptr] = 2.0;
                  ptr++;
                } else {
                  const vaultU = (k - shaftCount * 0.65) / (shaftCount * 0.35);
                  const rad = shaftRadius * (0.65 + vaultU * 0.95);
                  const p3 = ptr * 3;
                  posArray[p3] = cx + Math.cos(angle) * rad;
                  posArray[p3 + 1] = (0.95 + vaultU * (0.45 + 0.6 * hStr)) * hScale;
                  posArray[p3 + 2] = cz + Math.sin(angle) * rad;
                  normArray[ptr] = 0.9 + s * 0.1;
                  alphaArray[ptr] =
                    (activeProduct === "srm" ? 0.35 : 0.9) * clamp(hStr * 1.4, 0.15, 1);
                  coreArray[ptr] = 2.0;
                  ptr++;
                }
              }
            }

            // B. Tilted Rotating Updraft Helix + Warm SE Upslope Inflow (scales smoothly from 03:47Z genesis)
            if (updraftEnabled) {
              const baseX = cx + INFLOW_OFFSET_X;
              const baseZ = cz + INFLOW_OFFSET_Z;
              const updraftTop = (0.48 + 1.77 * uStr) * hScale;
              const updraftHelixCount = Math.floor(1300 * (0.14 + 0.86 * uStr));
              const inflowCount = Math.floor((UPDRAFT_COUNT - 1300) * (0.28 + 0.72 * uStr));

              for (let k = 0; k < updraftHelixCount && ptr < totalPool; k++) {
                const s = seedArray[ptr];
                const u = (((s + elapsedSec * 0.58) % 1) + 1) % 1;
                const uScaled = u * (0.28 + 0.72 * uStr);
                const axisX = baseX + TILT_DX * uScaled;
                const axisZ = baseZ + TILT_DZ * uScaled;
                const funnelR =
                  (0.28 -
                    0.1 * Math.sin(u * Math.PI) +
                    (uScaled > 0.78 ? Math.pow((uScaled - 0.78) / 0.22, 1.5) * 0.58 : 0)) *
                  (0.55 + 0.6 * uStr);
                const theta = k * 2.39996 + uScaled * Math.PI * 5.2 - elapsedSec * 2.4;
                const p3 = ptr * 3;
                posArray[p3] = axisX + Math.cos(theta) * funnelR;
                posArray[p3 + 1] = 0.06 + u * updraftTop;
                posArray[p3 + 2] = axisZ + Math.sin(theta) * funnelR;
                normArray[ptr] = uScaled;
                alphaArray[ptr] =
                  (activeProduct === "hail" ? 0.96 : 0.78) * (0.32 + 0.68 * uStr);
                coreArray[ptr] = 4.0;
                ptr++;
              }

              for (let k = 0; k < inflowCount && ptr < totalPool; k++) {
                const s = seedArray[ptr];
                const t = (((s + elapsedSec * 0.45) % 1) + 1) % 1;
                const lane = ((k % 7) - 3) * 0.085;
                const startX = baseX + 1.45 + (k % 5) * 0.14;
                const startZ = baseZ + 0.85 + lane;
                const ctrlX = baseX + 0.65;
                const ctrlZ = baseZ + 0.25 + lane * 0.5;
                const omt = 1 - t;
                const px = omt * omt * startX + 2 * omt * t * ctrlX + t * t * baseX;
                const pz = omt * omt * startZ + 2 * omt * t * ctrlZ + t * t * baseZ;
                const py = (0.07 + t * 0.28 + Math.sin(t * Math.PI) * 0.06) * hScale;

                const p3 = ptr * 3;
                posArray[p3] = px;
                posArray[p3 + 1] = py;
                posArray[p3 + 2] = pz;
                normArray[ptr] = t;
                alphaArray[ptr] =
                  (activeProduct === "hail" ? 0.95 : 0.82) * (0.4 + 0.6 * uStr);
                coreArray[ptr] = 3.0;
                ptr++;
              }

              for (let h = 0; h < 2; h++) {
                helixMats[h].opacity = 0.15 + 0.68 * uStr;
                const posAttrH = helixGeos[h].getAttribute("position") as {
                  array: Float32Array;
                  needsUpdate: boolean;
                };
                const arr = posAttrH.array;
                const phaseOffset = h * Math.PI;
                for (let sIdx = 0; sIdx < HELIX_STEPS; sIdx++) {
                  const u = sIdx / (HELIX_STEPS - 1);
                  const uScaled = u * (0.28 + 0.72 * uStr);
                  const ax = baseX + TILT_DX * uScaled;
                  const az = baseZ + TILT_DZ * uScaled;
                  const rad =
                    (0.28 - 0.08 * Math.sin(u * Math.PI) + (uScaled > 0.8 ? (uScaled - 0.8) * 1.1 : 0)) *
                    (0.6 + 0.4 * uStr);
                  const ang = uScaled * Math.PI * 5.0 - elapsedSec * 1.9 + phaseOffset;
                  arr[sIdx * 3] = ax + Math.cos(ang) * rad;
                  arr[sIdx * 3 + 1] = 0.08 + u * updraftTop;
                  arr[sIdx * 3 + 2] = az + Math.sin(ang) * rad;
                }
                posAttrH.needsUpdate = true;
              }

              // Altitude rings fade in cleanly as the growing updraft reaches 0C and -10C..-30C HGZ
              freezingRingLine.position.set(
                baseX + TILT_DX * 0.35,
                0.78 * hScale,
                baseZ + TILT_DZ * 0.35
              );
              freezingRingMat.opacity = clamp((updraftTop - 0.65 * hScale) / 0.35, 0, 0.75);

              hgzRingLine.position.set(
                baseX + TILT_DX * 0.68,
                1.48 * hScale,
                baseZ + TILT_DZ * 0.68
              );
              hgzRingMat.opacity = clamp((updraftTop - 1.25 * hScale) / 0.35, 0, 0.85);
            }
          }

          for (let i = ptr; i < totalPool; i++) {
            alphaArray[i] = 0.0;
          }

          posAttr.needsUpdate = true;
          normAttr.needsUpdate = true;
          alphaAttr.needsUpdate = true;
          coreAttr.needsUpdate = true;
          setActiveParticleCount(ptr);

          for (const entry of warningEntries) {
            entry.line.visible =
              controlsRef.current.showWarnings &&
              currentMs >= entry.issueMs &&
              currentMs <= entry.expireMs;
          }

          trackGroup.visible = controlsRef.current.showHailTrack;
          if (controlsRef.current.showHailTrack && storm.decodedHailTrack.length >= 2) {
            const pts = storm.decodedHailTrack;
            const firstMs = pts[0].validMs;
            if (currentMs < firstMs) {
              trackProgressLine.visible = false;
            } else {
              trackProgressLine.visible = true;
              const posBuf = trackProgressGeo.getAttribute("position") as {
                array: Float32Array;
                needsUpdate: boolean;
              };
              const arr = posBuf.array;
              let vCount = 0;
              for (let s = 0; s < pts.length; s++) {
                if (pts[s].validMs <= currentMs) {
                  arr[vCount * 3] = lonToX(pts[s].lon, storm.bounds);
                  arr[vCount * 3 + 1] = 0.078;
                  arr[vCount * 3 + 2] = latToZ(pts[s].lat, storm.bounds);
                  vCount++;
                }
              }
              if (activeCore) {
                arr[vCount * 3] = lonToX(activeCore.lon, storm.bounds);
                arr[vCount * 3 + 1] = 0.078;
                arr[vCount * 3 + 2] = latToZ(activeCore.lat, storm.bounds);
                vCount++;
              }
              trackProgressGeo.setDrawRange(0, vCount);
              posBuf.needsUpdate = true;
            }
          }

          lsrGroup.visible = controlsRef.current.showLsrs;
          for (const item of lsrEntries) {
            item.mesh.visible = currentMs >= item.validMs;
          }

          return activeCore;
        };

        const applyTheme = (nextTheme: ThemeMode) => {
          theme = nextTheme;
          renderer.setClearColor(nextTheme === "light" ? 0xe5edf7 : 0x05080d, 1);
          groundMat.color.setHex(nextTheme === "light" ? 0xdbe6f3 : 0x09111c);
          gridMat.color.setHex(nextTheme === "light" ? 0xb8cae0 : 0x162536);
          gridMat.opacity = nextTheme === "light" ? 0.65 : 0.72;
          ringMat.color.setHex(nextTheme === "light" ? 0x6482a6 : 0x224360);
          creekMat.color.setHex(nextTheme === "light" ? 0x0284c7 : 0x38bdf8);
          highwayMat.color.setHex(nextTheme === "light" ? 0x64748b : 0x475569);
          swathMat.opacity = nextTheme === "light" ? 0.62 : 0.78;
          stormMat.uniforms.uLightMode.value = nextTheme === "light" ? 1.0 : 0.0;
          stormMat.blending =
            nextTheme === "light" ? THREE.NormalBlending : THREE.AdditiveBlending;
          stormMat.needsUpdate = true;
        };
        const unsubTheme = subscribeThemeMode(applyTheme);

        const resize = () => {
          const w = Math.max(300, stage.clientWidth);
          const h = Math.max(360, stage.clientHeight);
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        resize();
        const unsubResize = observeResizeDeferred(stage, resize);

        const projVec = new THREE.Vector3();
        let lastTs = performance.now();
        let lastUiSyncTs = lastTs;
        let lastRebuildPos = -1;
        let elapsed = 0;
        let loopHoldSec = 0;
        let frames = 0;
        let fpsTimer = lastTs;

        activeCoreCached = rebuildVolume(timelineRef.current, 0);
        controlsRef.current.needsRebuild = false;

        const projectCallout = (
          el: HTMLDivElement | null,
          wx: number,
          wy: number,
          wz: number,
          w: number,
          h: number,
          tx: string,
          ty: string,
          show: boolean
        ) => {
          if (!el) return;
          if (!show) {
            el.style.opacity = "0";
            return;
          }
          projVec.set(wx, wy, wz);
          projVec.project(camera);
          if (projVec.z > 1) {
            el.style.opacity = "0";
            return;
          }
          const sx = (projVec.x * 0.5 + 0.5) * w;
          const sy = (-projVec.y * 0.5 + 0.5) * h;
          const inBounds = sx > 28 && sx < w - 28 && sy > 20 && sy < h - 46;
          el.style.opacity = inBounds ? "1" : "0";
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(${tx}, ${ty})`;
        };

        const animate = (now: number) => {
          rafId = requestAnimationFrame(animate);
          if (disposed || !visible) {
            lastTs = now;
            return;
          }

          const dt = Math.min(0.05, (now - lastTs) / 1000);
          lastTs = now;
          elapsed += dt;

          const maxFrameIdx = storm.decodedFrames.length - 1;
          if (!reduced && controlsRef.current.playing) {
            if (timelineRef.current >= maxFrameIdx) {
              loopHoldSec += dt;
              if (loopHoldSec >= 2.0) {
                loopHoldSec = 0;
                timelineRef.current = 0;
                setTimelinePos(0);
              }
            } else {
              loopHoldSec = 0;
              timelineRef.current = Math.min(
                maxFrameIdx,
                timelineRef.current + dt * 1.15 * controlsRef.current.playSpeed
              );
            }
            if (now - lastUiSyncTs > 110) {
              lastUiSyncTs = now;
              setTimelinePos(timelineRef.current);
            }
          } else {
            loopHoldSec = 0;
          }

          if (
            controlsRef.current.needsRebuild ||
            Math.abs(timelineRef.current - lastRebuildPos) > 0.025 ||
            activeCoreCached !== null
          ) {
            activeCoreCached = rebuildVolume(timelineRef.current, elapsed);
            lastRebuildPos = timelineRef.current;
            controlsRef.current.needsRebuild = false;
          }

          stormMat.uniforms.uTime.value = elapsed;
          stormMat.uniforms.uProductMode.value =
            controlsRef.current.product === "srm"
              ? 1.0
              : controlsRef.current.product === "hail"
              ? 2.0
              : 0.0;

          const pulse = Math.sin(elapsed * 4.5) * Math.sin(elapsed * 10.7);
          stormMat.uniforms.uLightning.value = pulse > 0.88 ? 0.85 : 0.0;

          const horiz = Math.cos(pitch) * camDistance;
          const vy = Math.sin(pitch) * camDistance;
          camera.position.set(
            targetX + Math.sin(yaw) * horiz,
            vy,
            targetZ + Math.cos(yaw) * horiz
          );
          camera.lookAt(targetX, 0.34, targetZ);

          const w = stage.clientWidth;
          const h = stage.clientHeight;
          const showPins = controlsRef.current.showLandmarks;
          for (const lm of storm.landmarks) {
            const el = labelRefs.current[lm.id];
            if (!el) continue;
            if (!showPins) {
              el.style.opacity = "0";
              continue;
            }
            projVec.set(lonToX(lm.lon, storm.bounds), 0.12, latToZ(lm.lat, storm.bounds));
            projVec.project(camera);
            if (projVec.z > 1) {
              el.style.opacity = "0";
              continue;
            }
            const sx = (projVec.x * 0.5 + 0.5) * w;
            const sy = (-projVec.y * 0.5 + 0.5) * h;
            const inBounds = sx > 32 && sx < w - 32 && sy > 24 && sy < h - 54;
            el.style.opacity = inBounds ? "1" : "0";
            let tx = "-50%";
            let ty = "-115%";
            if (lm.id === "klmo") {
              tx = "-98%";
              ty = "-120%";
            } else if (lm.id === "longmont") {
              tx = "8%";
              ty = "-115%";
            } else if (lm.id === "niwot") {
              tx = "-95%";
              ty = "20%";
            } else if (lm.id === "erie") {
              tx = "-10%";
              ty = "24%";
            } else if (lm.id === "frederick") {
              tx = "10%";
              ty = "-50%";
            }
            el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(${tx}, ${ty})`;
          }

          const hs = controlsRef.current.heightScale;
          if (activeCoreCached) {
            const cx = lonToX(activeCoreCached.lon, storm.bounds);
            const cz = latToZ(activeCoreCached.lat, storm.bounds);
            const baseX = cx + INFLOW_OFFSET_X;
            const baseZ = cz + INFLOW_OFFSET_Z;
            const uStr = activeCoreCached.updraftStrength;
            const hStr = activeCoreCached.hailStrength;
            const updraftTop = (0.48 + 1.77 * uStr) * hs;
            const showAnatomy = controlsRef.current.showUpdraft;

            projectCallout(
              coreBadgeRef.current,
              cx,
              Math.max(0.85 * hs, updraftTop * 0.92),
              cz,
              w,
              h,
              "-50%",
              "-100%",
              uStr > 0.05
            );
            projectCallout(
              inflowTagRef.current,
              baseX + 1.15,
              0.18 * hs,
              baseZ + 0.65,
              w,
              h,
              "0%",
              "-50%",
              showAnatomy && uStr > 0.15
            );
            projectCallout(
              updraftTagRef.current,
              baseX + TILT_DX * 0.68,
              1.48 * hs,
              baseZ + TILT_DZ * 0.68,
              w,
              h,
              "10%",
              "-50%",
              showAnatomy && uStr > 0.55
            );
            projectCallout(
              shaftTagRef.current,
              cx,
              0.42 * hs,
              cz,
              w,
              h,
              "-108%",
              "-50%",
              showAnatomy && hStr > 0.25
            );
          } else {
            if (coreBadgeRef.current) coreBadgeRef.current.style.opacity = "0";
            if (inflowTagRef.current) inflowTagRef.current.style.opacity = "0";
            if (updraftTagRef.current) updraftTagRef.current.style.opacity = "0";
            if (shaftTagRef.current) shaftTagRef.current.style.opacity = "0";
          }

          renderer.render(scene, camera);

          frames++;
          if (now - fpsTimer >= 700) {
            setFps(Math.round((frames * 1000) / (now - fpsTimer)));
            frames = 0;
            fpsTimer = now;
          }
        };

        rafId = requestAnimationFrame(animate);

        cleanupFn = () => {
          unsubResize();
          unsubTheme();
          groundGeo.dispose();
          groundMat.dispose();
          gridGeo.dispose();
          gridMat.dispose();
          ringLines.forEach((l) => l.geometry.dispose());
          ringMat.dispose();
          swathGeo.dispose();
          swathMat.dispose();
          swathTex.dispose();
          waterwayObjects.forEach((l) => l.geometry.dispose());
          creekMat.dispose();
          highwayMat.dispose();
          warningEntries.forEach((w) => {
            w.line.geometry.dispose();
            (w.line.material as { dispose: () => void }).dispose();
          });
          trackFullGeo.dispose();
          trackFullMat.dispose();
          trackProgressGeo.dispose();
          trackProgressMat.dispose();
          helixGeos.forEach((g) => g.dispose());
          helixMats.forEach((m) => m.dispose());
          freezingRingGeo.dispose();
          freezingRingMat.dispose();
          hgzRingGeo.dispose();
          hgzRingMat.dispose();
          lsrGeo.dispose();
          lsrEntries.forEach((l) => (l.mesh.material as { dispose: () => void }).dispose());
          stormGeo.dispose();
          stormMat.dispose();
          renderer.dispose();
        };
      } catch {
        setRendererMode("Canvas2D");
      }
    }

    initThree();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      unsubVisible();
      stage.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      cleanupFn?.();
    };
  }, [dataset]);

  const jumpToBookmark = (hhmm: string, preset?: CameraPresetId, nextProduct?: RadarProduct) => {
    if (!dataset) return;
    const idx = dataset.decodedFrames.findIndex((f) => f.validUtc.includes(hhmm));
    if (idx >= 0) {
      setTimelinePos(idx);
      setPlaying(false);
    }
    if (nextProduct) {
      setProduct(nextProduct);
    }
    if (preset) {
      window.setTimeout(() => setCameraPresetRef.current?.(preset), 20);
    }
  };

  if (loadError) {
    return (
      <div className="panel" style={{ marginTop: "1rem" }}>
        <div className="panel__header">
          <span>Longmont May 9, 2023 Hail Dataset</span>
          <span className="status-pill status-pill--danger">Load Error</span>
        </div>
        <p className="muted small">
          Could not load cached storm data ({loadError}). Run{" "}
          <code>npm run fetch:longmont-storm</code> and rebuild.
        </p>
      </div>
    );
  }

  const activeCore = currentState?.activeHailCore;
  const isGiantHailPhase =
    (activeCore && activeCore.maxDbz >= 70) || (currentState?.maxVerifiedHailIn ?? 0) >= 2.0;

  let coreBadgeText = "";
  if (activeCore) {
    if (isGiantHailPhase) {
      coreBadgeText = `GIANT HAIL CORE · ${activeCore.maxDbz} dBZ · 2.00"+ HAIL`;
    } else if (activeCore.maxDbz >= 65) {
      coreBadgeText = `SEVERE HAIL CORE · ${activeCore.maxDbz} dBZ · ~${activeCore.estHailInches.toFixed(2)}"`;
    } else if (activeCore.maxDbz >= 60) {
      coreBadgeText = `HAIL CORE IGNITION · ${activeCore.maxDbz} dBZ · ~${activeCore.estHailInches.toFixed(2)}"`;
    } else if (activeCore.maxDbz >= 50) {
      coreBadgeText = `UPDRAFT INTENSIFYING · ${activeCore.maxDbz} dBZ`;
    } else {
      coreBadgeText = `FOOTHILLS GENESIS · ${activeCore.maxDbz} dBZ`;
    }
  }

  let statusPillLabel = "PRE-CONVECTIVE";
  let statusPillClass = "status-pill status-pill--cyan";
  if (isGiantHailPhase) {
    statusPillLabel = '2.00"+ GIANT HAIL';
    statusPillClass = "status-pill status-pill--danger";
  } else if (activeCore && activeCore.maxDbz >= 65) {
    statusPillLabel = "SEVERE HAIL CORE";
    statusPillClass = "status-pill status-pill--warn";
  } else if (activeCore && activeCore.maxDbz >= 60) {
    statusPillLabel = "HAIL CORE IGNITION";
    statusPillClass = "status-pill status-pill--warn";
  } else if (activeCore) {
    statusPillLabel = "FOOTHILLS GENESIS";
    statusPillClass = "status-pill status-pill--cyan";
  }

  // Mini Hodograph vector endpoints (center 54,54; scale 0.9 px per kt)
  const ua = currentState?.nearestUpperAir;
  const hodoPts = useMemo(() => {
    if (!ua) return null;
    const cx = 54;
    const cy = 54;
    const sc = 0.85;
    // Meteorological wind direction = FROM deg -> storm-motion/wind vector points toward (deg + 180)
    const toPt = (deg: number, kt: number) => {
      const rad = (deg * Math.PI) / 180;
      const vx = -kt * Math.sin(rad);
      const vy = -kt * Math.cos(rad);
      return { x: cx + vx * sc, y: cy - vy * sc };
    };
    const p10 = toPt(ua.wind10mDirDeg, ua.wind10mKt);
    const p700 = toPt(ua.wind700DirDeg, ua.wind700Kt);
    const p500 = toPt(ua.wind500DirDeg, ua.wind500Kt);
    const p250 = toPt(ua.wind250DirDeg, ua.wind250Kt);
    return {
      cx,
      cy,
      p10,
      p700,
      p500,
      p250,
      path: `M ${p10.x.toFixed(1)},${p10.y.toFixed(1)} L ${p700.x.toFixed(1)},${p700.y.toFixed(1)} L ${p500.x.toFixed(1)},${p500.y.toFixed(1)} L ${p250.x.toFixed(1)},${p250.y.toFixed(1)}`,
    };
  }, [ua]);

  return (
    <div style={{ display: "grid", gap: "1rem", marginTop: "1rem" }}>
      {/* Event Bookmark Strip */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
        }}
      >
        <div className="pill-group" role="group" aria-label="Jump to hail progression milestone">
          {BOOKMARKS.map((bm) => (
            <button
              key={bm.id}
              type="button"
              className="pill"
              onClick={() => jumpToBookmark(bm.hhmm)}
            >
              {bm.label}
            </button>
          ))}
        </div>

        <div className="pill-group" role="group" aria-label="Radar product selector">
          <button
            type="button"
            className={product === "dbz" ? "pill pill--active" : "pill"}
            onClick={() => setProduct("dbz")}
          >
            Reflectivity (N0B dBZ)
          </button>
          <button
            type="button"
            className={product === "hail" ? "pill pill--active" : "pill"}
            onClick={() => setProduct("hail")}
          >
            Hail Core &amp; Updraft
          </button>
          <button
            type="button"
            className={product === "srm" ? "pill pill--active" : "pill"}
            onClick={() => setProduct("srm")}
          >
            Velocity (N0S SRM)
          </button>
        </div>
      </div>

      {/* Main 3D Stage + Synchronized Hail Telemetry Sidebar */}
      <div className="lab-studio">
        <div style={{ display: "grid", gap: "0.75rem", alignContent: "start" }}>
          <div className="lab-stage storm-stage" ref={stageRef}>
            <canvas
              ref={canvasRef}
              aria-label="3D WebGL Longmont May 9, 2023 hail storm genesis, tilted updraft, and hail core progression"
            />

            {/* Projected Front Range Geographic Pin Labels */}
            {dataset?.landmarks.map((lm) => (
              <div
                key={lm.id}
                ref={(el) => {
                  labelRefs.current[lm.id] = el;
                }}
                className={`storm-pin storm-pin--${lm.kind}`}
              >
                <span className="storm-pin__dot" aria-hidden="true" />
                <span>{lm.name}</span>
              </div>
            ))}

            {/* 3D Updraft Anatomy Callout Pills */}
            <div ref={inflowTagRef} className="storm-anatomy-tag storm-anatomy-tag--inflow">
              ← SE UPSLOPE INFLOW
            </div>
            <div ref={updraftTagRef} className="storm-anatomy-tag storm-anatomy-tag--updraft">
              ↑ TILTED UPDRAFT · −10°C TO −30°C HGZ
            </div>
            <div ref={shaftTagRef} className="storm-anatomy-tag storm-anatomy-tag--shaft">
              ↓ 2&quot;+ HAIL SHAFT
            </div>

            {/* Floating Live Hail Core Badge */}
            <div
              ref={coreBadgeRef}
              className={
                isGiantHailPhase
                  ? "storm-core-badge storm-core-badge--giant"
                  : "storm-core-badge"
              }
            >
              {coreBadgeText}
            </div>

            {!dataset ? (
              <div className="storm-loading-overlay">
                Loading cached KFTG WSR-88D &amp; NWS Boulder dataset (466 KB)...
              </div>
            ) : null}

            <div className="lab-stage__hud">
              <span>
                <strong>KFTG WSR-88D</strong> · May 9 MDT ·{" "}
                {currentState ? `${currentState.utc} (${currentState.mdt})` : "03:52Z"}
              </span>
              <span>
                Max: <strong>{currentState ? `${currentState.maxDbz} dBZ` : "35 dBZ"}</strong> ·
                Pts: <strong>{activeParticleCount.toLocaleString()}</strong> · {rendererMode} {fps}{" "}
                FPS
              </span>
              <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "0.35rem" }}>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setCameraPresetRef.current?.("iso")}
                >
                  3D Orbit
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setCameraPresetRef.current?.("anatomy")}
                >
                  Updraft Anatomy
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setCameraPresetRef.current?.("core")}
                >
                  Hail Core Zoom
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setCameraPresetRef.current?.("top")}
                >
                  Top Radar
                </button>
              </span>
            </div>
          </div>

          {/* Playback & Timeline Scrubber Bar */}
          <div className="storm-timeline-bar">
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.6rem" }}>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => setPlaying((p) => !p)}
              >
                {playing ? "Pause Loop" : "Play Loop"}
              </button>
              <button
                type="button"
                className={playSpeed === 0.5 ? "pill pill--active" : "pill"}
                onClick={() => setPlaySpeed(0.5)}
              >
                0.5×
              </button>
              <button
                type="button"
                className={playSpeed === 1 ? "pill pill--active" : "pill"}
                onClick={() => setPlaySpeed(1)}
              >
                1×
              </button>
              <button
                type="button"
                className={playSpeed === 2 ? "pill pill--active" : "pill"}
                onClick={() => setPlaySpeed(2)}
              >
                2×
              </button>
            </div>

            <div style={{ flex: 1, minWidth: "220px", display: "grid", gap: "0.25rem" }}>
              <input
                type="range"
                min={0}
                max={dataset ? Math.max(1, dataset.decodedFrames.length - 1) : 43}
                step={0.05}
                value={timelinePos}
                aria-label="Longmont hail storm timeline scrubber (03:42Z to 05:55Z)"
                onChange={(e) => {
                  setPlaying(false);
                  setTimelinePos(Number(e.target.value));
                }}
              />
              <div className="storm-timeline-ticks">
                <span>03:42Z Clear</span>
                <span>04:02Z Tower</span>
                <span>04:20Z 64 dBZ</span>
                <span>04:50Z 1.75&quot;</span>
                <span>05:06Z 73 dBZ</span>
                <span>05:55Z</span>
              </div>
            </div>
          </div>

          {/* Color Scale Legend Bar */}
          <div className="storm-legend">
            {product === "srm" ? (
              <>
                <span className="mono small muted">NEXRAD N0S SRM (kt):</span>
                <span className="storm-swatch" style={{ background: "#10b981" }}>
                  −64 to −25 Inbound
                </span>
                <span className="storm-swatch" style={{ background: "#64748b" }}>
                  ±5 Shear Zone
                </span>
                <span className="storm-swatch" style={{ background: "#ef4444" }}>
                  +25 to +64 Outbound
                </span>
                <span className="storm-swatch" style={{ background: "#a855f7" }}>
                  Range-Folded Alias
                </span>
              </>
            ) : (
              <>
                <span className="mono small muted">KFTG N0B &amp; Updraft:</span>
                <span className="storm-swatch" style={{ background: "#0ea5e9" }}>
                  15–28 Light Rain
                </span>
                <span className="storm-swatch" style={{ background: "#10b981" }}>
                  SE Upslope Inflow
                </span>
                <span className="storm-swatch" style={{ background: "#f59e0b" }}>
                  Tilted Updraft / 45–59 dBZ
                </span>
                <span className="storm-swatch" style={{ background: "#ef4444" }}>
                  60–64 Severe Hail
                </span>
                <span className="storm-swatch" style={{ background: "#d946ef" }}>
                  65–73 HGZ / 2.00&quot;+ Hail
                </span>
              </>
            )}
          </div>

          {/* Interactive 4-Stage Meteorological Explainer + 5 Atmospheric Ingredients */}
          <section className="storm-explainer" aria-label="Why Longmont produced 2-inch hail">
            <div className="storm-explainer__head">
              <h3 className="storm-explainer__title">
                Why 2.00&quot;+ Hail Happened in Longmont (May 9, 2023)
              </h3>
              <span className="mono small muted">
                Slow ~15 mph eastward progression + western-flank back-building kept the hail vault
                anchored over Boulder–Longmont–Erie
              </span>
            </div>

            <div className="storm-explainer-grid">
              {EXPLAINER_STAGES.map((stage) => {
                const startMs = Date.parse(stage.startUtc);
                const endMs = Date.parse(stage.endUtc);
                const isActive =
                  currentState !== null &&
                  currentState.currentMs >= startMs &&
                  currentState.currentMs <= endMs;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    className={
                      isActive ? "storm-stage-card storm-stage-card--active" : "storm-stage-card"
                    }
                    onClick={() => jumpToBookmark(stage.jumpHhmm, stage.preset, stage.product)}
                  >
                    <div className="storm-stage-card__time">
                      <span>{stage.windowLabel}</span>
                      <span>{stage.tag}</span>
                    </div>
                    <div className="storm-stage-card__title">{stage.title}</div>
                    <div className="storm-stage-card__body">{stage.body}</div>
                  </button>
                );
              })}
            </div>

            <div
              className="storm-ingredients-grid"
              aria-label="Atmospheric ingredients and dual-pol signatures"
            >
              {INGREDIENTS_CARDS.map((card) => (
                <div key={card.title} className="storm-ingredient-card">
                  <div className="storm-ingredient-card__head">
                    <span>{card.title}</span>
                    <span className="storm-ingredient-card__metric">{card.metric}</span>
                  </div>
                  <div className="storm-ingredient-card__body">{card.body}</div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Synchronized Historical Hail Progression & Telemetry Sidebar */}
        <aside className="lab-sidebar">
          <div style={{ display: "grid", gap: "0.45rem" }}>
            <div className="panel__header" style={{ paddingBottom: "0.45rem" }}>
              <span>Hail Core Progression</span>
              <span className={statusPillClass}>{statusPillLabel}</span>
            </div>

            {activeCore ? (
              <div className="storm-alert-box storm-alert-box--hail">
                <strong>
                  {isGiantHailPhase
                    ? '2.00"+ Giant Hail Core Active'
                    : activeCore.maxDbz >= 65
                    ? "Severe Hail Vault Intensifying"
                    : activeCore.maxDbz >= 60
                    ? "Hail Core Ignition (≥60 dBZ)"
                    : "Foothills Updraft Genesis"}
                </strong>
                <div className="small muted" style={{ marginTop: "0.2rem" }}>
                  {activeCore.maxDbz} dBZ primary cell · {activeCore.hailCoreCells} ≥60 dBZ cells
                  {activeCore.estHailInches > 0
                    ? ` · ~${activeCore.estHailInches.toFixed(2)}" radar est`
                    : " · building aloft"}{" "}
                  · {Math.round(activeCore.progress * 100)}% of track
                </div>
              </div>
            ) : null}

            <div className="storm-kv-grid">
              <div className="storm-kv">
                <span className="storm-kv__label">Scan Time</span>
                <strong>{currentState ? currentState.utc : "03:52Z"}</strong>
              </div>
              <div className="storm-kv">
                <span className="storm-kv__label">Peak Refl</span>
                <strong>{currentState ? `${currentState.maxDbz} dBZ` : "35 dBZ"}</strong>
              </div>
              <div className="storm-kv">
                <span className="storm-kv__label">≥60 dBZ Core</span>
                <strong>
                  {currentState ? `${currentState.hailCoreCells} cells` : "0 cells"}
                </strong>
              </div>
              <div className="storm-kv">
                <span className="storm-kv__label">Max LSR Hail</span>
                <strong>
                  {currentState && currentState.maxVerifiedHailIn > 0
                    ? `${currentState.maxVerifiedHailIn.toFixed(2)}"`
                    : "Pre-report"}
                </strong>
              </div>
            </div>
          </div>

          {/* Hail Core Intensity Sparkline */}
          {sparkline && dataset ? (
            <div className="storm-subcard">
              <div className="storm-subcard__head">
                <span>Core Intensity Curve (dBZ &amp; ≥60 Area)</span>
                <span>03:42Z–05:55Z</span>
              </div>
              <svg
                viewBox={`0 0 ${sparkline.w} ${sparkline.h}`}
                className="storm-sparkline"
                aria-label="Hail core reflectivity progression from 03:42Z to 05:55Z"
              >
                <path d={sparkline.areaPath} fill="rgba(217, 70, 239, 0.18)" />
                <line
                  x1={6}
                  y1={sparkline.y60}
                  x2={sparkline.w - 6}
                  y2={sparkline.y60}
                  stroke="rgba(245, 158, 11, 0.55)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <line
                  x1={sparkline.x0420}
                  y1={sparkline.padY}
                  x2={sparkline.x0420}
                  y2={sparkline.h - sparkline.padY}
                  stroke="rgba(34, 211, 238, 0.55)"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                <path
                  d={sparkline.dbzPath}
                  fill="none"
                  stroke="#e879f9"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <line
                  x1={sparkline.toX(timelinePos)}
                  y1={4}
                  x2={sparkline.toX(timelinePos)}
                  y2={sparkline.h - 4}
                  stroke="#38bdf8"
                  strokeWidth="1.6"
                />
              </svg>
              <div
                className="mono"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "0.64rem",
                  color: "var(--ink-muted)",
                }}
              >
                <span>03:47Z Genesis</span>
                <span>04:20Z 64 dBZ</span>
                <span>05:06Z 73 dBZ</span>
              </div>
            </div>
          ) : null}

          {/* Upper-Air Sounding, PWAT, Shear, Wind Veering & Dual-Pol CC */}
          {ua && currentState ? (
            <div className="storm-subcard">
              <div className="storm-subcard__head">
                <span>Upper-Air Sounding, PWAT &amp; Shear</span>
                <span>{ua.validUtc.slice(11, 16)}Z</span>
              </div>
              <div className="storm-kv-grid">
                <div className="storm-kv">
                  <span className="storm-kv__label">PWAT</span>
                  <strong>
                    {ua.pwatIn.toFixed(2)}&quot; ({ua.pwatMm} mm)
                  </strong>
                </div>
                <div className="storm-kv">
                  <span className="storm-kv__label">Dew Point (Td)</span>
                  <strong>
                    {ua.dewpointF}°F ({ua.dewpointC}°C)
                  </strong>
                </div>
                <div className="storm-kv">
                  <span className="storm-kv__label">Bulk Shear</span>
                  <strong>
                    {ua.shearSfc500Kt} kt (Deep {ua.shearSfc250Kt})
                  </strong>
                </div>
                <div className="storm-kv">
                  <span className="storm-kv__label">Est. CC (ρhv)</span>
                  <strong>{currentState.estCc}</strong>
                </div>
              </div>

              {hodoPts ? (
                <div className="storm-hodograph-wrap">
                  <svg
                    viewBox="0 0 108 108"
                    className="storm-hodograph-svg"
                    aria-label="Clockwise veering wind hodograph from 10m to 250 hPa"
                  >
                    <circle
                      cx={hodoPts.cx}
                      cy={hodoPts.cy}
                      r={18}
                      fill="none"
                      stroke="rgba(148, 163, 184, 0.25)"
                      strokeWidth="1"
                    />
                    <circle
                      cx={hodoPts.cx}
                      cy={hodoPts.cy}
                      r={36}
                      fill="none"
                      stroke="rgba(148, 163, 184, 0.25)"
                      strokeWidth="1"
                    />
                    <line
                      x1={6}
                      y1={54}
                      x2={102}
                      y2={54}
                      stroke="rgba(148, 163, 184, 0.25)"
                      strokeWidth="1"
                    />
                    <line
                      x1={54}
                      y1={6}
                      x2={54}
                      y2={102}
                      stroke="rgba(148, 163, 184, 0.25)"
                      strokeWidth="1"
                    />
                    <path
                      d={hodoPts.path}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    <circle cx={hodoPts.p10.x} cy={hodoPts.p10.y} r="3" fill="#10b981" />
                    <circle cx={hodoPts.p700.x} cy={hodoPts.p700.y} r="3" fill="#22d3ee" />
                    <circle cx={hodoPts.p500.x} cy={hodoPts.p500.y} r="3" fill="#f59e0b" />
                    <circle cx={hodoPts.p250.x} cy={hodoPts.p250.y} r="3" fill="#e879f9" />
                  </svg>

                  <div className="storm-wind-ladder">
                    <div className="storm-wind-row">
                      <span style={{ color: "#10b981" }}>10m Sfc</span>
                      <span>
                        {degToCompass(ua.wind10mDirDeg)} {ua.wind10mDirDeg}° / {ua.wind10mKt} kt
                      </span>
                    </div>
                    <div className="storm-wind-row">
                      <span style={{ color: "#22d3ee" }}>700 hPa</span>
                      <span>
                        {degToCompass(ua.wind700DirDeg)} {ua.wind700DirDeg}° / {ua.wind700Kt} kt
                      </span>
                    </div>
                    <div className="storm-wind-row">
                      <span style={{ color: "#f59e0b" }}>500 hPa</span>
                      <span>
                        {degToCompass(ua.wind500DirDeg)} {ua.wind500DirDeg}° / {ua.wind500Kt} kt
                      </span>
                    </div>
                    <div className="storm-wind-row">
                      <span style={{ color: "#e879f9" }}>250 hPa</span>
                      <span>
                        {degToCompass(ua.wind250DirDeg)} {ua.wind250DirDeg}° / {ua.wind250Kt} kt
                      </span>
                    </div>
                    <div className="muted" style={{ fontSize: "0.62rem" }}>
                      CAPE: {ua.capeJkg} J/kg (Peak {currentState.peakPrestormCape}) · 500T {ua.t500C}
                      °C
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* KLMO Vance Brand Surface METAR */}
          {currentState?.latestMetar ? (
            <div className="storm-subcard">
              <div className="storm-subcard__head">
                <span>KLMO Longmont Vance Brand METAR</span>
                <span>{currentState.latestMetar.validUtc.slice(11, 16)}Z</span>
              </div>
              <div className="storm-kv-grid" style={{ marginBottom: "0.2rem" }}>
                <div className="storm-kv">
                  <span className="storm-kv__label">Temp / Dewpt</span>
                  <strong>
                    {currentState.latestMetar.tempF ?? "—"}° /{" "}
                    {currentState.latestMetar.dewpointF ?? "—"}°F
                  </strong>
                </div>
                <div className="storm-kv">
                  <span className="storm-kv__label">Wind / Gust</span>
                  <strong>
                    {currentState.latestMetar.windKt ?? 0}G
                    {currentState.latestMetar.gustKt ?? currentState.latestMetar.windKt ?? 0} kt
                  </strong>
                </div>
                <div className="storm-kv">
                  <span className="storm-kv__label">Visibility</span>
                  <strong>{currentState.latestMetar.visibilityMi ?? "—"} mi</strong>
                </div>
                <div className="storm-kv">
                  <span className="storm-kv__label">Wx Code</span>
                  <strong>{currentState.latestMetar.wxCodes ?? "CLR/VCTS"}</strong>
                </div>
              </div>
              <div className="storm-metar-raw">{currentState.latestMetar.rawMetar}</div>
            </div>
          ) : null}

          {/* Volume Filters & Overlay Toggles */}
          <div style={{ display: "grid", gap: "0.6rem" }}>
            <div className="control-group">
              <label htmlFor="storm-min-dbz">
                Min Reflectivity Filter <strong>≥ {minDbz} dBZ</strong>
              </label>
              <input
                id="storm-min-dbz"
                type="range"
                min={15}
                max={55}
                step={5}
                value={minDbz}
                onChange={(e) => setMinDbz(Number(e.target.value))}
              />
            </div>

            <div className="control-group">
              <label htmlFor="storm-height-scale">
                3D Hail Vault Exaggeration <strong>{heightScale.toFixed(2)}×</strong>
              </label>
              <input
                id="storm-height-scale"
                type="range"
                min={0.5}
                max={2.0}
                step={0.1}
                value={heightScale}
                onChange={(e) => setHeightScale(Number(e.target.value))}
              />
            </div>

            <div className="pill-group" role="group" aria-label="Toggle map overlays">
              <button
                type="button"
                className={showUpdraft ? "pill pill--active" : "pill"}
                onClick={() => setShowUpdraft((v) => !v)}
              >
                Updraft &amp; Inflow
              </button>
              <button
                type="button"
                className={showSwath ? "pill pill--active" : "pill"}
                onClick={() => setShowSwath((v) => !v)}
              >
                Hail Swath
              </button>
              <button
                type="button"
                className={showHailTrack ? "pill pill--active" : "pill"}
                onClick={() => setShowHailTrack((v) => !v)}
              >
                Core Track
              </button>
              <button
                type="button"
                className={showWarnings ? "pill pill--active" : "pill"}
                onClick={() => setShowWarnings((v) => !v)}
              >
                Warnings ({currentState?.activeWarnings.length ?? 0})
              </button>
              <button
                type="button"
                className={showLsrs ? "pill pill--active" : "pill"}
                onClick={() => setShowLsrs((v) => !v)}
              >
                LSR Reports
              </button>
              <button
                type="button"
                className={showLandmarks ? "pill pill--active" : "pill"}
                onClick={() => setShowLandmarks((v) => !v)}
              >
                Cities
              </button>
            </div>
          </div>

          {/* Chronological NWS Local Storm Reports Feed */}
          {currentState ? (
            <div className="storm-subcard">
              <div className="storm-subcard__head">
                <span>NWS Storm Reports ({currentState.totalUnlockedLsrs} unlocked)</span>
                <span>WFO BOU</span>
              </div>
              {currentState.unlockedLsrs.length === 0 ? (
                <div className="small muted">
                  Foothills updraft building (03:47Z–04:20Z); first 1.00&quot; ground reports arrive
                  at 04:35Z.
                </div>
              ) : (
                <div className="storm-lsr-list">
                  {currentState.unlockedLsrs.map((r, i) => (
                    <div key={`${r.validUtc}-${i}`} className="storm-lsr-item">
                      <span className={`storm-lsr-tag storm-lsr-tag--${r.typeCode}`}>
                        {r.typeCode}
                      </span>
                      <div>
                        <strong>
                          {r.validUtc.slice(11, 16)}Z · {r.city}, {r.state}
                        </strong>{" "}
                        <span className="muted">
                          ({r.typeText}
                          {r.magnitude ? ` ${r.magnitude} ${r.unit || ""}` : ""})
                        </span>
                        {r.remark ? (
                          <div className="dim">
                            {r.remark.slice(0, 96)}
                            {r.remark.length > 96 ? "…" : ""}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {dataset?.sources ? (
            <div
              className="mono"
              style={{ fontSize: "0.68rem", color: "var(--ink-muted)", lineHeight: 1.45 }}
            >
              Sources: {dataset.sources.join(" · ")}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
