import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";

import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import App from "./App";
import {
  achievements,
  aiCrawlers,
  awsBlueprint,
  certifications,
  disciplines,
  education,
  experience,
  person,
  projects,
  stats,
  techMatrix,
} from "./generated/content";
import { getPageMeta, renderHeadTagsHtml } from "./lib/meta";

export function render(url: string): string {
  return renderToString(
    <StrictMode>
      <StaticRouter location={url}>
        <App />
      </StaticRouter>
    </StrictMode>
  );
}

export function getPrerenderRoutes(): string[] {
  return [
    "/",
    "/systems/",
    "/lab/",
    "/experience/",
    "/projects/",
    "/about/",
    "/404.html",
  ];
}

export {
  achievements,
  aiCrawlers,
  awsBlueprint,
  certifications,
  disciplines,
  education,
  experience,
  getPageMeta,
  person,
  projects,
  renderHeadTagsHtml,
  stats,
  techMatrix,
};
