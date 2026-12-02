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
  estHailInches: number;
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
type CameraPresetId = "iso" | "core" | "top";

const WORLD_W = 10.6;
const WORLD_D = 8.5;
const MAX_POOL = 30000;
const HAIL_SHAFT_COUNT = 1600;

const BOOKMARKS = [
  { id: "init", label: "04:07Z Foothills Init", hhmm: "04:07" },
  { id: "ignition", label: "04:20Z Hail Core Ignition", hhmm: "04:20" },
  { id: "niwot", label: '04:35Z 1.00" Niwot/Hygiene', hhmm: "04:35" },
  { id: "surge", label: '04:50Z 1.75" Longmont Surge', hhmm: "04:50" },
  { id: "peak", label: "05:06Z 73 dBZ Peak Core", hhmm: "05:06" },
  { id: "giant", label: '05:16Z 2.00"+ Giant Hail', hhmm: "05:16" },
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
  varying float vHailIce;

  void main() {
    vec3 pos = position;

    // Convective updraft shimmer; hail shaft particles (aCore > 1.5) jitter tightly like tumbling stones
    float isIce = step(1.5, aCore);
    float coreWeight = clamp(aCore, 0.0, 1.0);
    float phase = aSeed * 6.2831853 + uTime * (1.25 + coreWeight * 2.3);
    float updraft = mix((0.014 + coreWeight * 0.045) * sin(phase), 0.018 * sin(phase * 1.9), isIce);
    float swirl = mix((0.011 + coreWeight * 0.032) * cos(phase * 0.85), 0.015 * cos(phase * 1.6), isIce);
    pos.x += swirl;
    pos.y += updraft;
    pos.z += (0.011 + coreWeight * 0.028) * sin(phase * 1.15);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float camDist = max(1.0, -mvPos.z);
    float themeScale = mix(1.0, 0.88, uLightMode);
    float sizeFactor = mix(1.85, 3.1, coreWeight) * (0.76 + aSeed * 0.62);
    sizeFactor = mix(sizeFactor, 2.35 * (0.7 + aSeed * 0.65), isIce);

    gl_PointSize = aAlpha > 0.01
      ? clamp(sizeFactor * themeScale * uPixelRatio * (13.0 / camDist), 1.6, 15.5)
      : 0.0;

    vNorm = aNorm;
    vAlpha = aAlpha;
    vDepth = clamp(camDist / 26.0, 0.0, 1.0);
    vFlash = uLightning * coreWeight * (1.0 - isIce) * step(0.84, aSeed);
    vHailIce = isIce;
  }
`;

const STORM_FRAGMENT_SHADER = /* glsl */ `
  uniform float uLightMode;
  uniform float uProductMode; // 0 = dbz, 1 = srm, 2 = hail isolation

  varying float vNorm;
  varying float vAlpha;
  varying float vDepth;
  varying float vFlash;
  varying float vHailIce;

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

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float darkBokeh = pow(1.0 - d * 2.0, 1.45);
    float lightDisc = smoothstep(0.5, 0.14, d);
    float shape = mix(darkBokeh, lightDisc, uLightMode);
    if (vHailIce > 0.5) {
      shape = smoothstep(0.5, 0.08, d);
    }

    vec3 col;
    if (vHailIce > 0.5) {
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

function interpolateHailTrack(
  hailTrack: DecodedHailTrackPoint[],
  currentMs: number
): {
  lon: number;
  lat: number;
  maxDbz: number;
  estHailInches: number;
  hailCoreCells: number;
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
        estHailInches: Math.round((a.estHailInches + (b.estHailInches - a.estHailInches) * t) * 20) / 20,
        hailCoreCells: Math.round(a.hailCoreCells + (b.hailCoreCells - a.hailCoreCells) * t),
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
    // 55-59 dBZ: sub-severe hail / amber tint
    buf[off] = 245;
    buf[off + 1] = 158;
    buf[off + 2] = 11;
    buf[off + 3] = 95;
  } else if (peakDbz < 65) {
    // 60-64 dBZ: 1.00"-1.50" severe hail swath (vivid violet)
    buf[off] = 192;
    buf[off + 1] = 38;
    buf[off + 2] = 211;
    buf[off + 3] = 165;
  } else if (peakDbz < 69) {
    // 65-68 dBZ: 1.75" golf ball swath (electric magenta)
    buf[off] = 232;
    buf[off + 1] = 75;
    buf[off + 2] = 249;
    buf[off + 3] = 210;
  } else {
    // >= 69 dBZ: 2.00"+ hen-egg giant hail core swath (bright rose-white)
    buf[off] = 253;
    buf[off + 1] = 186;
    buf[off + 2] = 248;
    buf[off + 3] = 238;
  }
}

export function LongmontHail3D() {
  const [dataset, setDataset] = useState<DecodedDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [timelinePos, setTimelinePos] = useState<number>(3); // 04:20Z Hail Core Ignition
  const [playing, setPlaying] = useState<boolean>(true);
  const [playSpeed, setPlaySpeed] = useState<number>(1);
  const [product, setProduct] = useState<RadarProduct>("dbz");
  const [minDbz, setMinDbz] = useState<number>(20);
  const [heightScale, setHeightScale] = useState<number>(1.3);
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
  const setCameraPresetRef = useRef<((preset: CameraPresetId) => void) | null>(null);
  const timelineRef = useRef<number>(3);

  const controlsRef = useRef({
    playing: true,
    playSpeed: 1,
    product: "dbz" as RadarProduct,
    minDbz: 20,
    heightScale: 1.3,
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

        // Start directly at 04:20Z hail core ignition as requested
        const ignitionIdx = decodedFrames.findIndex((f) => f.validUtc.includes("04:20"));
        const initialIdx = ignitionIdx >= 0 ? ignitionIdx : 0;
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

    let nearestEra5 = dataset.era5Hourly[0] ?? null;
    let bestEraDiff = Infinity;
    for (const e of dataset.era5Hourly) {
      const diff = Math.abs(Date.parse(e.validUtc) - currentMs);
      if (diff < bestEraDiff) {
        bestEraDiff = diff;
        nearestEra5 = e;
      }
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
      nearestEra5,
      srmUtc: dataset.decodedSrm[nearestFrame.srmIndex]?.validUtc ?? nearestFrame.validUtc,
    };
  }, [dataset, timelinePos]);

  // Precompute SVG sparkline path for the hail core progression across 04:07Z–05:55Z
  const sparkline = useMemo(() => {
    if (!dataset?.decodedFrames.length) return null;
    const w = 260;
    const h = 68;
    const padX = 6;
    const padY = 8;
    const frames = dataset.decodedFrames;
    const n = frames.length;
    const minDbzPlot = 45;
    const maxDbzPlot = 76;

    const toX = (i: number) => padX + (i / Math.max(1, n - 1)) * (w - padX * 2);
    const toY = (dbz: number) =>
      h - padY - (clamp(dbz - minDbzPlot, 0, maxDbzPlot - minDbzPlot) / (maxDbzPlot - minDbzPlot)) * (h - padY * 2);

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
    const x0420 = ignitionIdx >= 0 ? toX(ignitionIdx) : toX(3);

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

        // Never pass premultipliedAlpha: false on light-mode canvases.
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
            targetX = lonToX(-105.05, storm.bounds);
            targetZ = latToZ(40.13, storm.bounds);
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

        // KFTG (Denver/Front Range) radar range arcs clipped inside ground bounds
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

        // 2. Cumulative Ground Hail Swath DataTexture (86 x 54)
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

        // 4. NWS Warning Polygons (SV = Amber, FA = Cyan-Teal, TO = Coral Red)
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

        // 5. Hail Core Progression Track (Dimmed full path + bright live trail)
        const trackGroup = new THREE.Group();
        scene.add(trackGroup);
        const trackFullPts = storm.decodedHailTrack.map(
          (pt) => new THREE.Vector3(lonToX(pt.lon, storm.bounds), 0.048, latToZ(pt.lat, storm.bounds))
        );
        const trackFullGeo = new THREE.BufferGeometry().setFromPoints(trackFullPts);
        const trackFullMat = new THREE.LineBasicMaterial({
          color: 0xd946ef,
          transparent: true,
          opacity: 0.3,
        });
        const trackFullLine = new THREE.Line(trackFullGeo, trackFullMat);
        trackGroup.add(trackFullLine);

        const trackProgressGeo = new THREE.BufferGeometry();
        trackProgressGeo.setAttribute(
          "position",
          new THREE.BufferAttribute(new Float32Array((storm.decodedHailTrack.length + 1) * 3), 3)
        );
        const trackProgressMat = new THREE.LineBasicMaterial({
          color: 0xf472b6,
        });
        const trackProgressLine = new THREE.Line(trackProgressGeo, trackProgressMat);
        trackGroup.add(trackProgressLine);

        // 6. Size-Scaled NWS Local Storm Report 3D Markers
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

        // 7. Volumetric Storm & Falling Hail Shaft Particle Cloud (30k Pool)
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
          } = controlsRef.current;

          // Update Cumulative Hail Swath DataTexture when scrub changes meaningfully
          swathMesh.visible = controlsRef.current.showSwath;
          if (
            controlsRef.current.showSwath &&
            Math.abs(clamped - lastSwathPos) > 0.05
          ) {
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
            // Write DataTexture rows (flipY=true expects row 0 at bottom=south, so invert row index)
            for (let r = 0; r < rows; r++) {
              const texR = rows - 1 - r;
              for (let c = 0; c < cols; c++) {
                const peak = runningMaxGrid[r * cols + c];
                writeSwathColor(swathPixels, (texR * cols + c) * 4, peak);
              }
            }
            swathTex.needsUpdate = true;
          }

          const cellW = WORLD_W / cols;
          const cellD = WORLD_D / rows;
          const maxWeatherBudget = totalPool - HAIL_SHAFT_COUNT;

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

              // Extra dense volumetric loft inside >= 60 dBZ hail core & 65+ dBZ giant hail vault
              let layers = 2;
              if (dbz >= 65) layers = 12;
              else if (dbz >= 60) layers = 10;
              else if (dbz >= 52) layers = 7;
              else if (dbz >= 40) layers = 4;

              if (activeProduct === "hail" && dbz < 55) {
                layers = 1;
              }

              let cellNorm = dbzNorm;
              let cellAlpha = 0.72 + dbzNorm * 0.28;
              if (activeProduct === "srm" && nearestSrm) {
                const sCode = nearestSrm[cellIdx];
                if (sCode === 0) continue;
                const mapped = srmCodeToNorm(sCode);
                cellNorm = mapped.norm;
                cellAlpha = 0.52 + mapped.strength * 0.46;
              } else if (activeProduct === "hail") {
                cellAlpha = dbz >= 60 ? 0.96 : dbz >= 55 ? 0.58 : 0.16;
              }

              const stormTop = (0.28 + Math.pow(dbzNorm, 1.42) * 2.55) * hScale;
              const isCore = dbz >= 60 ? 1.0 : dbz >= 52 ? 0.55 : 0.0;

              for (let l = 0; l < layers && ptr < maxWeatherBudget; l++) {
                const jOff = ((cellIdx * 12 + l) % (cols * rows * 12)) * 3;
                const jx = (jitterPairs[jOff] - 0.5) * cellW * 1.15;
                const jy = (l + jitterPairs[jOff + 1]) / layers;
                const jz = (jitterPairs[jOff + 2] - 0.5) * cellD * 1.15;

                const px = xBase + jx;
                const py = 0.12 + jy * stormTop;
                const pz = zBase + jz;

                const p3 = ptr * 3;
                posArray[p3] = px;
                posArray[p3 + 1] = py;
                posArray[p3 + 2] = pz;
                normArray[ptr] = cellNorm;
                alphaArray[ptr] = cellAlpha;
                coreArray[ptr] = isCore;
                ptr++;
              }
            }
          }

          // Animated 3D Falling Hail Shaft + Elevated Hail Growth Vault from 04:20Z onward
          const activeCore = interpolateHailTrack(storm.decodedHailTrack, currentMs);
          if (activeCore) {
            const cx = lonToX(activeCore.lon, storm.bounds);
            const cz = latToZ(activeCore.lat, storm.bounds);
            const intensity = clamp((activeCore.maxDbz - 60) / 13, 0, 1);
            const shaftCount = Math.floor(HAIL_SHAFT_COUNT * (0.45 + intensity * 0.55));
            const shaftTop = (1.65 + intensity * 0.45) * hScale;
            const shaftRadius = 0.18 + intensity * 0.24;

            for (let k = 0; k < shaftCount && ptr < totalPool; k++) {
              const s = seedArray[ptr];
              const angle = k * 2.39996 + elapsedSec * (k % 3 === 0 ? 1.8 : 0.65);

              if (k < shaftCount * 0.65) {
                // Falling hailstone curtain descending from hail growth vault to ground
                const fallFrac = (((s - elapsedSec * 0.88) % 1) + 1) % 1;
                const rad = shaftRadius * (0.25 + 0.75 * Math.sqrt((k % 37) / 37));
                const px = cx + Math.cos(angle) * rad;
                const pz = cz + Math.sin(angle) * rad;
                const py = 0.03 + fallFrac * shaftTop;

                const p3 = ptr * 3;
                posArray[p3] = px;
                posArray[p3 + 1] = py;
                posArray[p3 + 2] = pz;
                normArray[ptr] = 0.72 + intensity * 0.28;
                alphaArray[ptr] = activeProduct === "srm" ? 0.35 : 0.92;
                coreArray[ptr] = 2.0; // Flagged as hail-ice stone
                ptr++;
              } else {
                // Elevated hail growth vault suspended inside peak updraft
                const vaultU = (k - shaftCount * 0.65) / (shaftCount * 0.35);
                const rad = shaftRadius * (0.65 + vaultU * 0.95);
                const px = cx + Math.cos(angle) * rad;
                const pz = cz + Math.sin(angle) * rad;
                const py = (1.05 + vaultU * 0.95) * hScale;

                const p3 = ptr * 3;
                posArray[p3] = px;
                posArray[p3 + 1] = py;
                posArray[p3 + 2] = pz;
                normArray[ptr] = 0.94 + s * 0.06;
                alphaArray[ptr] = activeProduct === "srm" ? 0.35 : 0.88;
                coreArray[ptr] = 2.0;
                ptr++;
              }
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

          // Update Warning polygons, Hail Core Progression Track & LSR markers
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
        let activeCoreCached: ReturnType<typeof interpolateHailTrack> = null;
        let lastTs = performance.now();
        let lastUiSyncTs = lastTs;
        let lastRebuildPos = -1;
        let elapsed = 0;
        let frames = 0;
        let fpsTimer = lastTs;

        activeCoreCached = rebuildVolume(timelineRef.current, 0);
        controlsRef.current.needsRebuild = false;

        const animate = (now: number) => {
          rafId = requestAnimationFrame(animate);
          if (disposed || !visible) {
            lastTs = now;
            return;
          }

          const dt = Math.min(0.05, (now - lastTs) / 1000);
          lastTs = now;
          elapsed += dt;

          if (!reduced && controlsRef.current.playing) {
            timelineRef.current += dt * 0.85 * controlsRef.current.playSpeed;
            if (timelineRef.current > storm.decodedFrames.length - 1) {
              timelineRef.current = 0;
            }
            if (now - lastUiSyncTs > 110) {
              lastUiSyncTs = now;
              setTimelinePos(timelineRef.current);
            }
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
          camera.lookAt(targetX, 0.28, targetZ);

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

          const badgeEl = coreBadgeRef.current;
          if (badgeEl) {
            if (activeCoreCached) {
              projVec.set(
                lonToX(activeCoreCached.lon, storm.bounds),
                1.72 * controlsRef.current.heightScale,
                latToZ(activeCoreCached.lat, storm.bounds)
              );
              projVec.project(camera);
              const sx = (projVec.x * 0.5 + 0.5) * w;
              const sy = (-projVec.y * 0.5 + 0.5) * h;
              badgeEl.style.opacity = projVec.z <= 1 ? "1" : "0";
              badgeEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            } else {
              badgeEl.style.opacity = "0";
            }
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

  const jumpToBookmark = (hhmm: string) => {
    if (!dataset) return;
    const idx = dataset.decodedFrames.findIndex((f) => f.validUtc.includes(hhmm));
    if (idx >= 0) {
      setTimelinePos(idx);
      setPlaying(false);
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
    } else {
      coreBadgeText = `HAIL CORE IGNITION · ${activeCore.maxDbz} dBZ · ~${activeCore.estHailInches.toFixed(2)}"`;
    }
  }

  let statusPillLabel = "FOOTHILLS INIT";
  let statusPillClass = "status-pill status-pill--cyan";
  if (isGiantHailPhase) {
    statusPillLabel = '2.00"+ GIANT HAIL';
    statusPillClass = "status-pill status-pill--danger";
  } else if (activeCore && activeCore.maxDbz >= 65) {
    statusPillLabel = "SEVERE HAIL CORE";
    statusPillClass = "status-pill status-pill--warn";
  } else if (activeCore) {
    statusPillLabel = "HAIL CORE IGNITION";
    statusPillClass = "status-pill status-pill--warn";
  }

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
            Hail Core Isolation (≥60 dBZ)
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
              aria-label="3D WebGL Longmont May 9, 2023 hail storm core progression radar"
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
                Loading cached KFTG WSR-88D &amp; NWS Boulder dataset (298 KB)...
              </div>
            ) : null}

            <div className="lab-stage__hud">
              <span>
                <strong>KFTG WSR-88D</strong> · May 9 MDT ·{" "}
                {currentState ? `${currentState.utc} (${currentState.mdt})` : "04:20Z"}
              </span>
              <span>
                Max: <strong>{currentState ? `${currentState.maxDbz} dBZ` : "64 dBZ"}</strong> ·
                Pts: <strong>{activeParticleCount.toLocaleString()}</strong> · {rendererMode} {fps}{" "}
                FPS
              </span>
              <span style={{ display: "inline-flex", gap: "0.35rem" }}>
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
                max={dataset ? Math.max(1, dataset.decodedFrames.length - 1) : 22}
                step={0.05}
                value={timelinePos}
                aria-label="Longmont hail storm timeline scrubber (04:07Z to 05:55Z)"
                onChange={(e) => {
                  setPlaying(false);
                  setTimelinePos(Number(e.target.value));
                }}
              />
              <div className="storm-timeline-ticks">
                <span>04:07Z Init</span>
                <span>04:20Z Hail Core</span>
                <span>04:50Z Longmont 1.75&quot;</span>
                <span>05:06Z 73 dBZ Peak</span>
                <span>05:20Z 2.00&quot;+</span>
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
                <span className="mono small muted">KFTG N0B (dBZ / Hail):</span>
                <span className="storm-swatch" style={{ background: "#0ea5e9" }}>
                  15–28 Light Rain
                </span>
                <span className="storm-swatch" style={{ background: "#10b981" }}>
                  30–44 Moderate
                </span>
                <span className="storm-swatch" style={{ background: "#f59e0b" }}>
                  45–59 Heavy / Small Hail
                </span>
                <span className="storm-swatch" style={{ background: "#ef4444" }}>
                  60–64 Severe Hail (1.0&quot;–1.5&quot;)
                </span>
                <span className="storm-swatch" style={{ background: "#d946ef" }}>
                  65–73 Giant Hail Core (1.75&quot;–2.00&quot;+)
                </span>
              </>
            )}
          </div>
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
                    : "Hail Core Ignition (≥60 dBZ)"}
                </strong>
                <div className="small muted" style={{ marginTop: "0.2rem" }}>
                  {activeCore.maxDbz} dBZ peak · {currentState?.hailCoreCells ?? 0} core cells (
                  {currentState?.giantHailCells ?? 0} ≥65 dBZ) · ~
                  {activeCore.estHailInches.toFixed(2)}&quot; radar est ·{" "}
                  {Math.round(activeCore.progress * 100)}% of track
                </div>
              </div>
            ) : null}

            <div className="storm-kv-grid">
              <div className="storm-kv">
                <span className="storm-kv__label">Scan Time</span>
                <strong>{currentState ? currentState.utc : "04:20Z"}</strong>
              </div>
              <div className="storm-kv">
                <span className="storm-kv__label">Peak Refl</span>
                <strong>{currentState ? `${currentState.maxDbz} dBZ` : "64 dBZ"}</strong>
              </div>
              <div className="storm-kv">
                <span className="storm-kv__label">≥60 dBZ Core</span>
                <strong>
                  {currentState ? `${currentState.hailCoreCells} cells` : "2 cells"}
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

          {/* Hail Core Intensity Sparkline (04:07Z -> 05:55Z) */}
          {sparkline && dataset ? (
            <div className="storm-subcard">
              <div className="storm-subcard__head">
                <span>Core Intensity Curve (dBZ &amp; ≥60 Area)</span>
                <span>04:07Z–05:55Z</span>
              </div>
              <svg
                viewBox={`0 0 ${sparkline.w} ${sparkline.h}`}
                className="storm-sparkline"
                aria-label="Hail core reflectivity progression from 04:07Z to 05:55Z"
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
                <span>04:20Z 64 dBZ</span>
                <span>60 dBZ threshold</span>
                <span>05:06Z 73 dBZ</span>
              </div>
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

          {/* ERA5 Reanalysis Shear */}
          {currentState?.nearestEra5 ? (
            <div className="storm-subcard">
              <div className="storm-subcard__head">
                <span>Open-Meteo ERA5 Shear Profile</span>
                <span>{currentState.nearestEra5.validUtc.slice(11, 16)}Z</span>
              </div>
              <div className="small muted">
                10m: <strong>{currentState.nearestEra5.wind10mKmh} km/h</strong> @{" "}
                {currentState.nearestEra5.windDir10mDeg}° → 100m:{" "}
                <strong>{currentState.nearestEra5.wind100mKmh} km/h</strong> @{" "}
                {currentState.nearestEra5.windDir100mDeg}° · MSLP{" "}
                <strong>{currentState.nearestEra5.mslpHpa} hPa</strong>
              </div>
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
                  Hail core building aloft (04:20Z); first 1.00&quot; ground reports arrive at
                  04:35Z.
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
