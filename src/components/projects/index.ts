import type { PresetId } from "../../contracts.js";
import { macosAppProject } from "./macos-app.js";
import { nextjsProject } from "./nextjs.js";
import { nodeProject } from "./node.js";
import { laravelProject } from "./laravel.js";
import { djangoProject } from "./django.js";
import { goProject } from "./go.js";
import { phpProject } from "./php.js";
import { pythonProject } from "./python.js";
import { rustProject } from "./rust.js";
import { tauriProject } from "./tauri.js";
import type { ProjectDefinition } from "./types.js";
import { wailsProject } from "./wails.js";
import { webFrontendProject } from "./web-frontend.js";
import { wordpressPluginProject } from "./wordpress-plugin.js";
import { wordpressSiteProject } from "./wordpress-site.js";
import { wordpressThemeProject } from "./wordpress-theme.js";

export const projects: Record<PresetId, ProjectDefinition> = {
  node: nodeProject,
  "web-frontend": webFrontendProject,
  nextjs: nextjsProject,
  php: phpProject,
  laravel: laravelProject,
  python: pythonProject,
  django: djangoProject,
  go: goProject,
  rust: rustProject,
  tauri: tauriProject,
  wails: wailsProject,
  "macos-app": macosAppProject,
  "wordpress-site": wordpressSiteProject,
  "wordpress-plugin": wordpressPluginProject,
  "wordpress-theme": wordpressThemeProject,
};
