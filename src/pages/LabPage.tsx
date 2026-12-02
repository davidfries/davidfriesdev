import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BoidsConstellation3D } from "../components/viz/BoidsConstellation3D";
import { LongmontHail3D } from "../components/viz/LongmontHail3D";
import { ParticleSculptorLab } from "../components/viz/ParticleSculptorLab";

type LabTabId = "longmont-hail" | "sculptor" | "constellation";

const LAB_TABS: Array<{ id: LabTabId; label: string; badge: string; summary: string }> = [
  {
    id: "longmont-hail",
    label: 'May 9, 2023 Longmont 2"+ Hail Storm',
    badge: "Real KFTG Data · 3D WebGL2",
    summary:
      'Real historical KFTG WSR-88D reflectivity (N0B) and storm-relative velocity (N0S) tracking the 04:20Z hail core ignition through the 73 dBZ peak, cumulative ground hail swath, NWS Boulder warnings, 2.00" hen-egg hail LSRs, KLMO METARs, and ERA5 shear.',
  },
  {
    id: "sculptor",
    label: "3D Atmospheric Particle Studio",
    badge: "WebGL2 · 60k Vertices",
    summary:
      "Real-time custom weather GLSL shaders morphing up to 60,000 3D particles across a Supercell Mesocyclone, Category-5 Hurricane Eyewall, Colorado Blizzard advection, NEXRAD Doppler Storm Volume, and 250 hPa Jet Stream with live lightning flashes.",
  },
  {
    id: "constellation",
    label: "3D Wind-Vector & Pressure Swarm",
    badge: "3D Physics · Pressure Grid",
    summary:
      "Three-dimensional air-parcel simulation stratified across 1000, 500, and 250 hPa pressure levels with wind-shear proximity vectors and a live pointer-driven low-pressure cyclone eye.",
  },
];

function hashToTab(hash: string): LabTabId {
  const clean = hash.replace(/^#/, "");
  if (clean === "sculptor" || clean === "constellation") {
    return clean;
  }
  if (clean === "longmont-hail" || clean === "stl-outbreak") {
    return "longmont-hail";
  }
  return "longmont-hail";
}

export function LabPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<LabTabId>(() => hashToTab(location.hash));

  useEffect(() => {
    setActiveTab(hashToTab(location.hash));
  }, [location.hash]);

  const selectTab = (id: LabTabId) => {
    setActiveTab(id);
    navigate(`/lab/#${id}`, { replace: true });
  };

  const currentMeta = LAB_TABS.find((t) => t.id === activeTab) ?? LAB_TABS[0];

  return (
    <section className="section section--flush">
      <div className="container">
        <div className="eyebrow">Real NEXRAD Data · WebGL2 · Three.js</div>
        <h1>3D Storm &amp; Weather Visualization Lab</h1>
        <p className="lead" style={{ marginBottom: "1.65rem" }}>
          Inspect real historical WSR-88D severe hail radar volumes in 3D, scrub the May 9, 2023
          Longmont hail core progression from 04:20Z ignition to 2.00&quot;+ hen-egg hail across the
          Front Range, or explore custom 60k-particle GLSL atmospheric shaders.
        </p>

        <div
          className="pill-group lab-tabs"
          role="tablist"
          aria-label="Choose interactive lab experiment"
          style={{ marginBottom: "1.25rem" }}
        >
          {LAB_TABS.map((tab) => (
            <button
              key={tab.id}
              id={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={activeTab === tab.id ? "pill pill--active lab-tab" : "pill lab-tab"}
              onClick={() => selectTab(tab.id)}
            >
              <span className="lab-tab__label">{tab.label}</span>
              <span className="lab-tab__badge">{tab.badge}</span>
            </button>
          ))}
        </div>

        <div className="panel" style={{ marginBottom: "1.5rem" }}>
          <div className="panel__header">
            <span>{currentMeta.label}</span>
            <span className="status-pill status-pill--cyan">{currentMeta.badge}</span>
          </div>
          <p className="small muted" style={{ marginBottom: "0.35rem" }}>
            {currentMeta.summary}
          </p>

          {activeTab === "longmont-hail" ? <LongmontHail3D /> : null}
          {activeTab === "sculptor" ? <ParticleSculptorLab /> : null}
          {activeTab === "constellation" ? <BoidsConstellation3D /> : null}
        </div>
      </div>
    </section>
  );
}
