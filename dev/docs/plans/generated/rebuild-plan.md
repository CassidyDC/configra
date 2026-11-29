# Restructure and release Configra 0.1.0

Generated on 2026-11-29 from a review of the `refactor` branch at `74d9337`. This is the working plan for the first release. It holds the restructure, the release work left over from the archived [refactor-plan.md](../archive/refactor-plan.md), its test and release gates, and its recurring checks. The archived plan still describes the first release's product behavior. Nothing here changes the public CLI, JSON output, saved-config schema, or generated files. [next-release-plan.md](next-release-plan.md) holds the work deferred past the first release.

## Recommendation

Restructure in place. Don't rewrite. The code already follows the planned layers, all 143 offline tests pass in about 9 seconds, and `examples/` pins the generated output byte for byte. A rewrite would throw away that safety net one week before the first publish. The problems are concentrated in a few oversized modules, some layering that leaks across `cli/` and `generator/`, scattered constants and diagnostic codes, and repository clutter. Each can be fixed in a small commit that leaves `examples/` unchanged.

Sequence, decided on 2026-11-29:

1. Complete milestones A–H before publishing `0.1.0`, in order.
2. Rerun every launch gate on the restructured code (milestone I), because the 2026-11-23 results predate it.
3. Publish `0.1.0` (milestone J), then squash-merge `refactor` into `main`.

## Current state

| Area            | Measure                                                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Source          | 50 files, about 9,400 lines in `src/`                                                                                                           |
| Largest files   | `generator/plan.ts` 1,169, `cli/prompts/wizard.ts` 862, `cli/commands/workflow.ts` 580, `generator/apply.ts` 412, `components/tools/php.ts` 390 |
| Tests           | 18 files, 143 offline tests in 9.3 s, plus consumer and smoke projects                                                                          |
| Tracked files   | 1,013, of which 727 are the archived previous code and 22 are stray images                                                                      |
| Repository size | `generated_images/` 18 MB, `dev/docs/references/previous-code/` 4 MB, `dev/assets/logos/` 0.9 MB                                                |

## Findings

### Repository contents

- **Stray images.** `generated_images/` held 22 `exec-*.png` files (18 MB) committed with the logo concepts in `690dce0`. Nothing referenced them, and `155420c` and `3cb26b6` deleted them. Squash-merging `refactor` into `main` keeps the 18 MB out of `main`'s history without rewriting the branch.
- **Archived code.** `dev/docs/references/previous-code/` is already scheduled for deletion before release. Its entry in `.configra/config.json` `exclusions.add` flows into `lefthook.yml`, `.prettierignore`, and every check scope, so remove both together.
- **Logo concepts.** `dev/assets/logos/` holds 11 color options plus 4 named sets. Keep the `electric-iris/` set, which is the only one with dark variants, and move the other sets, `color-options/`, the standalone wordmark, and the color preview out of the package repository.
- **Untracked leftovers.** An empty `test-project/` sits at the root. `.build/` is ignored but nothing in the scripts writes to it, so check whether its ignore and exclusion entries are still needed.
- **Recovering removed files.** The archived code, the logo concepts, and the images exist only in `refactor`'s commits. `main` has never held them, and the squash merge in milestone J won't bring those commits into `main`, so deleting the branch afterwards would leave them unreachable. Record each removal in `dev/docs/references/removed-files.md` and tag the last commit that still contains the files, so the record keeps working after the merge.

### Layering

- **Orchestration lives in the CLI.** [workflow.ts](../../../../src/cli/commands/workflow.ts) runs discovery, normalization, planning, apply, install, and hook activation, and takes the CLI's `ParsedArgs`. The wizard imports it too. The generator can't be called without CLI types, and tests reach it through `cli/`. Move it to `generator/workflow.ts` behind a typed request and keep the mapping from flags to that request in `cli/`.
- **The output contract mixes with text rendering.** [output.ts](../../../../src/cli/output.ts) defines the versioned `OutputDocument`, which is a public contract, next to the terminal preview and styles. Split the document type and builders from the text renderer.
- **Path constants live in the planner.** `configPath` and `statePath` are exported from `plan.ts` and imported by `output.ts` and `main.ts`, while help, options, wizard, and workflow messages repeat `.configra/config.json` as literals.
- **No enforced boundaries.** `import-x/no-cycle` is on, but nothing stops `generator/` or `components/` from importing `cli/`. Add `import-x/no-restricted-paths` zones: `components/` imports only `contracts` and its own modules, `generator/` never imports `cli/`, and `platform/` imports neither.

