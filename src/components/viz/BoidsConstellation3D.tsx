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

export function BoidsConstellation3D() {
  const [boidCount, setBoidCount] = useState<number>(260);
  const [linkRadius, setLinkRadius] = useState<number>(2.15);
  const [cohesion, setCohesion] = useState<number>(0.9);
  const [speedMult, setSpeedMult] = useState<number>(1.0);
  const [showPressureLayers, setShowPressureLayers] = useState<boolean>(true);
  const [paused, setPaused] = useState<boolean>(false);
  const [linkCountReadout, setLinkCountReadout] = useState<number>(0);
  const [rendererKind, setRendererKind] = useState<"WebGL2" | "Canvas2D">("WebGL2");

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const cfgRef = useRef({
    boidCount,
    linkRadius,
    cohesion,
    speedMult,
    showPressureLayers,
    paused,
  });
  cfgRef.current = { boidCount, linkRadius, cohesion, speedMult, showPressureLayers, paused };

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    let disposed = false;
    let rafId = 0;
    let visible = true;
    let theme: ThemeMode = getThemeMode();
    const reduced = prefersReducedMotion();

    let yaw = 0.25;
    let pitch = 0.2;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let pointerNdcX = 0;
    let pointerNdcY = 0;
    let pointerActive = false;

    const unsubVisible = observeElementVisibility(stage, (v) => {
      visible = v;
    });

    const onMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointerActive = true;
      if (dragging) {
        yaw += (e.clientX - lastX) * 0.006;
        pitch = clamp(pitch + (e.clientY - lastY) * 0.005, -0.9, 0.9);
        lastX = e.clientX;
        lastY = e.clientY;
      }
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement)?.closest("button")) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };
    const onLeave = () => {
      dragging = false;
      pointerActive = false;
    };

    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    stage.addEventListener("pointerleave", onLeave);

    const MAX_BOIDS = 420;
    const MAX_LINKS = 2600;
    const BOUND = 4.4;
    const BOUND_Y = 3.4;

    const rand = seededRand(9021);
    const pos = new Float32Array(MAX_BOIDS * 3);
    const vel = new Float32Array(MAX_BOIDS * 3);
    const parcelCols = new Float32Array(MAX_BOIDS * 3);

    for (let i = 0; i < MAX_BOIDS; i++) {
      const i3 = i * 3;
      pos[i3] = (rand() - 0.5) * BOUND * 1.7;
      pos[i3 + 1] = (rand() - 0.5) * BOUND_Y * 1.7;
      pos[i3 + 2] = (rand() - 0.5) * BOUND * 1.7;
      vel[i3] = (rand() - 0.5) * 2.2;
      vel[i3 + 1] = (rand() - 0.5) * 1.6;
      vel[i3 + 2] = (rand() - 0.5) * 2.2;
    }

    const updateParcelColors = (isLight: boolean) => {
      for (let i = 0; i < cfgRef.current.boidCount; i++) {
        const i3 = i * 3;
        // Altitude t: 0 = warm 1000 hPa surface, 1 = cold 250 hPa upper jet
        const t = clamp((pos[i3 + 1] + BOUND_Y) / (BOUND_Y * 2), 0, 1);
        const warm = isLight ? [0.78, 0.32, 0.03] : [0.96, 0.62, 0.08];
        const mid = isLight ? [0.02, 0.50, 0.36] : [0.2, 0.83, 0.6];
        const cold = isLight ? [0.06, 0.30, 0.74] : [0.38, 0.85, 0.98];

        if (t < 0.5) {
          const u = t * 2;
          parcelCols[i3] = warm[0] + (mid[0] - warm[0]) * u;
          parcelCols[i3 + 1] = warm[1] + (mid[1] - warm[1]) * u;
          parcelCols[i3 + 2] = warm[2] + (mid[2] - warm[2]) * u;
        } else {
          const u = (t - 0.5) * 2;
          parcelCols[i3] = mid[0] + (cold[0] - mid[0]) * u;
          parcelCols[i3 + 1] = mid[1] + (cold[1] - mid[1]) * u;
          parcelCols[i3 + 2] = mid[2] + (cold[2] - mid[2]) * u;
        }
      }
    };

    const stepAirParcels = (
      dt: number,
      targetX: number,
      targetY: number,
      targetZ: number,
      hasCyclone: boolean
    ) => {
      const cfg = cfgRef.current;
      const n = cfg.boidCount;
      const perceive = 1.95;
      const sepDist = 0.85;
      const maxSpeed = 3.2 * cfg.speedMult;

      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const px = pos[i3];
        const py = pos[i3 + 1];
        const pz = pos[i3 + 2];

        let alignX = 0;
        let alignY = 0;
        let alignZ = 0;
        let cohX = 0;
        let cohY = 0;
        let cohZ = 0;
        let sepX = 0;
        let sepY = 0;
        let sepZ = 0;
        let neighbors = 0;

        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const j3 = j * 3;
          const dx = pos[j3] - px;
          const dy = pos[j3 + 1] - py;
          const dz = pos[j3 + 2] - pz;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < perceive * perceive && dSq > 0.0001) {
            neighbors++;
            alignX += vel[j3];
            alignY += vel[j3 + 1];
            alignZ += vel[j3 + 2];
            cohX += pos[j3];
            cohY += pos[j3 + 1];
            cohZ += pos[j3 + 2];
            if (dSq < sepDist * sepDist) {
              const inv = 1 / Math.sqrt(dSq);
              sepX -= dx * inv;
              sepY -= dy * inv;
              sepZ -= dz * inv;
            }
          }
        }

        // Gentle planetary zonal jet stream drift higher aloft
        const altNorm = clamp((py + BOUND_Y) / (BOUND_Y * 2), 0, 1);
        let ax = sepX * 2.1 + altNorm * 0.45;
        let ay = sepY * 2.0;
        let az = sepZ * 2.1;

        if (neighbors > 0) {
          ax += (alignX / neighbors - vel[i3]) * 0.9;
          ay += (alignY / neighbors - vel[i3 + 1]) * 0.9;
          az += (alignZ / neighbors - vel[i3 + 2]) * 0.9;

          ax += (cohX / neighbors - px) * cfg.cohesion * 0.65;
          ay += (cohY / neighbors - py) * cfg.cohesion * 0.65;
          az += (cohZ / neighbors - pz) * cfg.cohesion * 0.65;
        }

        // Low-pressure cyclonic Coriolis swirl around pointer core
        if (hasCyclone) {
          const rx = px - targetX;
          const ry = py - targetY;
          const rz = pz - targetZ;
          const r = Math.hypot(rx, rz) + 0.35;
          // Tangential cyclonic swirl + inward pull + subtle updraft
          ax += (-rz / r) * 2.4 - rx * 0.45;
          az += (rx / r) * 2.4 - rz * 0.45;
          ay += -ry * 0.5 + 0.35 / r;
        }

        if (Math.abs(px) > BOUND) ax -= Math.sign(px) * 5.0;
        if (Math.abs(py) > BOUND_Y) ay -= Math.sign(py) * 5.0;
        if (Math.abs(pz) > BOUND) az -= Math.sign(pz) * 5.0;

        vel[i3] += ax * dt;
        vel[i3 + 1] += ay * dt;
        vel[i3 + 2] += az * dt;

        const speed = Math.hypot(vel[i3], vel[i3 + 1], vel[i3 + 2]) || 1;
        const clampedSpeed = clamp(speed, 0.9 * cfg.speedMult, maxSpeed);
        vel[i3] = (vel[i3] / speed) * clampedSpeed;
        vel[i3 + 1] = (vel[i3 + 1] / speed) * clampedSpeed;
        vel[i3 + 2] = (vel[i3 + 2] / speed) * clampedSpeed;

        pos[i3] += vel[i3] * dt;
        pos[i3 + 1] += vel[i3 + 1] * dt;
        pos[i3 + 2] += vel[i3 + 2] * dt;
      }
    };

    let cleanupFn: (() => void) | null = null;

    async function initThree() {
      try {
        const THREE = await import("three");
        if (disposed || !stage || !canvas) return;
        setRendererKind("WebGL2");

        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(theme === "light" ? 0xe5edf7 : 0x05080d, 1);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 100);
        camera.position.set(0, 0.6, 14.2);

        const worldGroup = new THREE.Group();
        scene.add(worldGroup);

        // Multi-altitude atmospheric pressure planes (1000 hPa, 500 hPa, 250 hPa)
        const layerGroup = new THREE.Group();
        const planeOffsets = [-BOUND_Y, 0, BOUND_Y];
        const layerColorsDark = [0xf59e0b, 0x34d399, 0x22d3ee];
        const layerColorsLight = [0xc2410c, 0x047857, 0x0369a1];
        const darkGrids: Array<import("three").GridHelper> = [];
        const lightGrids: Array<import("three").GridHelper> = [];

        planeOffsets.forEach((yPos, idx) => {
          const gridDark = new THREE.GridHelper(BOUND * 2.05, 8, layerColorsDark[idx], 0x16263d);
          gridDark.position.y = yPos;
          const matsD = Array.isArray(gridDark.material) ? gridDark.material : [gridDark.material];
          matsD.forEach((m) => {
            m.transparent = true;
            m.opacity = idx === 1 ? 0.25 : 0.36;
          });
          gridDark.visible = theme === "dark";
          layerGroup.add(gridDark);
          darkGrids.push(gridDark);

          const gridLight = new THREE.GridHelper(BOUND * 2.05, 8, layerColorsLight[idx], 0x94a3b8);
          gridLight.position.y = yPos;
          const matsL = Array.isArray(gridLight.material) ? gridLight.material : [gridLight.material];
          matsL.forEach((m) => {
            m.transparent = true;
            m.opacity = idx === 1 ? 0.26 : 0.38;
          });
          gridLight.visible = theme === "light";
          layerGroup.add(gridLight);
          lightGrids.push(gridLight);
        });
        worldGroup.add(layerGroup);

        // Air parcel points colored by altitude/temperature gradient
        updateParcelColors(theme === "light");
        const ptGeo = new THREE.BufferGeometry();
        const ptPosAttr = new THREE.BufferAttribute(pos, 3);
        const ptColAttr = new THREE.BufferAttribute(parcelCols, 3);
        ptGeo.setAttribute("position", ptPosAttr);
        ptGeo.setAttribute("color", ptColAttr);
        const ptMat = new THREE.PointsMaterial({
          vertexColors: true,
          size: 0.24,
          transparent: true,
          opacity: 0.95,
          sizeAttenuation: true,
        });
        const points = new THREE.Points(ptGeo, ptMat);
        worldGroup.add(points);

        // Dynamic wind-shear constellation edges
        const linePositions = new Float32Array(MAX_LINKS * 2 * 3);
        const lineColors = new Float32Array(MAX_LINKS * 2 * 3);
        const lineGeo = new THREE.BufferGeometry();
        const linePosAttr = new THREE.BufferAttribute(linePositions, 3);
        const lineColAttr = new THREE.BufferAttribute(lineColors, 3);
        lineGeo.setAttribute("position", linePosAttr);
        lineGeo.setAttribute("color", lineColAttr);
        const lineMat = new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: theme === "light" ? 0.56 : 0.72,
          blending: theme === "dark" ? THREE.AdditiveBlending : THREE.NormalBlending,
        });
        const lines = new THREE.LineSegments(lineGeo, lineMat);
        worldGroup.add(lines);

        // Pointer Low-Pressure Cyclone Eye beacon
        const eyeGeo = new THREE.TorusGeometry(0.45, 0.03, 10, 28);
        const eyeMat = new THREE.MeshBasicMaterial({
          color: 0xfb7185,
          transparent: true,
          opacity: 0.85,
        });
        const eyeRing = new THREE.Mesh(eyeGeo, eyeMat);
        eyeRing.rotation.x = Math.PI / 2;
        eyeRing.visible = false;
        worldGroup.add(eyeRing);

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
          updateParcelColors(next === "light");
          ptColAttr.needsUpdate = true;
          darkGrids.forEach((g) => {
            g.visible = next === "dark";
          });
          lightGrids.forEach((g) => {
            g.visible = next === "light";
          });
          lineMat.opacity = next === "light" ? 0.56 : 0.72;
          lineMat.blending = next === "dark" ? THREE.AdditiveBlending : THREE.NormalBlending;
          lineMat.needsUpdate = true;
        });

        const raycaster = new THREE.Raycaster();
        const ndc = new THREE.Vector2();
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const hit = new THREE.Vector3();

        let lastTs = performance.now();
        let hudAccum = 0;

        const tick = (now: number) => {
          if (disposed) return;
          rafId = requestAnimationFrame(tick);
          const dt = Math.min(0.04, Math.max(0.001, (now - lastTs) / 1000));
          lastTs = now;
          if (!visible || document.hidden) return;

          const cfg = cfgRef.current;
          layerGroup.visible = cfg.showPressureLayers;
          const isPaused = cfg.paused || reduced;

          if (!isPaused && !dragging) {
            yaw += dt * 0.13;
          }
          worldGroup.rotation.y = yaw;
          worldGroup.rotation.x = pitch;

          if (pointerActive) {
            ndc.set(pointerNdcX, pointerNdcY);
            raycaster.setFromCamera(ndc, camera);
            if (raycaster.ray.intersectPlane(plane, hit)) {
              const local = worldGroup.worldToLocal(hit.clone());
              eyeRing.position.lerp(local, Math.min(1, dt * 15));
              eyeRing.visible = true;
              eyeRing.rotation.z += dt * 3.5;
            }
          } else {
            eyeRing.visible = false;
          }

          if (!isPaused) {
            stepAirParcels(dt, eyeRing.position.x, eyeRing.position.y, eyeRing.position.z, pointerActive);
            updateParcelColors(theme === "light");
            ptPosAttr.needsUpdate = true;
            ptColAttr.needsUpdate = true;
          }
          ptGeo.setDrawRange(0, cfg.boidCount);

          let segCount = 0;
          const maxR = cfg.linkRadius;
          const maxRSq = maxR * maxR;

          for (let i = 0; i < cfg.boidCount && segCount < MAX_LINKS; i++) {
            const i3 = i * 3;
            for (let j = i + 1; j < cfg.boidCount && segCount < MAX_LINKS; j++) {
              const j3 = j * 3;
              const dx = pos[j3] - pos[i3];
              const dy = pos[j3 + 1] - pos[i3 + 1];
              const dz = pos[j3 + 2] - pos[i3 + 2];
              const dSq = dx * dx + dy * dy + dz * dz;
              if (dSq < maxRSq) {
                const closeness = 1 - Math.sqrt(dSq) / maxR;
                const vIdx = segCount * 6;
                linePositions[vIdx] = pos[i3];
                linePositions[vIdx + 1] = pos[i3 + 1];
                linePositions[vIdx + 2] = pos[i3 + 2];
                linePositions[vIdx + 3] = pos[j3];
                linePositions[vIdx + 4] = pos[j3 + 1];
                linePositions[vIdx + 5] = pos[j3 + 2];

                lineColors[vIdx] = parcelCols[i3] * closeness;
                lineColors[vIdx + 1] = parcelCols[i3 + 1] * closeness;
                lineColors[vIdx + 2] = parcelCols[i3 + 2] * closeness;
                lineColors[vIdx + 3] = parcelCols[j3] * closeness;
                lineColors[vIdx + 4] = parcelCols[j3 + 1] * closeness;
                lineColors[vIdx + 5] = parcelCols[j3 + 2] * closeness;

                segCount++;
              }
            }
          }

          linePosAttr.needsUpdate = true;
          lineColAttr.needsUpdate = true;
          lineGeo.setDrawRange(0, segCount * 2);

          hudAccum += dt;
          if (hudAccum >= 0.35) {
            setLinkCountReadout(segCount);
            hudAccum = 0;
          }

          renderer.render(scene, camera);
        };

        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);

        cleanupFn = () => {
          unsubResize();
          unsubTheme();
          darkGrids.forEach((g) => g.dispose());
          lightGrids.forEach((g) => g.dispose());
          ptGeo.dispose();
          ptMat.dispose();
          lineGeo.dispose();
          lineMat.dispose();
          eyeGeo.dispose();
          eyeMat.dispose();
          renderer.dispose();
        };
        return;
      } catch {
        // Fallback below
      }

      if (disposed || !stage || !canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      setRendererKind("Canvas2D");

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
        const dt = Math.min(0.04, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        if (!visible || document.hidden) return;
        const cfg = cfgRef.current;
        if (!cfg.paused && !reduced) {
          if (!dragging) yaw += dt * 0.13;
          stepAirParcels(dt, pointerNdcX * 4, pointerNdcY * 3, 0, pointerActive);
        }

        ctx.clearRect(0, 0, width, height);
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const fov = Math.min(width, height) * 1.05;
        const sx = new Float32Array(cfg.boidCount);
        const sy = new Float32Array(cfg.boidCount);

        for (let i = 0; i < cfg.boidCount; i++) {
          const i3 = i * 3;
          const rx = pos[i3] * cosY - pos[i3 + 2] * sinY;
          const rz = pos[i3] * sinY + pos[i3 + 2] * cosY + 13.5;
          const s = fov / Math.max(1, rz);
          sx[i] = width * 0.5 + rx * s;
          sy[i] = height * 0.5 - pos[i3 + 1] * s;
        }

        let segs = 0;
        const rSq = cfg.linkRadius * cfg.linkRadius;
        ctx.strokeStyle = theme === "light" ? "rgba(2,132,199,0.28)" : "rgba(34,211,238,0.28)";
        ctx.beginPath();
        for (let i = 0; i < cfg.boidCount && segs < 800; i++) {
          const i3 = i * 3;
          for (let j = i + 1; j < cfg.boidCount && segs < 800; j++) {
            const j3 = j * 3;
            const dSq =
              (pos[j3] - pos[i3]) ** 2 +
              (pos[j3 + 1] - pos[i3 + 1]) ** 2 +
              (pos[j3 + 2] - pos[i3 + 2]) ** 2;
            if (dSq < rSq) {
              ctx.moveTo(sx[i], sy[i]);
              ctx.lineTo(sx[j], sy[j]);
              segs++;
            }
          }
        }
        ctx.stroke();

        ctx.fillStyle = theme === "light" ? "#0284c7" : "#22d3ee";
        for (let i = 0; i < cfg.boidCount; i++) {
          ctx.beginPath();
          ctx.arc(sx[i], sy[i], 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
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

  return (
    <div className="lab-studio">
      <div ref={stageRef} className="lab-stage">
        <canvas
          ref={canvasRef}
          aria-label="3D atmospheric wind-vector and pressure layer swarm simulation"
        />
        <div className="topo-overlay-bar">
          <span className="status-pill status-pill--cyan">
            3D {rendererKind} · {boidCount} air parcels · Hover for Low-Pressure Cyclone
          </span>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? "Play" : "Pause"}
          </button>
        </div>
        <div className="lab-stage__hud">
          <span>1000 hPa (amber) → 500 hPa (emerald) → 250 hPa Jet (cyan)</span>
          <span className="tabular" style={{ color: "var(--amber)" }}>
            {linkCountReadout} wind-shear vectors
          </span>
        </div>
      </div>

      <aside className="lab-sidebar" aria-label="Wind swarm parameters">
        <div className="panel__header">
          <span>Atmospheric Pressure Swarm</span>
          <span className="mono">{boidCount} parcels</span>
        </div>

        <div className="slider-row">
          <div className="slider-row__head">
            <label htmlFor="boid-count">Air Parcels</label>
            <span className="tabular">{boidCount}</span>
          </div>
          <input
            id="boid-count"
            type="range"
            min={120}
            max={420}
            step={20}
            value={boidCount}
            onChange={(e) => setBoidCount(Number(e.target.value))}
          />
        </div>

        <div className="slider-row">
          <div className="slider-row__head">
            <label htmlFor="boid-radius">Wind-Shear Link Radius</label>
            <span className="tabular">{linkRadius.toFixed(2)} u</span>
          </div>
          <input
            id="boid-radius"
            type="range"
            min={1.1}
            max={3.2}
            step={0.05}
            value={linkRadius}
            onChange={(e) => setLinkRadius(Number(e.target.value))}
          />
        </div>

        <div className="slider-row">
          <div className="slider-row__head">
            <label htmlFor="boid-cohesion">Cyclonic Cohesion</label>
            <span className="tabular">{cohesion.toFixed(2)}</span>
          </div>
          <input
            id="boid-cohesion"
            type="range"
            min={0.1}
            max={2.0}
            step={0.05}
            value={cohesion}
            onChange={(e) => setCohesion(Number(e.target.value))}
          />
        </div>

        <div className="slider-row">
          <div className="slider-row__head">
            <label htmlFor="boid-speed">Wind Velocity</label>
            <span className="tabular">{speedMult.toFixed(2)}×</span>
          </div>
          <input
            id="boid-speed"
            type="range"
            min={0.3}
            max={2.2}
            step={0.05}
            value={speedMult}
            onChange={(e) => setSpeedMult(Number(e.target.value))}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="small muted">Pressure Levels (1000 / 500 / 250 hPa)</span>
          <button
            type="button"
            className={showPressureLayers ? "pill pill--active" : "pill"}
            onClick={() => setShowPressureLayers((b) => !b)}
          >
            {showPressureLayers ? "Grid Visible" : "Grid Hidden"}
          </button>
        </div>

        <p className="small muted">
          Parcels drift faster at upper altitudes (250 hPa jet stream), blend color by thermal
          height, and spiral around a live pointer-driven cyclonic low-pressure core.
        </p>
      </aside>
    </div>
  );
}
