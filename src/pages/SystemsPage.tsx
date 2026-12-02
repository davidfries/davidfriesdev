import { AwsInfraBlueprint } from "../components/viz/AwsInfraBlueprint";
import { awsBlueprint, techMatrix } from "../generated/content";

export function SystemsPage() {
  return (
    <>
      <section className="section section--flush">
        <div className="container">
          <div className="eyebrow">AWS Architecture · Self-Service Deployment PaaS</div>
          <h1>AWS Infrastructure &amp; Deployment Platform</h1>
          <p className="lead" style={{ marginBottom: "1.75rem" }}>
            Deep-dive reference architecture of the Multi-AZ AWS production and Pulumi self-service
            deployment platform powering ECS Fargate broadcast/radar APIs, EC2 high-I/O compute,
            Fortune 500 webhooks, Multi-AZ RDS, and Grafana Cloud observability. Click any component
            to inspect IAM, subnet posture, failover behavior, and Pulumi IaC.
          </p>

          <AwsInfraBlueprint />

          <div className="sr-only" aria-label="AWS architecture component summary">
            <h2>{awsBlueprint.title}</h2>
            <p>{awsBlueprint.summary}</p>
            {awsBlueprint.nodes.map((node) => (
              <div key={node.id}>
                <h3>{node.name}</h3>
                <p>{node.summary}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section section--subtle" aria-labelledby="pillars-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Engineering Pillars</div>
              <h2 id="pillars-heading">How I build production infrastructure &amp; 3D systems</h2>
            </div>
          </div>

          <div className="grid-2">
            <article className="panel panel--accent">
              <div className="panel__header">
                <span>01 · Self-Service Deployment PaaS</span>
                <span>Pulumi Automation · GHA OIDC</span>
              </div>
              <h3 className="panel__title">Programmatic AWS Stack Provisioning</h3>
              <p className="panel__body">
                Built self-service developer deployment platforms with Pulumi Automation APIs and
                dynamic resource providers, pairing ephemeral GitHub Actions OIDC credentials with
                drift-checked ECS Fargate, EC2, RDS, and SQS deployments.
              </p>
            </article>

            <article className="panel panel--accent">
              <div className="panel__header">
                <span>02 · Broadcast &amp; 3D Weather Studio</span>
                <span>WebGL2 · WebAssembly (WASM)</span>
              </div>
              <h3 className="panel__title">Live Streaming &amp; 3D Weather Models</h3>
              <p className="panel__body">
                Completely built MyRadar&apos;s Studio product for live stream/broadcast production
                and real-time 3D weather visualization across live radar feeds and weather forecast
                models powered by WebGL and WebAssembly (WASM).
              </p>
            </article>

            <article className="panel panel--accent">
              <div className="panel__header">
                <span>03 · Observability &amp; Reliability</span>
                <span>Grafana Cloud · Loki · Prometheus</span>
              </div>
              <h3 className="panel__title">Unified Metrics, Logs &amp; CI-Promoted SLOs</h3>
              <p className="panel__body">
                Operated full-stack telemetry across CloudWatch, Grafana Cloud/OSS, Prometheus,
                Thanos, and Loki — including Python + GitHub Actions pipelines that validate and
                promote dashboards across dev, non-prod, and prod lifecycles.
              </p>
            </article>

            <article className="panel panel--accent">
              <div className="panel__header">
                <span>04 · Bare-Metal &amp; Multi-Cloud K8s</span>
                <span>Mellanox · FRR · Flatcar · Proxmox</span>
              </div>
              <h3 className="panel__title">From Switch Silicon to Managed Cloud</h3>
              <p className="panel__body">
                Supported ~10B monthly retail requests at 99.99995% SLA on Envoy + Flatcar + FRR,
                operated bare-metal Kubernetes over Nvidia Mellanox BGP fabrics, and designed
                Proxmox VE + Ceph private clouds.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="matrix-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Full Stack Inventory</div>
              <h2 id="matrix-heading">Technology Matrix</h2>
            </div>
          </div>

          <div className="grid-3">
            {techMatrix.map((group) => (
              <article key={group.category} className="panel">
                <div className="panel__header">
                  <span>{group.category}</span>
                  <span>{group.items.length} tools</span>
                </div>
                <div className="tag-row">
                  {group.items.map((item) => (
                    <span key={item} className="tag">
                      {item}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
