import { useEffect, useMemo, useRef, useState } from "react";
import { awsBlueprint } from "../../generated/content";
import type { AwsFlowMode, AwsLink, AwsNode, AwsPlaneId } from "../../types/content";
import { observeElementVisibility, prefersReducedMotion } from "./vizUtils";

const PLANE_FILTERS: Array<{ id: AwsPlaneId | "all"; label: string }> = [
  { id: "all", label: "Full Stack" },
  { id: "edge", label: "Edge & VPC" },
  { id: "vpc-compute", label: "Compute & I/O" },
  { id: "data", label: "Data & Queues" },
  { id: "platform", label: "Pulumi CI/CD" },
  { id: "observability", label: "Observability" },
];

const FLOW_MODES: Array<{ id: AwsFlowMode; label: string; summary: string; p95: string; throughput: string }> = [
  {
    id: "normal",
    label: "Normal Prod",
    summary: "Balanced active-active traffic across us-east-1a and us-east-1b with synchronous Multi-AZ RDS replication.",
    p95: "24 ms p95",
    throughput: "18.4k req/min",
  },
  {
    id: "burst",
    label: "Severe Weather Burst (4×)",
    summary: "Tornado outbreak radar ingest & live broadcast load scales ECS Fargate, EC2 NVMe workers, and SQS webhook fanout.",
    p95: "31 ms p95",
    throughput: "74.2k req/min",
  },
  {
    id: "deploy",
    label: "Self-Service Deploy",
    summary: "GitHub Actions OIDC builds OCI + WASM bundles to ECR while Pulumi Automation API rolls ECS tasks with zero downtime.",
    p95: "24 ms p95",
    throughput: "Zero-drop rolling",
  },
  {
    id: "failover",
    label: "AZ-a Outage Failover",
    summary: "us-east-1a is cordoned: Multi-AZ ALB drains AZ-a targets, RDS Standby promotes in us-east-1b, and AZ-b pool absorbs 100% traffic.",
    p95: "29 ms p95",
    throughput: "100% on us-east-1b",
  },
];

const PLANE_ACCENT: Record<AwsPlaneId, string> = {
  edge: "var(--accent)",
  "vpc-compute": "var(--amber)",
  data: "var(--emerald)",
  platform: "#a855f7",
  observability: "#38bdf8",
};

function computeAnchors(a: AwsNode, b: AwsNode): { x1: number; y1: number; x2: number; y2: number; path: string } {
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  const bx = b.x + b.w / 2;
  const by = b.y + b.h / 2;

  const dx = bx - ax;
  const dy = by - ay;

  let x1 = ax;
  let y1 = ay;
  let x2 = bx;
  let y2 = by;

  if (Math.abs(dy) >= Math.abs(dx) * 0.55) {
    y1 = dy > 0 ? a.y + a.h : a.y;
    y2 = dy > 0 ? b.y : b.y + b.h;
    const midY = (y1 + y2) / 2;
    return {
      x1,
      y1,
      x2,
      y2,
      path: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
    };
  }

  x1 = dx > 0 ? a.x + a.w : a.x;
  x2 = dx > 0 ? b.x : b.x + b.w;
  const midX = (x1 + x2) / 2;
  return {
    x1,
    y1,
    x2,
    y2,
    path: `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`,
  };
}

function getNodeStatusBadge(node: AwsNode, flowMode: AwsFlowMode): { text: string; tone: "ok" | "cyan" | "warn" | "danger" } {
  if (flowMode === "failover") {
    if (node.azAffected === "a") {
      return { text: "AZ-a DRAINED", tone: "danger" };
    }
    if (node.id === "rds-standby") {
      return { text: "PROMOTED PRIMARY", tone: "warn" };
    }
    if (node.id === "compute-pool-b" || node.id === "ecs-webhooks" || node.id === "nat-b") {
      return { text: "ABSORBING 100%", tone: "ok" };
    }
  }
  if (flowMode === "deploy" && node.plane === "platform") {
    return { text: "DEPLOYING STACK", tone: "cyan" };
  }
  if (flowMode === "burst" && (node.id.startsWith("ecs") || node.id.startsWith("ec2") || node.id === "sqs-events" || node.id === "cloudfront")) {
    return { text: "AUTO-SCALING 4×", tone: "warn" };
  }
  return { text: "HEALTHY · ACTIVE", tone: "ok" };
}

