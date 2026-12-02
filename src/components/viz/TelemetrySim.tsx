import { useEffect, useRef, useState } from "react";
import { clamp, getThemeMode, subscribeThemeMode } from "./vizUtils";

interface LogEntry {
  id: number;
  ts: string;
  level: "ok" | "warn" | "crit";
  message: string;
}

export function TelemetrySim() {
  const [autoscale, setAutoscale] = useState<boolean>(true);
  const [burstTicks, setBurstTicks] = useState<number>(0);
  const [failoverTicks, setFailoverTicks] = useState<number>(0);
  const [slaReadout, setSlaReadout] = useState<string>("99.99995%");
  const [rpsReadout, setRpsReadout] = useState<number>(3850);
  const [p99Readout, setP99Readout] = useState<number>(14);
  const [logs, setLogs] = useState<LogEntry[]>([
    { id: 1, ts: "00:00:00", level: "ok", message: "Envoy ECMP + FRR BGP peers healthy · 10B req/mo baseline active" },
    { id: 2, ts: "00:00:01", level: "ok", message: "Grafana + Prometheus scraper latency nominal (<4ms)" },
  ]);

  const rpsCanvasRef = useRef<HTMLCanvasElement>(null);
  const latCanvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    autoscale,
    burstTicks,
    failoverTicks,
    tickCount: 0,
    logSeq: 3,
    rpsHist: new Array<number>(52).fill(3850),
    p50Hist: new Array<number>(52).fill(6),
    p95Hist: new Array<number>(52).fill(11),
    p99Hist: new Array<number>(52).fill(15),
    theme: getThemeMode(),
  });

  stateRef.current.autoscale = autoscale;
  stateRef.current.burstTicks = burstTicks;
  stateRef.current.failoverTicks = failoverTicks;

  const pushLog = (level: LogEntry["level"], message: string) => {
    const s = stateRef.current;
    const sec = s.tickCount;
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    const entry: LogEntry = { id: s.logSeq++, ts: `00:${mm}:${ss}`, level, message };
    setLogs((prev) => [entry, ...prev].slice(0, 8));
  };

  useEffect(() => {
    const unsub = subscribeThemeMode((next) => {
      stateRef.current.theme = next;
    });

    const drawSeries = (
      canvas: HTMLCanvasElement | null,
      seriesList: Array<{ values: number[]; color: string; fill?: string }>,
      maxY: number
    ) => {
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(240, canvas.clientWidth);
      const h = 185;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.clearRect(0, 0, w, h);

      // Horizontal guide lines
      ctx.strokeStyle =
        stateRef.current.theme === "light"
          ? "rgba(15, 23, 42, 0.08)"
          : "rgba(148, 179, 214, 0.1)";
      ctx.lineWidth = 1;
      for (let g = 1; g <= 3; g++) {
        const gy = (h / 4) * g;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      for (const s of seriesList) {
        ctx.beginPath();
        s.values.forEach((v, idx) => {
          const x = (idx / (s.values.length - 1)) * w;
          const y = h - 10 - clamp((v / maxY) * (h - 22), 0, h - 22);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.stroke();

        if (s.fill) {
          ctx.lineTo(w, h);
          ctx.lineTo(0, h);
          ctx.closePath();
          ctx.fillStyle = s.fill;
          ctx.fill();
        }
      }
    };

    const interval = window.setInterval(() => {
      const s = stateRef.current;
      s.tickCount += 1;

      if (s.burstTicks > 0) {
        s.burstTicks -= 1;
        setBurstTicks(s.burstTicks);
      }
      if (s.failoverTicks > 0) {
        s.failoverTicks -= 1;
        setFailoverTicks(s.failoverTicks);
        if (s.failoverTicks === 0) {
          pushLog("ok", "GoWatchdog + FRR BGP ECMP converged · standby zone carrying 100% ingress");
        }
      }

      const burstFactor = s.burstTicks > 0 ? 1.85 + Math.sin(s.tickCount * 0.6) * 0.25 : 1.0;
      const rps = Math.round(3850 * burstFactor + (Math.random() - 0.5) * 260);
      const failoverPenalty = s.failoverTicks > 0 ? (s.autoscale ? 18 : 44) : 0;
      const burstPenalty = s.burstTicks > 0 ? (s.autoscale ? 5 : 22) : 0;

      const p50 = Math.max(3, Math.round(5.5 + failoverPenalty * 0.25 + burstPenalty * 0.3 + Math.random() * 2));
      const p95 = Math.max(p50 + 2, Math.round(10.5 + failoverPenalty * 0.6 + burstPenalty * 0.65 + Math.random() * 3));
      const p99 = Math.max(p95 + 2, Math.round(14.5 + failoverPenalty + burstPenalty + Math.random() * 4));

      s.rpsHist.shift();
      s.rpsHist.push(rps);
      s.p50Hist.shift();
      s.p50Hist.push(p50);
      s.p95Hist.shift();
      s.p95Hist.push(p95);
      s.p99Hist.shift();
      s.p99Hist.push(p99);

      setRpsReadout(rps);
      setP99Readout(p99);
      const currentSla =
        s.failoverTicks > 0 && !s.autoscale
          ? "99.98400%"
          : s.burstTicks > 0 && !s.autoscale
            ? "99.99620%"
            : "99.99995%";
      setSlaReadout(currentSla);

      const isLight = s.theme === "light";
      drawSeries(
        rpsCanvasRef.current,
        [
          {
            values: s.rpsHist,
            color: isLight ? "#0284c7" : "#22d3ee",
            fill: isLight ? "rgba(2, 132, 199, 0.14)" : "rgba(34, 211, 238, 0.16)",
          },
        ],
        8500
      );

      drawSeries(
        latCanvasRef.current,
        [
          { values: s.p99Hist, color: isLight ? "#e11d48" : "#fb7185" },
          { values: s.p95Hist, color: isLight ? "#d97706" : "#f59e0b" },
          { values: s.p50Hist, color: isLight ? "#059669" : "#34d399" },
        ],
        90
      );
    }, 450);

    return () => {
      window.clearInterval(interval);
      unsub();
    };
  }, []);

  return (
    <div style={{ display: "grid", gap: "1.15rem" }}>
      <div className="hero-hud">
        <div className="pill-group">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              setBurstTicks(10);
              pushLog("warn", "Traffic surge injected (~7.4k req/s); HPA & ECS Fargate scaling triggered");
            }}
          >
            Inject Traffic Burst
          </button>
          <button
            type="button"
            className="btn btn--danger btn--sm"
            onClick={() => {
              setFailoverTicks(8);
              pushLog("crit", "Primary AZ edge node drained — FRR BGP withdrawing route & rerouting");
            }}
          >
            Simulate AZ Failover
          </button>
          <button
            type="button"
            className={autoscale ? "pill pill--active" : "pill"}
            onClick={() => {
              const next = !autoscale;
              setAutoscale(next);
              pushLog("ok", `Autoscaling policy set to ${next ? "ENABLED" : "DISABLED"}`);
            }}
          >
            Autoscaling: {autoscale ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => {
              setBurstTicks(0);
              setFailoverTicks(0);
              setAutoscale(true);
              pushLog("ok", "Simulator state reset to 10B req/mo steady baseline");
            }}
          >
            Reset
          </button>
        </div>

        <div className="hero-hud__telemetry">
          <span>
            Throughput: <strong>{rpsReadout.toLocaleString()} req/s</strong>
          </span>
          <span>
            p99: <strong>{p99Readout} ms</strong>
          </span>
          <span>
            Rolling SLA:{" "}
            <strong style={{ color: slaReadout === "99.99995%" ? "var(--emerald)" : "var(--amber)" }}>
              {slaReadout}
            </strong>
          </span>
        </div>
      </div>

      <div className="sim-grid">
        <div className="sim-chart-card">
          <div className="panel__header" style={{ marginBottom: "0.5rem" }}>
            <span>Ingress Throughput (req/s)</span>
            <span className="status-pill status-pill--cyan">~10B/mo baseline</span>
          </div>
          <canvas ref={rpsCanvasRef} aria-label="Streaming requests per second chart" />
        </div>

        <div className="sim-chart-card">
          <div className="panel__header" style={{ marginBottom: "0.5rem" }}>
            <span>Latency Percentiles (ms)</span>
            <span className="mono small">
              <span style={{ color: "var(--emerald)" }}>p50</span> ·{" "}
              <span style={{ color: "var(--amber)" }}>p95</span> ·{" "}
              <span style={{ color: "var(--coral)" }}>p99</span>
            </span>
          </div>
          <canvas ref={latCanvasRef} aria-label="Streaming p50, p95, and p99 latency chart" />
        </div>
      </div>

      <div>
        <div className="panel__header" style={{ borderBottom: 0, paddingBottom: "0.35rem" }}>
          <span>Live Loki / Prometheus Event Stream</span>
          <span>Automated Chaos Telemetry</span>
        </div>
        <div className="event-log" aria-live="polite">
          {logs.map((entry) => (
            <div key={entry.id} className={`event-log__row event-log__row--${entry.level}`}>
              <span className="dim">[{entry.ts}]</span>
              <span>{entry.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