### Code

- **`plan.ts` does seven jobs.** `createPlan` alone spans about 270 lines covering competing configs, files, lines, manifests, the saved config, the ownership state, and dependency changes. `planManifest` is another 210 lines. Split it into a `generator/plan/` directory with one module per job and a short `createPlan` that sequences them.
- **`wizard.ts` is one large switch.** `askStep` is a 270-line `switch` over step IDs. Replace it with a `Record<StepId, Step>` table where each step owns its question, its answer update, and its dependent steps, and move the error-to-question mapping into its own module.
- **`install.ts` holds three concerns.** Preflight, dependency installation, and hook activation share one file, though the refactor plan names `activate-hooks.ts`. Split them.
- **`php.ts` holds three tools.** Split `php-lint`, `phpcs`, and `phpstan` into `components/tools/php/` with a shared module, and move their helper scripts into that directory's `assets/`.
- **Duplicated constants.** `dealerdirect/phpcodesniffer-composer-installer` is declared separately in `install.ts` and `php.ts`. The planner decodes JSON Pointer escapes by hand although `edits.ts` exports `fromPointer`.
- **IDs are declared twice.** `contracts.ts` declares the `PresetId`, `LanguageId`, `ToolId`, and `StandardId` unions, and `registry.ts` declares the matching records and `standardIds` and `commitMessageModes` arrays. Declare each ID list once `as const`, derive the union from it, and check registries with `satisfies Record<ToolId, ToolDefinition>`.
- **Diagnostic codes are scattered literals.** 48 codes, most used once, are written inline across 8 files. They're part of the stable JSON contract but can't be listed or checked. Add a `diagnostics.ts` catalog with a `DiagnosticCode` union and small constructors, so a typo fails type checking and the docs can list every code from one place. Keep the published schema's `code` a plain string so the contract doesn't change.
- **Dead scaffolding.** Every tool sets `available: true`, so the `available` field, the wizard's disabled branch, and `SELECTION_TOOL_UNAVAILABLE` no longer do anything. Remove them and reintroduce the flag with the first next-release tool that ships before its renderer, following the rule to add code only when something needs it.
- **Name collision.** `contracts.ts` `CommandSpec` is an executable with arguments, and `cli/options.ts` `CommandSpec` is a help entry. Rename the second to `CommandDefinition`.
- **Serialization casts.** Four `as unknown as JsonValue` casts in `plan.ts` convert the TypeBox config and state types. Give the state module typed `serializeConfig` and `serializeState` functions so the planner needs no casts.

### Tests

- **Almost every test goes through the CLI.** Integration tests call `runCli`, and only `edits`, `normalize`, `args`, `help`, and the helper scripts have unit tests. The planner, resolver, discovery, and each renderer are covered only end to end and through the `examples/` snapshots. After the planner split, add unit tests per planner module, such as compatible-range reuse, line ownership, and owned-field removal.
- **The planner needs real directories.** `Snapshot` reads lazily from disk, so planner tests have to create temporary projects. Extract a `SnapshotSource` interface and add an in-memory source for unit tests, keeping the disk source for integration tests.
- **Fixtures are referenced but missing.** `tsconfig.json` excludes `tests/fixtures` and the refactor plan lists it, but the directory doesn't exist. WordPress site skeletons are built inline in 11 places across the integration and consumer tests. Move shared project builders, such as a full site and a `wp-content` project, into `tests/fixtures/`.
- **No coverage report.** `coverage/` is ignored and excluded, but nothing produces it. Add `@vitest/coverage-v8` and a `test:coverage` script to guide the new unit tests, without a threshold gate.

### Configuration and scripts

- **Add `erasableSyntaxOnly`.** `dev/scripts/` runs through Node's type stripping, so turning on `erasableSyntaxOnly` in `tsconfig.json` keeps source, tests, and scripts runnable the same way.
- **Avoid the shell in the build.** [build.ts](../../../../dev/scripts/build.ts) runs `npx tsc` with `shell: true` on Windows. Run `process.execPath` with `typescript/bin/tsc` resolved from `node_modules` instead. It also runs `chmod 755` on each asset's directory rather than on the assets, so check what that line is for.
- **Add one pre-commit command.** `AGENTS.md` asks for type checking, linting, formatting, and tests before each commit. Add `npm run check` to run all four, and point `AGENTS.md` at it.
- **Keep the managed files generated.** Change shared settings only through `.configra/config.json` and `node dist/cli/index.js update`, as `AGENTS.md` requires. Lefthook's repeated 12-line `exclude` lists are generated output for every consumer. Treat shortening them, such as with YAML anchors, as a product change for the next release, not part of this restructure.

