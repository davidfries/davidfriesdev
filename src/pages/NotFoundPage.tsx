import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <section className="section section--flush">
      <div className="container">
        <div className="eyebrow">HTTP 404 · Route Not Found</div>
        <h1>Signal lost on this route</h1>
        <p className="lead" style={{ marginBottom: "1.75rem" }}>
          The path you requested does not exist on <code>davidfries.dev</code>. Jump back to the 3D
          particle studio or systems explorer below.
        </p>
        <div className="btn-group">
          <Link to="/" className="btn btn--primary">
            Return Home
          </Link>
          <Link to="/lab/" className="btn btn--secondary">
            Open 3D Lab
          </Link>
          <Link to="/systems/" className="btn btn--ghost">
            View Systems
          </Link>
        </div>
      </div>
    </section>
  );
}
