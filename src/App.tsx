import { Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "./components/Layout";
import { ScrollManager } from "./components/ScrollManager";
import { usePageMeta } from "./hooks/usePageMeta";
import { AboutPage } from "./pages/AboutPage";
import { ExperiencePage } from "./pages/ExperiencePage";
import { HomePage } from "./pages/HomePage";
import { LabPage } from "./pages/LabPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { SystemsPage } from "./pages/SystemsPage";

export function App() {
  const location = useLocation();
  usePageMeta(location.pathname);

  return (
    <Layout>
      <ScrollManager />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/systems" element={<SystemsPage />} />
        <Route path="/systems/" element={<SystemsPage />} />
        <Route path="/lab" element={<LabPage />} />
        <Route path="/lab/" element={<LabPage />} />
        <Route path="/experience" element={<ExperiencePage />} />
        <Route path="/experience/" element={<ExperiencePage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/" element={<ProjectsPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/about/" element={<AboutPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}

export default App;