### Continuous integration

- **Reuse the gates in the release.** `release.yml` repeats every CI step. Turn `ci.yml`'s jobs into a reusable workflow, call it from both, and keep only packing, the tarball smoke test, and publishing in the release job.
- **Widen the consumer path filter.** `consumer.yml` runs on `src/components/**` and `src/generator/**` but not `src/platform/package-managers/**`, which builds the npm and Composer commands it tests. Add `src/platform/**` and `package-lock.json`.
- **Keep the full smoke matrix.** All 9 cells of the OS and Node.js matrix build, pack, and install the CLI. Keep them all, so differences between Node.js 24 releases and the latest release surface in the packed CLI too.

### Documentation

- The archived plan's [Filesystem structure](../archive/refactor-plan.md#filesystem-structure) lists `activate-hooks.ts`, `tests/fixtures/`, and `docs/`, none of which exist. The [target structure](#target-structure) below replaces it. Keep this plan's copy current as the work lands.
- The archived plan is 75 KB and is now the only description of the product behavior. After release, move the stable contract (JSON output, diagnostic codes, saved-config fields, and exit codes) into `docs/` as it proposes, so contributors don't need the archive.

## Target structure

Only changed or new paths are annotated.

```text
src/
  cli/
    index.ts
    main.ts
    args.ts
    options.ts                 # CommandSpec renamed to CommandDefinition
    help.ts
    request.ts                 # New: ParsedArgs and wizard answers to a WorkflowRequest
    output/
      document.ts              # Moved: versioned OutputDocument and builders
      text.ts                  # Moved: text preview, outcome, and styles
    prompts/
      prompter.ts
      approval.ts
      wizard.ts                # Step loop only
      steps.ts                 # New: Record<StepId, Step> table
      plan-errors.ts           # New: diagnostics mapped to the answer that fixes them
    version.ts
  generator/
    workflow.ts                # Moved from cli/commands/workflow.ts, takes a WorkflowRequest
    normalize.ts
    discover.ts
    resolve.ts
    wordpress.ts
    edits.ts
    plan/
      index.ts                 # createPlan sequencing only
      context.ts               # Context, decisions, and conflicts
      competing.ts
      files.ts
      lines.ts
      manifest.ts
      removals.ts
      scripts.ts
      selections.ts            # Saved config and ownership state changes
      dependencies.ts
    apply.ts
    preflight.ts               # Split from install.ts
    install.ts
    activate-hooks.ts          # Split from install.ts
    state/
  components/
    ids.ts                     # New: ID lists as const, with the unions derived from them
    registry.ts
    dependency-ranges.ts
    projects/
    languages/
    ui/
    tools/
      php/                     # Split from php.ts
        shared.ts
        lint.ts
        phpcs.ts
        phpstan.ts
        assets/                # php-lint and php-tool helper scripts
      assets/                  # commit-msg helper script
      ...
  platform/
    filesystem.ts              # SnapshotSource interface with disk and memory sources
    ...
  contracts.ts                 # Types only; ID unions re-exported from components/ids.ts
  diagnostics.ts               # New: DiagnosticCode catalog and constructors
  paths.ts                     # New: .configra/ paths and shared package names
tests/
  fixtures/                    # New: shared project builders
  unit/                        # Adds planner, resolver, discovery, and renderer tests
  integration/
  consumer/
  smoke/
```

## Milestones

Each milestone is one or more commits. Every commit must pass `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`, and leave `git diff --exit-code examples/` clean without running `npm run examples:update`. Run `npm run test:smoke` when a milestone moves files that the build copies or the CLI entry point loads, and `npm run test:consumer` when it touches renderers, install commands, or dependency sets.

