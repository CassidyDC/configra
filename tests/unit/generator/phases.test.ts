import { describe, expect, it } from "vitest";
import type { PlannedCommand } from "../../../src/contracts.js";
import { installWith } from "../../../src/generator/install.js";
import { createPlan } from "../../../src/generator/plan/index.js";
import { hookPreflight } from "../../../src/generator/preflight.js";
import type { ProcessResult, ProcessRunner } from "../../../src/platform/process.js";
import { inputFor, root, selectionsFor } from "../../fixtures/memory.js";

/**
 * A runner that answers every command with the same results.
 */
function runner(run: Partial<ProcessResult> = {}, stream: Partial<ProcessResult> = {}): ProcessRunner {
  return {
    run: () => ({ status: 0, stdout: "", stderr: "", ...run }),
    stream: () => ({ status: 0, ...stream }),
  };
}

const files = { "src/index.js": "export {};\n" };

describe("hook activation preflight", () => {
  it("needs the lefthook tool", () => {
    const tools = selectionsFor().tools.filter((tool) => tool !== "lefthook");
    const plan = createPlan(inputFor(files, selectionsFor({ tools })));

    expect(hookPreflight(root, plan, false, runner()).map((diagnostic) => diagnostic.code)).toEqual([
      "HOOKS_NOT_SELECTED",
    ]);
  });

  it("needs Git before it looks for a repository", () => {
    const plan = createPlan(inputFor(files));
    const [problem] = hookPreflight(root, plan, false, runner({ status: null, error: new Error("ENOENT") }));

    expect(problem).toMatchObject({ code: "PREREQUISITE_MISSING", severity: "error" });
    expect(problem?.message).toMatch(/^Activating Git hooks needs git /);
  });

  it("words a missing repository for flags and for the wizard", () => {
    const plan = createPlan(inputFor(files));
    const [problem] = hookPreflight(root, plan, false, runner({ stdout: "git version 2.50.0" }));

    expect(problem).toMatchObject({ code: "HOOKS_NO_REPOSITORY" });
    expect(problem?.message).toContain("--install-hooks needs a Git repository");
    expect(problem?.wizard).toContain("The project isn't a Git repository yet");
  });
});

describe("running an install command", () => {
  const npm: PlannedCommand = {
    phase: "install",
    manager: "npm",
    executable: "npm",
    args: ["install"],
    cwd: ".",
    approved: true,
  };

  it("says when the command couldn't start or failed", () => {
    const plan = createPlan(inputFor(files));
    const missing = installWith(
      runner({}, { status: null, error: new Error("spawn npm ENOENT") }),
      root,
      npm,
      "stderr",
      plan,
    );
    const failed = installWith(runner({}, { status: 2 }), root, npm, "stderr", plan);

    expect(missing).toEqual({ ok: false, message: "`npm install` couldn't start: spawn npm ENOENT" });
    expect(failed).toEqual({ ok: false, message: "`npm install` exited with code 2." });
  });

  it("fails a Composer install that leaves the WordPress standard unregistered", () => {
    const site = selectionsFor({ project: "wordpress-site", packages: ["wp-content/plugins/shop"] });
    const plan = createPlan(
      inputFor({ "wp-config.php": "<?php\n", "wp-content/plugins/shop/shop.php": "<?php\n" }, site),
    );
    const composer: PlannedCommand = { ...npm, manager: "composer", executable: "composer" };
    const unregistered = installWith(
      runner({ stdout: "The installed coding standards are PSR12" }),
      root,
      composer,
      "stderr",
      plan,
    );
    const registered = installWith(runner({ stdout: "PSR12, WordPress" }), root, composer, "stderr", plan);

    expect(unregistered.ok).toBe(false);
    expect(unregistered.message).toContain("doesn't list the WordPress standard");
    expect(registered).toEqual({ ok: true, message: "Ran `composer install`." });
  });
});