export function AwsInfraBlueprint() {
  const [planeFilter, setPlaneFilter] = useState<AwsPlaneId | "all">("all");
  const [flowMode, setFlowMode] = useState<AwsFlowMode>("normal");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("pulumi-platform");

  const wrapRef = useRef<HTMLDivElement>(null);
  const pathRefs = useRef<Record<string, SVGPathElement | null>>({});
  const dotRefs = useRef<Record<string, SVGCircleElement | null>>({});

  const nodeMap = useMemo(() => {
    const map = new Map<string, AwsNode>();
    for (const n of awsBlueprint.nodes) map.set(n.id, n);
    return map;
  }, []);

  const selectedNode = nodeMap.get(selectedNodeId) ?? awsBlueprint.nodes[0];

  const isLinkActive = (link: AwsLink): boolean => {
    const matchesPlane = planeFilter === "all" || link.planes.includes(planeFilter);
    if (!matchesPlane) return false;
    if (flowMode === "failover" && link.azAffected === "a") return false;
    if (flowMode === "normal" && link.flowModes.includes("normal")) return true;
    return link.flowModes.includes(flowMode);
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;

    const reduced = prefersReducedMotion();
    let visible = true;
    let rafId = 0;

    const unsubVis = observeElementVisibility(el, (v) => {
      visible = v;
    });

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (reduced || !visible) return;

      const speed = flowMode === "burst" ? 0.55 : flowMode === "deploy" ? 0.42 : 0.32;
      awsBlueprint.links.forEach((link, idx) => {
        const dot = dotRefs.current[link.id];
        const pathEl = pathRefs.current[link.id];
        if (!dot || !pathEl) return;

        const matchesPlane = planeFilter === "all" || link.planes.includes(planeFilter);
        const azDown = flowMode === "failover" && link.azAffected === "a";
        const active =
          matchesPlane &&
          !azDown &&
          (link.flowModes.includes(flowMode) || (flowMode === "failover" && link.flowModes.includes("normal")));

        if (!active) {
          dot.setAttribute("opacity", "0");
          return;
        }

        const totalLen = pathEl.getTotalLength();
        if (totalLen <= 0) return;
        const phase = ((now * 0.001 * speed + idx * 0.17) % 1 + 1) % 1;
        const pt = pathEl.getPointAtLength(phase * totalLen);
        dot.setAttribute("cx", pt.x.toFixed(1));
        dot.setAttribute("cy", pt.y.toFixed(1));
        dot.setAttribute("opacity", "1");
      });
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unsubVis();
    };
  }, [flowMode, planeFilter]);

  const activeScenarioMeta = FLOW_MODES.find((f) => f.id === flowMode) ?? FLOW_MODES[0];
  const inspectorStatus = getNodeStatusBadge(selectedNode, flowMode);

  return (
    <div className="aws-blueprint" ref={wrapRef}>
      {/* Controls & Live Scenario Telemetry Header */}
      <div className="aws-blueprint__bar">
        <div className="pill-group" role="group" aria-label="Filter AWS architectural plane">
          {PLANE_FILTERS.map((pf) => (
            <button
              key={pf.id}
              type="button"
              className={planeFilter === pf.id ? "pill pill--active" : "pill"}
              onClick={() => setPlaneFilter(pf.id)}
            >
              {pf.label}
            </button>
          ))}
        </div>

        <div className="pill-group" role="group" aria-label="Simulate AWS operational mode">
          {FLOW_MODES.map((fm) => (
            <button
              key={fm.id}
              type="button"
              className={
                flowMode === fm.id
                  ? fm.id === "failover"
                    ? "pill pill--danger"
                    : "pill pill--active"
                  : "pill"
              }
              onClick={() => setFlowMode(fm.id)}
            >
              {fm.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Scenario Banner */}
      <div className={flowMode === "failover" ? "aws-scenario aws-scenario--failover" : "aws-scenario"}>
        <div>
          <span className="mono small" style={{ color: flowMode === "failover" ? "var(--coral)" : "var(--accent)", fontWeight: 600 }}>
            {activeScenarioMeta.label.toUpperCase()}
          </span>
          <div className="small muted">{activeScenarioMeta.summary}</div>
        </div>
        <div className="aws-scenario__stats">
          <span className="status-pill status-pill--cyan">{activeScenarioMeta.p95}</span>
          <span className={flowMode === "failover" ? "status-pill status-pill--warn" : "status-pill status-pill--ok"}>
            {activeScenarioMeta.throughput}
          </span>
        </div>
      </div>

      {/* Blueprint Canvas + Detailed Service Inspector */}
      <div className="aws-blueprint__grid">
        <div className="aws-canvas-shell">
          <svg
            viewBox="0 0 1160 744"
            className="aws-svg"
            role="img"
            aria-label="Interactive Multi-AZ AWS Production Architecture Diagram"
          >
            {/* Outer Region & Plane Framing Zones */}
            <rect x="24" y="20" width="530" height="118" rx="12" className="aws-zone aws-zone--edge" />
            <text x="38" y="42" className="aws-zone__title">
              AWS GLOBAL EDGE · DNS &amp; WAF
            </text>

            <rect x="574" y="20" width="562" height="118" rx="12" className="aws-zone aws-zone--platform" />
            <text x="588" y="42" className="aws-zone__title">
              DEPLOYMENT CONTROL PLANE · PULUMI AUTOMATION + OIDC
            </text>

            <rect x="24" y="152" width="1112" height="444" rx="14" className="aws-zone aws-zone--vpc" />
            <text x="40" y="176" className="aws-zone__title">
              AWS REGION {awsBlueprint.region.toUpperCase()} · PRODUCTION VPC ({awsBlueprint.vpcCidr}) · INTERNET GATEWAY
            </text>

            {/* Availability Zone A */}
            <rect
              x="40"
              y="190"
              width="528"
              height="392"
              rx="12"
              className={
                flowMode === "failover"
                  ? "aws-az aws-az--failed"
                  : "aws-az"
              }
            />
            <text x="54" y="212" className="aws-az__title">
              AZ-A: us-east-1a {flowMode === "failover" ? "· DRAINED / IMPAIRED" : "· PRIMARY AZ"}
            </text>
            <rect x="50" y="220" width="222" height="80" rx="8" className="aws-subnet aws-subnet--public" />
            <text x="60" y="295" className="aws-subnet__cidr">Public Subnet 10.0.1.0/24</text>

            <rect x="50" y="314" width="508" height="148" rx="8" className="aws-subnet aws-subnet--app" />
            <text x="60" y="332" className="aws-subnet__cidr">Private App Subnet 10.0.11.0/24 (Zero Public IPs · NAT Egress)</text>

            <rect x="50" y="472" width="508" height="100" rx="8" className="aws-subnet aws-subnet--data" />
            <text x="60" y="490" className="aws-subnet__cidr">Private Data Subnet 10.0.21.0/24 (SG Isolated · VPCE)</text>

            {/* Availability Zone B */}
            <rect x="592" y="190" width="528" height="392" rx="12" className="aws-az aws-az--healthy" />
            <text x="606" y="212" className="aws-az__title">
              AZ-B: us-east-1b {flowMode === "failover" ? "· ACTIVE FAILOVER TARGET (100%)" : "· ACTIVE HA PEER"}
            </text>
            <rect x="888" y="220" width="222" height="80" rx="8" className="aws-subnet aws-subnet--public" />
            <text x="898" y="295" className="aws-subnet__cidr">Public Subnet 10.0.2.0/24</text>

            <rect x="602" y="314" width="508" height="148" rx="8" className="aws-subnet aws-subnet--app" />
            <text x="612" y="332" className="aws-subnet__cidr">Private App Subnet 10.0.12.0/24 (Zero Public IPs · Multi-AZ Pool)</text>

            <rect x="602" y="472" width="508" height="100" rx="8" className="aws-subnet aws-subnet--data" />
            <text x="612" y="490" className="aws-subnet__cidr">Private Data Subnet 10.0.22.0/24 (Sync Standby + S3 GW VPCE)</text>

            {/* Observability Band */}
            <rect x="24" y="610" width="1112" height="114" rx="12" className="aws-zone aws-zone--obs" />
            <text x="40" y="634" className="aws-zone__title">
              UNIFIED OBSERVABILITY &amp; SLO PLANE (CLOUDWATCH + GRAFANA CLOUD + LOKI + PROMETHEUS)
            </text>

            {/* Architectural Links + Flow Pulses */}
            {awsBlueprint.links.map((link) => {
              const fromNode = nodeMap.get(link.from);
              const toNode = nodeMap.get(link.to);
              if (!fromNode || !toNode) return null;
              const geom = computeAnchors(fromNode, toNode);
              const active = isLinkActive(link);
              const azDown = flowMode === "failover" && link.azAffected === "a";
              const isRelatedToSelected =
                link.from === selectedNodeId || link.to === selectedNodeId;
              const strokeColor = azDown
                ? "var(--coral)"
                : active && isRelatedToSelected
                ? "var(--accent)"
                : link.planes.includes("platform")
                ? "#a855f7"
                : link.planes.includes("observability")
                ? "#38bdf8"
                : "var(--emerald)";

              return (
                <g key={link.id}>
                  <path
                    ref={(el) => {
                      pathRefs.current[link.id] = el;
                    }}
                    d={geom.path}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isRelatedToSelected ? 2.4 : active ? 1.7 : 1.1}
                    strokeOpacity={azDown ? 0.2 : active ? (isRelatedToSelected ? 0.92 : 0.65) : 0.16}
                    strokeDasharray={link.dashed || azDown ? "5 4" : undefined}
                  />
                  <circle
                    ref={(el) => {
                      dotRefs.current[link.id] = el;
                    }}
                    r={flowMode === "burst" ? 4.2 : 3.4}
                    fill={strokeColor}
                    opacity={0}
                  />
                </g>
              );
            })}

            {/* Clickable AWS Service Nodes */}
            {awsBlueprint.nodes.map((node) => {
              const isSelected = node.id === selectedNodeId;
              const matchesPlane = planeFilter === "all" || node.plane === planeFilter;
              const isDrained = flowMode === "failover" && node.azAffected === "a";
              const isPromoted =
                flowMode === "failover" &&
                (node.id === "rds-standby" || node.id === "compute-pool-b");
              const isBursting =
                flowMode === "burst" &&
                (node.id.startsWith("ecs") || node.id.startsWith("ec2") || node.id === "sqs-events");
              const accent = isDrained
                ? "var(--coral)"
                : isPromoted || isBursting
                ? "var(--amber)"
                : PLANE_ACCENT[node.plane];

              return (
                <g
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${node.name}`}
                  className={isSelected ? "aws-node aws-node--selected" : "aws-node"}
                  style={{ opacity: matchesPlane ? (isDrained ? 0.56 : 1) : 0.28 }}
                  onClick={() => setSelectedNodeId(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedNodeId(node.id);
                    }
                  }}
                >
                  <rect
                    x={node.x}
                    y={node.y}
                    width={node.w}
                    height={node.h}
                    rx={8}
                    className="aws-node__box"
                    stroke={isSelected ? "var(--accent)" : accent}
                    strokeWidth={isSelected ? 2.4 : 1.35}
                  />
                  <rect
                    x={node.x}
                    y={node.y}
                    width={5}
                    height={node.h}
                    rx={2}
                    fill={accent}
                  />
                  <text x={node.x + 14} y={node.y + 22} className="aws-node__title">
                    {node.shortLabel}
                  </text>
                  <text x={node.x + 14} y={node.y + 39} className="aws-node__sub">
                    {node.service}
                  </text>
                  {node.h >= 56 ? (
                    <text x={node.x + 14} y={node.y + 52} className="aws-node__meta">
                      {isDrained ? "DRAINED · AZ-a DOWN" : isPromoted ? "PROMOTED ACTIVE" : node.cidrOrScope}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Service Details & Pulumi IaC Inspector */}
        <aside className="aws-inspector" aria-live="polite">
          <div className="panel__header">
            <span>AWS Service Inspector</span>
            <span className={`status-pill status-pill--${inspectorStatus.tone}`}>
              {inspectorStatus.text}
            </span>
          </div>

          <div>
            <div className="mono small" style={{ color: "var(--accent)" }}>
              {selectedNode.service} · {selectedNode.cidrOrScope}
            </div>
            <h3 style={{ margin: "0.25rem 0 0.5rem" }}>{selectedNode.name}</h3>
            <p className="small muted">{selectedNode.summary}</p>
          </div>

          <div className="aws-inspector__block">
            <div className="aws-inspector__label">IAM &amp; Network Security Posture</div>
            <p className="small muted">{selectedNode.iamAndNet}</p>
          </div>

          <div className="aws-inspector__block">
            <div className="aws-inspector__label">Scaling &amp; Failover Design</div>
            <p className="small muted">{selectedNode.scalingAndFailover}</p>
          </div>

          <div className="tag-row">
            {selectedNode.metrics.map((m) => (
              <span key={m} className="tag tag--highlight">
                {m}
              </span>
            ))}
          </div>

          <div className="aws-inspector__block">
            <div className="aws-inspector__label">Pulumi TypeScript IaC Pattern</div>
            <pre className="aws-iac-pre">
              <code>{selectedNode.iacSnippet.trim()}</code>
            </pre>
          </div>
        </aside>
      </div>
    </div>
  );
}
