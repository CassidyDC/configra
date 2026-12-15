import { environmentNames, runDirectory, tauriDirectory } from "../../constants.js";
import type { ResolvedSettings } from "../../contracts.js";
import { composerTools } from "./php/shared.js";
import { pythonTools } from "./python/shared.js";
import { emptyContribution } from "./shared.js";
import { swiftTools } from "./swift.js";
import type { ToolDefinition } from "./types.js";
import { viteOutput } from "./vite.js";
import { wordpressOutput } from "./webpack.js";

/**
 * Lists the ignore lines the selected tools need. WordPress core and uploads are never ignored by default.
 */
function ignoreLines(settings: ResolvedSettings): string[] {
  const { tools } = settings;
  // A run killed between a write and its rename leaves a temporary file, which the next run removes.
  const usesPython = tools.some((tool) => pythonTools.includes(tool));
  const lines = ["node_modules/", `${runDirectory}/`, "*.configra-tmp"];

  if (tools.includes("eslint") || tools.includes("phpcs") || tools.includes("phpstan") || usesPython) {
    lines.push(".cache/");
  }

  if (usesPython) {
    const { environment } = settings.python;
    const isOwn = environment === undefined || environment.startsWith("../") || environmentNames.includes(environment);

    lines.push("__pycache__/", "*.py[cod]", ...environmentNames.map((name) => `${name}/`));

    if (!isOwn) {
      lines.push(`/${environment}/`);
    }
  }

  // Anchor Composer's directories to the root, so a plugin's or theme's own `vendor/` stays tracked.
  if (tools.some((tool) => composerTools.includes(tool))) {
    const { vendor, bin } = settings.composerDirectories;

    lines.push(`/${vendor}/`, ...(bin.startsWith(`${vendor}/`) ? [] : [`/${bin}/`]));
  }

  if (tools.includes("wp-scripts") || tools.includes("wp-build")) {
    lines.push(`/${wordpressOutput}`);
  }

  // `@wordpress/build` also writes each package's compiled code into the package.
  if (tools.includes("wp-build")) {
    lines.push("/packages/*/build/", "/packages/*/build-module/", "/packages/*/build-style/");
  }

  if (tools.includes("vite") || tools.includes("webpack")) {
    lines.push(`/${viteOutput}`);
  }

  if (settings.selections.project === "nextjs") {
    lines.push("/.next/", "/out/", "next-env.d.ts");
  }

  if (tools.includes("rustfmt") || tools.includes("clippy")) {
    lines.push(
      settings.native.cargo?.directory === tauriDirectory ? `/${tauriDirectory}/target/` : "/target/",
      ...(settings.selections.project === "tauri" ? [`/${tauriDirectory}/gen/schemas/`] : []),
    );
  }

  // Xcode's own state and every build, without `Package.resolved`, which pins the package versions.
  if (tools.some((tool) => swiftTools.includes(tool))) {
    lines.push("xcuserdata/", "*.xcuserstate", "DerivedData/", "build/", ".build/", "*.xcresult", ".swiftpm/xcode/");
  }

  // The app's builds, and the frontend build that goes into them.
  if (settings.native.wails) {
    const { version, frontend } = settings.native.wails;

    lines.push(...(version === 3 ? ["/bin/", "/.task/", "/.wails/"] : ["/build/bin/"]), `/${frontend}/dist/`);
  }

  if (tools.includes("lefthook")) {
    lines.push("lefthook-local.yml");
  }

  // Anchor the personal override files to the root, so `.configra/phpcs.xml` and `.configra/phpstan.neon`
  // stay tracked.
  if (tools.includes("phpcs")) {
    lines.push("/phpcs.xml");
  }

  if (tools.includes("phpstan")) {
    lines.push("/phpstan.neon");
  }

  return lines;
}

export const gitignoreTool: ToolDefinition = {
  id: "gitignore",
  label: ".gitignore",
  description: "Ignore rules for dependencies, caches, and personal override files.",
  languages: [],
  checks: () => [],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.lines.push({
      tool: "gitignore",
      path: ".gitignore",
      lines: ignoreLines(settings),
      reason: "Ignore dependencies, tool caches, and personal override files",
    });

    return contribution;
  },
};