1. [ ] **A. Repository cleanup.** Port anything still open in the archive's `docs/issues.md` into the plans first. Then tag the last commit that contains every file this milestone removes as `archive/pre-cleanup` and push the tag. Delete `dev/docs/references/previous-code/`, remove its exclusion from `.configra/config.json`, rebuild, and run `node dist/cli/index.js update`. Remove `test-project/`, and remove `.build/` with its ignore and exclusion entries if nothing needs them. Keep `dev/assets/logos/electric-iris/` and move the other logo concepts out of the repository. Add `dev/docs/references/removed-files.md` with one entry per removed path: what it held, the tag or commit that last contains it, the commit that removed it, the parts that might be worth recovering, and the `git restore --source=<ref> -- <path>` command that brings it back. Include the `generated_images/` deletions in `155420c` and `3cb26b6`. Update `AGENTS.md` to point at the record instead of the archive.
2. [ ] **B. Guardrails.** Add the `import-x/no-restricted-paths` zones, initially allowing the existing `workflow.ts` exception. Add text-preview snapshots beside each example's `plan.json` so later moves can't change the preview either. Add `npm run check`.
3. [ ] **C. Shared definitions.** Add `components/ids.ts`, `paths.ts`, and `diagnostics.ts`, and move every literal to them. Remove the `available` flag and its diagnostic. Rename the help `CommandSpec`. Add typed config and state serializers. Add a diagnostic code reference to the README, and a unit test that it lists every catalog code.
4. [ ] **D. Workflow extraction.** Move `workflow.ts` to `generator/` behind a `WorkflowRequest`. Add `cli/request.ts`. Split `output.ts`. Remove the layering exception from milestone B.
5. [ ] **E. Planner split.** Move `plan.ts` into `generator/plan/` one function at a time, starting with dependencies, selections, and removals, which have the fewest shared dependencies. Replace the hand-written pointer decoding with `fromPointer`.
6. [ ] **F. Remaining splits.** Split the wizard into its loop, step table, and error mapping. Split `install.ts` into preflight, install, and hook activation. Split the PHP tools and move their assets, then run the smoke and consumer tests.
7. [ ] **G. Tests.** Add the `SnapshotSource` interface and memory source. Add unit tests for each planner module, the resolver, discovery, and each renderer. Move shared project builders into `tests/fixtures/`. Add the coverage script and use one report to find untested branches.
8. [ ] **H. Tooling, CI, and docs.** Add `erasableSyntaxOnly`, remove the shell from the build, reuse the CI gates in the release workflow, and widen the consumer path filter. Update this plan's target structure and `AGENTS.md`, and record internal changes in `CHANGELOG.md` only where they affect contributors.
9. [ ] **I. Launch gates.** Rerun the [test and release gates](#test-and-release-gates) on the restructured code: the CI matrix, `npm run test:consumer`, the packed tarball's file list, and the documented quickstart from the tarball in a real terminal with real commits. The gates last passed on 2026-11-23, before the restructure.
10. [ ] **J. First release.** Confirm `@cassidydc/configra` is still available on npm. Date the `0.1.0` section of `CHANGELOG.md` and update `README.md`. On npmjs.com, add a trusted publisher for this repository with the workflow file `release.yml` and the environment `npm`. Create a GitHub release tagged `v0.1.0`, which runs `.github/workflows/release.yml` to test and publish the tarball. Then squash-merge `refactor` into `main`.

## Test and release gates

Carried over from the archived plan. Milestone I runs all of them before the first release.

| When                                    | Required checks                                                                                                                                                                                                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every PR                                | Type checking, linting, formatting, offline planner and CLI tests, and packed smoke tests on Linux, macOS, and Windows. Exercise the real installed `configra` executable or Windows shim from a clean consumer. Cover the minimum supported Node.js version.                    |
| When a preset or dependency set changes | Clean consumer installs using the generated manifests with the minimum and latest supported npm, Composer, and PHP versions. Run each affected check with passing and failing inputs. Verify the actual config the tool loads and exercise hook or build outputs where relevant. |
| Scheduled and before public releases    | Verify supported dependency ranges in a fresh consumer and repeat the documented quickstart. Use a real terminal for the wizard and real commits for hook activation, staged checks, and commit-message rules.                                                                   |

- Run the preset gate with `npm run test:consumer`. The `Consumer installs` workflow runs it on Linux and Windows with Node.js 24.15 and the latest release when a preset, the generator, or a dependency set changes, and weekly. It covers each JavaScript, TypeScript, and React combination, and milestone 6 adds the Composer and PHP cases.
- Keep representative generated examples and compare normalized plans across equivalent projects in differently named checkout directories. Verify that adding a tooling manifest to an existing project preserves how its JavaScript files run.
- Inject failures at each write boundary, including the final state write. Test concurrent runs, canceled previews, and reruns after an interrupted write when affected files have since been edited. Include first generation, updates and removals, symlink and Git-boundary changes after planning, CRLF checkouts, permission preservation, matching user-owned content, conflict decisions on repeat runs, and invalid or unsupported schemas.
- Cover prompt, flag, and JSON equivalence, partial overrides, omitted and empty settings, `--cwd` with an alternate config, missing configs, and stdout isolation when validation or subprocess execution fails. Cover `--config` paths relative to the caller, `--on-conflict` with both actions, `--exit-code` with and without pending changes, and `init` against a target that already has a saved config. Verify that save-only writes just `.configra/config.json` and dry runs and canceled previews leave the project untouched.
- Test bare `configra`, both help aliases, and each command's help through the packed CLI. Verify that each accepted flag appears with its purpose and supported values, that command help matches parser availability, and that help works outside a project.
- Test switching presets with `update`, such as `node` to `wordpress-site`, including removal of unchanged owned files the new preset no longer needs.
- Test preview parity, collisions with existing script names, reuse of compatible dependencies, and conflicts when an existing dependency cannot meet the selected tool's needs. Verify generation-only and requested-install behavior with missing target executables.
- Verify installation independently of generation and activation. Remove the last managed dependency, save the generated files, then reconcile on a separate run with no file changes. Repeat after a simulated install failure. Include a locked Composer app with an unrelated dependency that could be upgraded, a lifecycle script, and explicit plugin allow and deny settings. Use a fresh checkout with no Configra installed to run the generated checks after installing their dependencies.
- Confirm that `@cassidydc/configra` is available and publish the first release as `0.1.0`. Treat the CLI and JSON contract as changeable during `0.x` and record breaking changes in the changelog. Build the release tarball with `npm pack` and check its file list, public CLI entry point, schemas, and runtime templates. Test the quickstart from that artifact. Update `README.md` and `CHANGELOG.md`. Publish the same verified tarball as `@cassidydc/configra`. [Publishing a public scoped npm package](https://docs.npmjs.com/creating-and-publishing-an-organization-scoped-package/)

### Recurring checks

Repeat these checks on the given schedule and record each result here until the item is resolved.

- [ ] **Monthly: Stylelint 18 support in `@wordpress/stylelint-config`.** Next check on 2026-12-23. Check whether the latest release declares a `stylelint` peer range that includes 18, and the status of [Gutenberg PR #87149](https://github.com/WordPress/gutenberg/pull/87149). When a release supports 18, verify a clean consumer install under normal peer checks, the same results as Stylelint 17 for the default config, and that the `scss` config loads, since 27.2 extends `'./'`, which Stylelint 18 can't resolve. Then move the `wordpress` CSS standard to Stylelint 18, update the shipped dependency fixtures and the README, and close this item.
  - 2026-11-23: 27.2.0 requires `stylelint ^17.14.1`, and PR #87149 is a draft. npm `overrides` installed it cleanly on Stylelint 18 with identical default-config results, but the `scss`, `stylistic`, and `scss-stylistic` configs failed to load.

## Non-goals

- Changes to the CLI flags, JSON output, saved-config or state schemas, diagnostic codes, exit codes, or generated files. `examples/` must stay byte-identical.
- Next-release features, including shortening the generated Lefthook exclusions.
- New runtime dependencies. The only new development dependency is `@vitest/coverage-v8`.
- Rewriting the `refactor` branch history. The squash merge keeps the images out of `main` instead.
- Reducing the CI matrix.

## Decisions

Recorded on 2026-11-29.

- **Timing.** Restructure before `0.1.0` and rerun the launch gates afterwards, so the first published release has the final internal layout.
- **Image history.** Squash-merge `refactor` into `main` so the stray images never reach `main`'s history.
- **Removed files.** Delete old files instead of archiving them in the tree. Keep them recoverable through the `archive/pre-cleanup` tag and the entries in `removed-files.md`.
- **Logo set.** Keep `electric-iris/` and move the other concepts out of the repository.
- **Smoke matrix.** Keep all 9 OS and Node.js cells.
