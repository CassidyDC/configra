# Restructure and release Configra 0.1.0

Generated on 2026-11-29 and 2026-11-30 from six reviews of the `refactor` branch, from `f52f91e` to `e9d39fc`, that ran the built CLI and checked the code, the CI history, and the Git, GitHub, and release setup. Further reviews through 2026-12-01 extended it. This is the working plan for the first release. It holds the fixes, the restructure, the release work left over from the archived [refactor-plan.md](../archive/refactor-plan.md), its test and release gates, and its recurring checks. The archived plan still describes the first release's product behavior. Milestones A, D, and J change behavior to fix the [defects](#defects) below. No other milestone changes the public CLI, JSON output, saved-config schema, or generated files, except that milestone E removes an unreachable diagnostic code and an unused state field, and milestone K's `exports` map stops imports of internal files by path. [next-release-plan.md](next-release-plan.md) holds the work deferred past the first release.

## Recommendation

Restructure in place. Don't rewrite. The code already follows the planned layers, all 143 offline tests pass in about 9 seconds, and `examples/` pins the generated output of four fresh projects byte for byte. A rewrite would throw away that safety net. The structural problems are concentrated in a few oversized modules, some layering that leaks across `cli/` and `generator/`, scattered constants and diagnostic codes, and repository clutter. Each can be fixed in a small commit that leaves `examples/` unchanged.

The code isn't correct everywhere, though. Running the CLI against scratch projects found 35 defects, mostly in updates, removals, conflicts, and unusual paths, which `examples/` doesn't cover. Fix the ones that lose data, pass without checking, or break a setup before the restructure, each with a regression test, so the tests also protect the moves that follow. The polish items wait until the restructure is done.

Sequence, decided on 2026-11-29 and reordered on 2026-11-30:

1. Complete milestones A–K before publishing `0.1.0`, in order.
2. Rerun every launch gate on the fixed and restructured code (milestone L), because the 2026-11-23 results predate it.
3. Squash-merge `refactor` into `main`, then publish `0.1.0` from `main` (milestone M).
4. Finish the follow-up work (milestone N).

## Current state

Measured on 2026-11-30 at `e9d39fc`, before milestone A.

| Area            | Measure                                                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Source          | 50 files, about 9,400 lines in `src/`                                                                                                           |
| Largest files   | `generator/plan.ts` 1,169, `cli/prompts/wizard.ts` 862, `cli/commands/workflow.ts` 580, `generator/apply.ts` 412, `components/tools/php.ts` 390 |
| Tests           | 18 files, 143 offline tests in 9.3 s, plus consumer and smoke projects                                                                          |
| Tracked files   | 925, of which 727 are the archived previous code and 12 are logo files                                                                          |
| Tracked content | `dev/docs/references/previous-code/` 0.9 MB                                                                                                     |
| Branches        | `refactor` is 98 commits ahead of `main` with draft PR #1 open. `origin/dev` holds the previous implementation at its original paths            |
| CI              | The `CI` workflow passes on PR #1. The `Consumer installs` workflow has never passed, because its Windows jobs fail                             |

## Findings

### Defects

The full entries are in [defects.md](defects.md), each with what was observed and the planned fix. They were found between 2026-11-29 and 2026-12-01 by running the built CLI against scratch projects. The numbers identify the defects and don't give the fix order. Milestone A fixes defect 18, milestone D fixes the severe ones in the order it lists, and milestone J fixes the polish items.

| #   | Defect                                                               | Milestone |
| --- | -------------------------------------------------------------------- | --------- |
| 1   | A retained deletion lasts one run                                    | D         |
| 2   | Saved decisions are never pruned                                     | D         |
| 3   | Unwritable targets pass the preview and fail during apply            | D         |
| 4   | Unexpected errors bypass the JSON contract                           | D         |
| 5   | A module type change breaks the entry files                          | D         |
| 6   | The PHP helper scripts pass silently through a symlinked path        | D         |
| 7   | Exclusions aren't validated                                          | D         |
| 8   | Every Configra release reads as drift                                | D         |
| 9   | A default selection warns about commit messages                      | J         |
| 10  | Line removals have no reason                                         | J         |
| 11  | `phpcbf` exit codes differ between PHP_CodeSniffer 3 and 4           | D         |
| 12  | Custom Composer directories break the PHP setup                      | D         |
| 13  | Apply doesn't refuse undecided conflicts                             | D         |
| 14  | Package paths aren't checked for unsafe characters                   | D         |
| 15  | Staged file names that look like options                             | D         |
| 16  | Selecting Lefthook again raises a conflict on the project's own file | D         |
| 17  | A byte-order mark makes JSON files invalid                           | J         |
| 18  | A Windows checkout fails the generated checks                        | A         |
| 19  | ESLint checks files that Git ignores                                 | D         |
| 20  | Plain commit subjects must start with an uppercase letter            | D         |
| 21  | The `crlf` setting isn't applied to Configra's own files             | D         |
| 22  | The `vendor/` ignore line isn't anchored                             | D         |
| 23  | `engines.node` is written into existing manifests                    | D         |
| 24  | A dry run doesn't report what would stop the run                     | D         |
| 25  | Messages that say the wrong thing                                    | J         |
| 26  | An old PHP requirement breaks PHPStan                                | D         |
| 27  | The PHPStan scan list is a snapshot of one machine's plugins         | D         |
| 28  | The lock is released before install and hook activation              | D         |
| 29  | A symlinked plugin or theme is reported as missing                   | J         |
| 30  | Negated workspace patterns are ignored                               | J         |
| 31  | `--json` doesn't apply to help                                       | J         |
| 32  | A killed run can leave temporary files                               | J         |
| 33  | Generated commands cross Git boundaries                              | D         |
| 34  | Removing the last Composer tool loses the pending install            | D         |
| 35  | A tool with nothing to check breaks the setup                        | J         |

### Repository contents

- **Archived code.** `dev/docs/references/previous-code/` is already scheduled for deletion before release. Its entry in `.configra/config.json` `exclusions.add` flows into `lefthook.yml`, `.prettierignore`, and every check scope, so remove both together.
- **Untracked leftovers.** An empty `test-project/` sits at the root. `.build/` is a Swift Package Manager cache that nothing in this repository creates, so remove it with its `.gitignore` line and its exclusion. The archive's own `.gitignore` hides 84 files under `docs/reference/previous/`, which hold three earlier toolsets, and `docs/TODO.md`. They're in no commit, so deleting the archive would lose them.
- **Recovering removed files.** The archived code exists only in `refactor`'s commits. `main` has never held them, and the squash merge in milestone M won't bring those commits into `main`. Tag `ef6f930`. It holds all 727 archived files, which haven't changed since, and its history includes `origin/dev`, the previous implementation at its original paths. GitHub also keeps the whole branch fetchable at `refs/pull/1/head` after the branch is deleted. Record each removal in `dev/docs/references/removed-files.md`.

### Layering

- **Orchestration lives in the CLI.** [workflow.ts](../../../../src/cli/commands/workflow.ts) runs discovery, normalization, planning, apply, install, and hook activation, and takes the CLI's `ParsedArgs`. The wizard imports it too. The generator can't be called without CLI types, and tests reach it through `cli/`. Move it to `generator/workflow.ts` behind a typed request and keep the mapping from flags to that request in `cli/`. The workflow also builds the `OutputDocument` and reads its `commands` back during apply, so it would still import `cli/` after the move. Have it return a `WorkflowResult` with the plan, commands, phases, and diagnostics, and build the document from that result in `cli/output/document.ts`.
- **The output contract is declared twice and mixes with text rendering.** [output.ts](../../../../src/cli/output.ts) defines the versioned `OutputDocument`, which is a public contract, next to the terminal preview and styles. `generator/state/schemas.ts` declares the same contract again as the TypeBox `outputSchema`, and `contracts.ts` repeats the shapes of its changes, conflicts, commands, and prerequisites. Move the config, state, and output schemas to `src/schemas/`, derive the contract types from them with `Static`, and split the document builder from the text renderer.
- **Path constants live in the planner.** `configPath` and `statePath` are exported from `plan.ts` and imported by `output.ts` and `main.ts`, while help, options, wizard, and workflow messages repeat `.configra/config.json` as literals. Move them to `src/constants.ts` with the shared package names and the minimum versions. The Node.js minimum is written in six places in `src/`, in three forms.
- **No enforced boundaries.** `import-x/no-cycle` is on, but nothing stops `generator/` or `components/` from importing `cli/`. Add `import-x/no-restricted-paths` zones: `components/` imports only the shared modules at the `src/` root and its own modules, `generator/` never imports `cli/`, and `platform/` imports neither.
- **Planning reads outside the snapshot.** `Snapshot` records what the planner reads so that apply can detect later changes. But the project scan and the WordPress candidate list read directories directly, `resolve.ts` and `npm.ts` read manifests above the root, the workflow checks `composer.lock` on disk, and the Git boundary checks use `existsSync`. The workflow, `main.ts`, `install.ts`, and `resolve.ts` also read the project with `node:fs` directly. Put these reads behind one `ProjectReader` interface in `platform/` that reads files, lists directories, and looks up ancestor directories, with a disk source and a memory source.

### Code

- **`plan.ts` does seven jobs.** `createPlan` alone spans about 270 lines covering competing configs, files, lines, manifests, the saved config, the ownership state, and dependency changes. `planManifest` is another 210 lines. Split it into a `generator/plan/` directory with one module per job and a short `createPlan` that sequences them. Have each planner return its changes, writes, conflicts, diagnostics, and owned entries instead of mutating a shared context, so each can be tested alone. Plan owned files and entry files in separate modules, because they follow different rules.
- **Each manifest is planned in pieces.** `settingFields` parses `package.json` separately from `planManifest`. `applyFieldRemovals` parses the planned write again and patches it, and `mergeWrites` keeps the last write for each path so later planners can overwrite earlier ones. The dependency changes are recovered afterwards by matching change-detail pointers with a regular expression. Parse and plan each manifest once, with the competing-field removals as an input, and record each dependency change when its field is set.
- **`wizard.ts` is one large switch.** `askStep` is a 270-line `switch` over step IDs. Replace it with a `Record<StepId, Step>` table where each step owns its question, its answer update, and its dependent steps, and move the error-to-question mapping into its own module. That mapping rewrites diagnostic messages with string replacements and finds hook problems by how their message starts, so a reworded diagnostic silently loses its wizard wording. Have the diagnostic catalog word each message for flags or for the wizard.
- **`install.ts` holds three concerns.** Preflight, dependency installation, and hook activation share one file, though the refactor plan names `activate-hooks.ts`. Split them.
- **`php.ts` holds three tools.** Split `php-lint`, `phpcs`, and `phpstan` into `components/tools/php/` with a shared module, and move their helper scripts into that directory's `assets/`.
- **Duplicated constants.** `dealerdirect/phpcodesniffer-composer-installer` is declared separately in `install.ts` and `php.ts`. The planner and the text preview decode JSON Pointer escapes by hand although `edits.ts` exports `fromPointer`.
- **IDs are declared twice.** `contracts.ts` declares the `PresetId`, `LanguageId`, `ToolId`, and `StandardId` unions, and `registry.ts` declares the matching records and `standardIds` and `commitMessageModes` arrays. Declare each ID list once `as const` in `src/ids.ts`, derive the union from it, and check registries with `satisfies Record<ToolId, ToolDefinition>`. Keep the lists at the `src/` root, not under `components/`, because `contracts.ts` and the schemas need them and `components/` imports both.
- **Diagnostic codes are scattered literals.** 48 codes, most used once, are written inline across 8 files. They're part of the stable JSON contract but can't be listed or checked. Add a `diagnostics.ts` catalog with a `DiagnosticCode` union and small constructors, so a typo fails type checking and the docs can list every code from one place. Keep the published schema's `code` a plain string so the contract doesn't change.
- **Dead scaffolding.** Every tool sets `available: true`, so the `available` field, the wizard's disabled branch, and `SELECTION_TOOL_UNAVAILABLE` no longer do anything. Remove them and reintroduce the flag with the first next-release tool that ships before its renderer, following the rule to add code only when something needs it. Also remove `PlanInput.saveOnly`, which no caller passes, the workflow's `fallback` variable, which is always `node`, and the `mode` field of the state schema's file entry, which is never written.
- **Name collision.** `contracts.ts` `CommandSpec` is an executable with arguments, and `cli/options.ts` `CommandSpec` is a help entry. Rename the second to `CommandDefinition`.
- **Options are special-cased by name.** `parseCliArgs` skips value validation for `languages`, `ui`, and `tools` by comparing option names. Add a `list` flag to the option table and read that.
- **Serialization casts.** Four `as unknown as JsonValue` casts in `plan.ts` convert the TypeBox config and state types. Give the state module typed `serializeConfig` and `serializeState` functions so the planner needs no casts.

### Tests

- **Almost every test goes through the CLI.** Integration tests call `runCli`, and only `edits`, `normalize`, `args`, `help`, and the helper scripts have unit tests. The planner, resolver, discovery, and each renderer are covered only end to end and through the `examples/` snapshots. Add unit tests per planner module, such as compatible-range reuse, line ownership, and owned-field removal. Write each module's tests against the current code before its function moves, so the tests check the move.
- **`examples/` pins only fresh projects.** The four examples are plans for projects that hold nothing but seed files. Updates, removals, conflicts, adoption, and interrupted runs are covered only by assertions on single fields, and every planner defect above was found there. Add scenario snapshots of the JSON plan and the text preview for existing projects: a tool removal, a preset switch, a module type change, each conflict kind with `retain` and with `replace`, a CRLF checkout, a pending run, and the site layout Devella creates. That site has WordPress core installed by Composer in `wordpress/`, `wp-content/` and `wp-config.php` at the root, a theme and a plugin, and the `.gitignore` Devella writes, which ignores everything under `wp-content/plugins` and `wp-content/themes` except the site's own packages. It also has the root files Devella writes, `composer.json`, `devella-config.json`, and `wp-cli.yml`, formatted as the site's Prettier config formats them. `format:check` and the pre-commit hook cover root JSON and YAML files, and Devella formats its own after its first tooling run. Run it as Devella does, with `init --config <file>` and selections that carry `packages`, each package's `prefix` and `textDomain`, and `commitMessages`. Add a second scenario for the same site with no packages, which ends in `SELECTION_PHP_NEEDS_PACKAGE` until the commit that fixes defect 35 updates its snapshot. The scenarios assert that the checks cover only the root files and the selected packages. Assert for every example, and every scenario that ends successfully, that a second run after apply plans no changes. For a scenario that ends in an error, assert the expected diagnostic and that nothing was written. `.gitattributes` normalizes line endings, so the CRLF scenario has to write its input files in the test. Prettier, markdownlint, and ESLint would check the snapshots, so exclude `tests/scenarios/` in `.configra/config.json` as `examples/` is. Regenerate the scenarios with the same command as the examples.
- **The planner needs real directories.** `Snapshot` reads lazily from disk, so planner tests have to create temporary projects. Use the memory source of the `ProjectReader` described under [Layering](#layering) for unit tests, and keep the disk source for integration tests.
- **Fixtures are referenced but missing.** `tsconfig.json` excludes `tests/fixtures` and the refactor plan lists it, but Git holds no such directory, only an empty untracked one in some checkouts. WordPress site skeletons are built inline in 11 places across the integration and consumer tests. Move shared project builders, such as a full site and a `wp-content` project, into `tests/fixtures/`, and drop the `tsconfig.json` exclusion, because the builders are TypeScript.
- **Symbolic links on Windows.** Creating a file symlink needs extra rights on Windows, so the existing tests skip those cases there and use junctions for directories. The tests for defects 3 and 6 need the same split.
- **The smoke test checks only required files.** It asserts that nine paths exist in the installed package, so an extra packed file goes unnoticed. Assert the whole file list, so the `exports` map and the restructure can't change what ships.
- **No test runs a generated project's own checks for each setting.** The consumer tests cover the default formatting of each standard. Defect 21 was found by generating a project for each formatting setting and running its `format:check` and `lint` with the tools installed in this repository. Keep that as an offline test.
- **Only three documents are checked against the output schema.** Every workflow document tried on 2026-11-30 validates against the published schema, including errors, conflicts, and a blocked install, but the tests check three. The `--version --json` document doesn't, as defect 4 describes. Validate every document in the shared `runCli` helper against the schema for its kind, so the output split can't drift from the schemas.
- **No coverage report.** `coverage/` is ignored and excluded, but nothing produces it. Add `@vitest/coverage-v8` and a `test:coverage` script to guide the new unit tests, without a threshold gate.

### Configuration and scripts

- **Add `erasableSyntaxOnly`.** `dev/scripts/` runs through Node's type stripping, so turning on `erasableSyntaxOnly` in `tsconfig.json` keeps source, tests, and scripts runnable the same way.
- **Avoid the shell in the build.** [build.ts](../../../../dev/scripts/build.ts) runs `npx tsc` with `shell: true` on Windows. Run `process.execPath` with `typescript/bin/tsc` resolved from `node_modules` instead. It also runs `chmod 755` on each asset's directory. Nothing needs it: `components/tools/shared.ts` reads the assets as text and writes their contents into the project, so they never run from `dist/`. Remove that line, and keep the `chmod` on `dist/cli/index.js`, the `bin` entry. The consumer and smoke test helpers also pass arguments with `shell: true` on Windows, which the latest Node.js reports as deprecated. Run them through `cross-spawn`, as the source does.
- **Add one pre-commit command.** `AGENTS.md` asks for type checking, linting, formatting, and tests before each commit. Add `npm run check` to run all four, and point `AGENTS.md` at it.
- **Keep the managed files generated.** Change shared settings only through `.configra/config.json` and `node dist/cli/index.js update`, as `AGENTS.md` requires. Lefthook's repeated 12-line `exclude` lists are generated output for every consumer. Treat shortening them, such as with YAML anchors, as a product change for the next release, not part of this restructure.
- **Seal the package internals.** `package.json` has no `exports`, so every file under `dist/` can be imported by path and becomes public by accident. Before the first publish, add an `exports` map that exposes only `./package.json` and the published schemas. Devella resolves the CLI through `./package.json` and its `bin` field, so keep that export, and name each schema path in the map: `./schemas/config.v1.json`, `./schemas/output.v1.json`, and `./schemas/version.v1.json`, each pointing at the file of that name in `dist/schemas/`. The map doesn't affect the `$schema` URL in a saved config, which keeps the file's path on unpkg, `dist/schemas/config.v1.json`.

### Continuous integration

- **Reuse the gates in the release.** `release.yml` repeats every CI step. Turn `ci.yml`'s jobs into a reusable workflow, call it from both, and keep only packing, the tarball smoke test, and publishing in the release workflow.
- **Widen the consumer path filter.** `consumer.yml` runs on `src/components/**` and `src/generator/**` but not `src/platform/package-managers/**`, which builds the npm and Composer commands it tests. Add `src/platform/**` and `package-lock.json`.
- **Keep the full smoke matrix.** All 9 cells of the OS and Node.js matrix build, pack, and install the CLI. Keep them all, so differences between Node.js 24 releases and the latest release surface in the packed CLI too.
- **Publish from a job that only publishes.** `release.yml` installs the development dependencies, builds, and packs in the job that holds `id-token: write`. Build, pack, and test the tarball in a job without the token, upload it as an artifact, and have the publish job download and stage that file.
- **Stage the first publish.** npm's [staged publishing](https://docs.npmjs.com/staged-publishing) can [create a new package](https://github.blog/changelog/2026-10-02-npm-staged-publishing-now-supports-creating-new-packages) from a workflow with a stage-only token, and a maintainer then approves the release with 2FA. That avoids publishing `0.1.0` directly with a token, since trusted publishing can't be configured for a package that doesn't exist. It needs npm 11.15.0 or later.
- **Run the consumer installs before a release.** The gates require them before a public release, but `release.yml` doesn't run them. Call the consumer workflow from the release workflow.
- **Pin actions to commits.** The workflows reference actions by tag, such as `actions/checkout@v7` and `shivammathur/setup-php@v2`. Pin each to a commit SHA and let Dependabot update the pins.
- **Test the latest PHP.** `consumer.yml` pins PHP 8.5 as the latest version, and 8.6 is out. Move the pin to 8.6. The consumer tests passed locally on PHP 8.6.0 on 2026-11-30.
- **Cover the root dependencies with Dependabot.** `dependabot.yml` updates the dependency sets and the actions but not the root `package.json`, though its header says it covers the repository's tooling. Add the root directory. A dependency-set update also fails the tests until `npm run generate:ranges` and `npm run examples:update` run on its branch, so document those two steps in `AGENTS.md`.
- **Check locally first, then let the matrix run.** Run the checks on the development Mac and the install tests in fresh macOS and Ubuntu Tart VMs before every push, so a push rarely fails. The workflows on PR #1 then run as a second check. GitHub doesn't bill for standard runners on a public repository, and the matrix is the only Windows coverage, because Tart runs macOS and Linux guests only.
- **The consumer workflow has never passed.** Its Windows jobs failed in every completed run on PR #1, so the consumer gate has passed only on Linux and locally on macOS. Defect 18 causes the latest failures. Every push to PR #1 runs the workflow, because its path filter looks at the whole pull request, and a new push cancels a run in progress. Don't count the gate as met until all four cells pass.
- **Repository settings.** `main` has no branch protection or rulesets, so nothing requires CI before a merge. The `npm` environment that `release.yml` names doesn't exist yet, and GitHub creates it without protection on first use. The repository description still describes the earlier toolset, and there are no topics or security policy.

### Documentation

- The archived plan's [Filesystem structure](../archive/refactor-plan.md#filesystem-structure) lists `activate-hooks.ts`, `tests/fixtures/`, and `docs/`, none of which exist. The [target structure](#target-structure) below replaces it. Keep this plan's copy current as the work lands.
- The defect list lives in [defects.md](defects.md), which keeps this plan short enough to work from. Check a defect off there in the commit that fixes it.
- The archived plan is 70 KB and is now the only description of the product behavior. After release, move the stable contract (JSON output, diagnostic codes, saved-config fields, and exit codes) into `docs/` as it proposes, so contributors don't need the archive.
- **README.** The logos use GitHub's `#gh-light-mode-only` and `#gh-dark-mode-only` fragments, which npm may not honor, so check the package page and fall back to one logo if both show. The paragraph that links the plans sits inside the installation section and has to go before the launch gates. The Development section lists linting and formatting but not type checking or tests. Nothing describes calling Configra from another tool, as Devella does, so add a short section: resolve the `bin` entry through `@cassidydc/configra/package.json`, run it with `process.execPath`, pass `--json`, read the one JSON document from stdout and progress from stderr, and check the document's `version` and the exit code. List what a caller may rely on: `status`, `conflicts`, `phases`, and each `commands` entry's `approved` value, diagnostics that arrive only inside the document, `.configra/config.json` as a file a caller may read and rewrite under the published config schema, `update --config` replacing the saved selections, the three schema subpaths, and `.configra/state.json` as private. Describe the terminal flow a caller can hand over to as well. A flag run in a terminal without `--json` prints the preview, prompts for each conflict, and asks for approval. Declining exits with code 130, and `--yes` skips the prompts and exits with code 2 while conflicts are undecided. The run saves each retained decision and writes the replaced content, so a following `update --json` has no undecided conflicts, and after such an `init` the saved config exists, so the follow-up command is `update`. The prompts' wording isn't part of the contract. The file-naming sentence and the helper script names change with defect 5, and the CI example needs a pinned version.
- **Changelog.** `CHANGELOG.md` ships in the package, and its `0.1.0` section reads as a build log. It lists plan and spike entries, repository tooling, a Fixed section for code that was never released, and the naming rule that defect 5 reverses. Rewrite it as release notes that say what `0.1.0` does.

## Target structure

Only changed or new paths are annotated.

```text
src/
  cli/
    index.ts
    main.ts                    # Adds a top-level catch that reports INTERNAL_ERROR
    args.ts
    options.ts                 # CommandSpec renamed to CommandDefinition; list options flagged in the table
    help.ts
    request.ts                 # New: ParsedArgs and wizard answers to a WorkflowRequest
    output/
      document.ts              # New: builds the OutputDocument from a WorkflowResult
      text.ts                  # Moved: text preview, outcome, and styles
    prompts/
      prompter.ts
      approval.ts
      wizard.ts                # Step loop only
      steps.ts                 # New: Record<StepId, Step> table
      plan-errors.ts           # New: diagnostics mapped to the answer that fixes them
    version.ts
  generator/
    workflow.ts                # Moved from cli/commands/workflow.ts; takes a WorkflowRequest, returns a WorkflowResult
    normalize.ts
    discover.ts
    resolve.ts
    wordpress.ts
    edits.ts
    plan/
      index.ts                 # createPlan sequencing and result merging only
      context.ts               # Planner inputs, the result each planner returns, and conflict decisions
      competing.ts
      files.ts                 # Configra-owned files
      entries.ts               # Project-owned entry files
      lines.ts
      manifest.ts              # One pass per manifest, including competing-field removals
      removals.ts
      scripts.ts
      selections.ts            # Saved config and ownership state changes
      dependencies.ts          # Range compatibility and the dependency changes each manifest pass records
    apply.ts
    preflight.ts               # Split from install.ts
    install.ts
    activate-hooks.ts          # Split from install.ts
  components/
    registry.ts
    dependency-ranges.ts
    exclusions.ts              # New: validates exclusions and translates them for each tool
    projects/
    languages/
    ui/
    tools/
      gitattributes.ts         # New: owns the line-ending rule in .gitattributes
      php/                     # Split from php.ts
        shared.ts
        lint.ts
        phpcs.ts
        phpstan.ts
        assets/                # php-lint and php-tool helper scripts
      assets/                  # commit-msg helper script
      ...
  platform/
    project.ts                 # New: ProjectReader interface with disk and memory sources
    filesystem.ts
    ...
  schemas/                     # Moved from generator/state/: config, state, output, and version schemas, and the emitter
  contracts.ts                 # Types only; output contract types derived from the schemas
  ids.ts                       # New: ID lists as const, with the unions derived from them
  diagnostics.ts               # New: DiagnosticCode catalog, constructors, and wizard wording
  constants.ts                 # New: .configra/ paths, shared package names, and minimum versions
tests/
  fixtures/                    # New: shared project builders
  scenarios/                   # New: plan and preview snapshots for existing projects
  unit/                        # Adds planner, resolver, discovery, and renderer tests
  integration/
  consumer/
  smoke/
```

## Milestones

Each milestone is one or more commits. Every commit must pass `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`, and leave `git diff --exit-code examples/` clean without running `npm run examples:update`. The exceptions are the fix commits in milestones A, D, and J that change a generated file. Run `npm run test:vm` when a milestone moves files that the build copies or the CLI entry point loads, or touches renderers, install commands, or dependency sets.

Work through milestones A to L continuously, without stopping for review. Stop only for a blocker that needs the owner's decision and would take a lot of work to undo if the guess were wrong. Otherwise decide, record the decision in this plan in the same commit, and continue. Milestone M's steps are the owner's.

Run the checks locally before every push:

- Run `npm run check` on the development Mac. Until milestone C adds it, run `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`.
- Run `npm run test:smoke` and `npm run test:consumer` only through `npm run test:vm`, which milestone A adds. It runs them in a fresh macOS Tart VM and a fresh Ubuntu Tart VM and deletes both afterwards, because these tests install npm and Composer packages and run their code. Never run them on the Mac itself.
- Run anything that controls a desktop or needs a real interactive terminal in a Tart VM too, such as the launch gates' quickstart.

Push after each milestone once those checks pass. The workflows on PR #1 then run as a second check and give the only Windows coverage. Work on the next milestone can start while they run, but fix a failed workflow before pushing again. Don't push while the consumer workflow runs, because a new push cancels it, and its Windows jobs take about 30 minutes.

1. [x] **A. Line endings.** First add `npm run test:vm`, a script in `dev/scripts/` that clones a macOS and an Ubuntu Tart base image, `ghcr.io/cirruslabs/macos-tahoe-base` and `ghcr.io/cirruslabs/ubuntu:24.04`, the same ones Devella's VM script uses, copies the working tree into each clone, installs Node.js 24.15, PHP, Composer, and Git, runs `npm run test:smoke` and `npm run test:consumer`, and deletes the clones. Install the latest PHP and Composer, and set an environment variable that makes the consumer tests fail, not skip, when `php` or `composer` is missing, so a failed install can't pass as a green run. The consumer workflow on GitHub keeps covering the minimum versions. The Mac holds other projects' VMs, so the script never starts, changes, or deletes a VM it didn't create. Name each clone `configra-test-` followed by a random suffix, which keeps it apart from Devella's `devella-test-` clones, and delete clones only by their exact names. Apple's virtualization framework runs at most two macOS guests at once, so check that limit before cloning and stop with a message when it's reached. List it with the commands in `AGENTS.md`, and say there that those two tests never run on the development Mac. Then fix [defect 18](#defects) before anything else, so every later milestone can get a passing run of the consumer workflow. Write the regression test first: have the fresh clone in the WordPress consumer test convert line endings with `-c core.autocrlf=true`, so the failure reproduces on every platform, and print the tool output in its assertions. Add the `gitattributes` tool to the default tools, and select it in this repository's own config, where the existing line stays the project's. Regenerate `examples/` and this repository's own Configra files, and update the help text, the config schema, the README, and `CHANGELOG.md`. Push, and wait for the first run of the consumer workflow with all four cells passing.
2. [x] **B. Repository cleanup.** The archive's `docs/issues.md` is already ported: of its 23 findings, only ISS-013 and ISS-017 still apply, as defects 14 and 15. First move the untracked `docs/reference/previous/` and `docs/TODO.md` out of the archive to `Assets/previous-toolsets/`. `Assets/` is the folder beside `Repos/`, outside the repository. Tag `ef6f930` as `archive/previous-code` and push the tag. Delete `dev/docs/references/previous-code/`, remove its exclusion from `.configra/config.json`, rebuild, and run `node dist/cli/index.js update`. Remove `test-project/`, and remove `.build/` with its `.gitignore` line and its exclusion. Add `dev/docs/references/removed-files.md` with one entry per removed path: what it held, the tag or commit that last contains it, the commit that removed it, the parts that might be worth recovering, and the command that brings it back. Use `git restore --source=archive/previous-code -- <path>` for the archived code. For files moved out of the repository, give the folder that holds them. Update `AGENTS.md` to point at the record instead of the archive.
3. [x] **C. Guardrails.** Add the `import-x/no-restricted-paths` zones. The current imports already satisfy them, so they need no exceptions. Add text-preview snapshots beside each example's `plan.json`, and the existing-project scenario snapshots under `tests/scenarios/`, so later moves can't change either. Assert that a second run after apply plans no changes for every example and every scenario that ends successfully. For a scenario that ends in an error, assert the expected diagnostic and that nothing was written. The scenarios that retain a deleted file, line, or field fail that assertion until defect 1 is fixed, so mark them as expected failures that name the defect, and remove each mark in the fix commit. Have `npm run examples:update` regenerate the scenarios too, exclude `tests/scenarios/` in `.configra/config.json`, and write the CRLF scenario's input files in the test. Assert the whole packed file list in the smoke test. Add a test that a freshly generated project passes its own `format:check` and `lint` under each formatting setting, with the tools installed in this repository, and mark the `crlf` case as an expected failure until defect 21 is fixed. Run the same test on Devella's site layout, whose root files are already formatted. Assert that `format:check` and `lint` pass, then add a lint error to a selected package and assert that `lint` fails, so the negated `.gitignore` rules that ESLint reads after defect 19 can't hide a package. Add a test of the conflict replay Devella uses: a flag run in a terminal with `--config` and without `--json` that keeps one conflict and replaces another, followed by an `update --json` that reports no undecided conflicts. The existing prompt tests already cover the approval prompt, exit code 130 when it's declined, and exit code 2 with `--yes`. Keep all of them passing through milestones F and H, which move that code. Validate every JSON document against the schema for its kind in the shared test helper, and mark the `--version --json` case as an expected failure until defect 4 is fixed. Add `npm run check`, add it to the command list in `AGENTS.md`, and point the pre-commit instruction at it.
4. [ ] **D. Fixes.** Fix the [defects](#defects) that lose data, pass without checking, or break a setup, most severe first, one commit each, with the regression test written first. Start with unsafe writes and lost content: 16, 3, 13, 14, 33, 22, 34, 23, 1, and 2. Defect 14 comes before 33, which reuses its character rule. Then fix the checks that pass without checking: 6, 15, 7, and 11. Then fix the broken setups and contracts: 5, 12, 21, 26, 27, 19, 20, 4, 8, 24, and 28. Update a scenario snapshot only in the commit that fixes its defect. When a fix changes a generated file, as defects 5, 6, 7, 11, 15, 19, 20, 21, 22, 27, and 33 are expected to, regenerate `examples/` and this repository's own Configra files in the same commit, and check that the diff shows only that change. The commit for defect 5 also updates this repository's entry files to import the new names. Skip the file-symlink tests on Windows and use junctions for directories. Update the config schema description, the README, and the `0.1.0` section of `CHANGELOG.md` where behavior changes. Unlike the other milestones, push after each of the three groups above, so a Windows failure surfaces before the next group is pushed. Finish with `npm run test:vm`.
5. [ ] **E. Shared definitions.** Add `ids.ts`, `constants.ts`, and `diagnostics.ts` at the `src/` root, and move every literal to them. Move the schemas to `src/schemas/` and derive the contract types from them. Remove the `available` flag and its diagnostic, and the other dead scaffolding. Rename the help `CommandSpec`, and add the `list` flag to the option table. Add typed config and state serializers. Add a diagnostic code reference to the README, and a unit test that it lists every catalog code.
6. [ ] **F. Workflow extraction.** Add the `ProjectReader` interface with its disk and memory sources, and move every project read outside `platform/` behind it. Move `workflow.ts` to `generator/` behind a `WorkflowRequest`, returning a `WorkflowResult`, and in the same commit split `output.ts` and build the document from the result in `cli/output/document.ts`, so `generator/` never imports `cli/`, even briefly. Add `cli/request.ts`.
7. [ ] **G. Planner split.** Move `plan.ts` into `generator/plan/` one function at a time, starting with selections and removals, which have the fewest shared dependencies. Before each move, add that function's unit tests on the memory source. Have each planner return its results, plan each manifest in one pass, and record dependency changes as their fields are set. Replace the hand-written pointer decoding in the planner and the text preview with `fromPointer`.
8. [ ] **H. Remaining splits.** Split the wizard into its loop, step table, and error mapping, and replace the message rewriting with the catalog's wizard wording. Split `install.ts` into preflight, install, and hook activation. Split the PHP tools and move their assets, then run `npm run test:vm`.
9. [ ] **I. Tests.** Add unit tests for the resolver, discovery, and each renderer on the memory source. Move shared project builders into `tests/fixtures/` and drop that directory's exclusion from `tsconfig.json`. Add the coverage script, list it with the commands in `AGENTS.md`, and use one report to find untested branches.
10. [ ] **J. Polish.** Fix defects 9, 10, 17, 25, 29, 30, 31, 32, and 35, and reword the messages that defects 4 and 16 name, one commit each with its test. Run the TypeScript 7 check from [Recurring checks](#recurring-checks) in a project that declares 7, and fix what Configra reports in its own commit. These land after the restructure, in the modules it created, and before the launch gates.
11. [ ] **K. Tooling, CI, and docs.** Add `erasableSyntaxOnly`, remove the shell and the asset directory `chmod` from the build, and add the `exports` map, then run `npm run test:vm`. Extend the smoke test with a separate consumer package that resolves the CLI through `@cassidydc/configra/package.json`, runs it with `process.execPath` and `--json`, and parses stdout as one document. Have it make the calls Devella makes: `init --cwd <target> --config <file>`, a plain `update`, and an `update --config <file>` with the saved config edited. Assert the `phases` and each `commands` entry's `approved` value in every document. Have it also resolve the three schema subpaths that the `exports` map names, and validate the documents against them. Reuse the CI gates in the release workflow. Publish from a job that only publishes. Have that job install npm 11.15.0 or later and run `npm stage publish --provenance` on the tarball. It publishes through trusted publishing, or with a stage-only token in `NODE_AUTH_TOKEN` from the `npm` environment when that secret exists, so the first release needs no workflow change. Call the consumer workflow before publishing, through a `workflow_call` trigger added to `consumer.yml`. Pin the actions to commits. Widen the consumer path filter, and update its description under [Test and release gates](#test-and-release-gates). Move the consumer matrix to PHP 8.6, add the root `package.json` to Dependabot, and document the regeneration steps for a dependency-set update in `AGENTS.md`. Add type checking and tests to the README's Development section. Run the test helpers without a shell. Rewrite the `0.1.0` section of `CHANGELOG.md` as release notes without internal changes, because the file ships in the package, and remove the paragraph that links the plans from `README.md`. Both land here so the launch gates run on the files that ship.
12. [ ] **L. Launch gates.** Rerun the [test and release gates](#test-and-release-gates) on the fixed and restructured code: the CI matrix, `npm run test:vm`, the packed tarball's file list, and the documented quickstart from the tarball in a real terminal with real commits, run in a fresh macOS Tart VM. The launch gates last ran in full on 2026-11-23, before the fixes and the restructure. Milestone A produces the first run of the consumer workflow with all four cells passing, and this milestone needs another on the final code. If Devella's tests against packed tarballs exist by then, run `npm run test:vm` in Devella's repository with this tarball's path as its input, after Configra's own `npm run test:vm` has finished, not at the same time. Devella's script runs Devella's own tests in its own VMs, so this plan doesn't describe them. A contract problem found after publishing would need another release.
13. [ ] **M. First release.** The merge, the steps on npmjs.com, and the GitHub release are the owner's. Set the release date in the `0.1.0` section of `CHANGELOG.md`, the only change to a shipped file after the launch gates. Protect `main` so that the `CI` workflow's jobs are required. Don't require the `Consumer installs` jobs, because their path filter skips most pull requests, which would then wait forever. The release workflow runs them instead. Create the `npm` environment with a required reviewer, so the publish job waits for approval. Mark PR #1 ready for review, then squash-merge it into `main` and wait for CI to pass there. Confirm `@cassidydc/configra` is still available on npm. Create a short-lived stage-only granular token on npmjs.com and store it as a secret in the `npm` environment. The package can't be selected before it exists, so grant the token access to the `@cassidydc` organization's scope, and check how the token form offers that when creating it. Create a GitHub release tagged `v0.1.0` on `main`, which runs `.github/workflows/release.yml` to test the tarball and stage it with provenance. Check the staged package on npmjs.com, including that it shows provenance, because no first-party source confirms that `npm stage publish --provenance` attaches it with a token. If it doesn't, approve `0.1.0` anyway and say so in the GitHub release's notes, since `CHANGELOG.md` is already in the staged tarball, because trusted publishing, which adds provenance, can only be configured once the package exists. Provenance then starts with the next release. If the staged package is wrong in any other way, run `npm stage reject <stage-id>`, delete the GitHub release and its `v0.1.0` tag, fix the problem through a pull request to `main`, and release again. Otherwise approve `0.1.0` with 2FA, and run `npm view @cassidydc/configra@0.1.0`. Then revoke the token on npmjs.com and remove its secret from the `npm` environment. Add a trusted publisher limited to staged publishing, for this repository with the workflow file `release.yml` and the environment `npm`, no more than 2 days before the next release, because a configuration that hasn't published within 2 days [expires](https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire).
14. [ ] **N. After the release.** Check the package page on npmjs.com, including how the README's logos render, and run `npx @cassidydc/configra@0.1.0 --version` from the registry. With the owner's confirmation, delete the `refactor` and `dev` branches on GitHub, because this repository doesn't delete merged branches automatically. Move the open [recurring checks](#recurring-checks) into [next-release-plan.md](next-release-plan.md), then move this plan and [defects.md](defects.md) to `dev/docs/plans/archive/` together. Fix the relative links between the plans in both files and in [next-release-plan.md](next-release-plan.md), because nothing checks links between files. Point `AGENTS.md` at [next-release-plan.md](next-release-plan.md), and add an Unreleased section to `CHANGELOG.md`. Update the repository's description and topics on GitHub, and add a security policy. Move the stable contract into `docs/`, as [Documentation](#documentation) describes.

## Test and release gates

Carried over from the archived plan. Milestone L runs all of them before the first release.

| When                                    | Required checks                                                                                                                                                                                                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every PR                                | Type checking, linting, formatting, offline planner and CLI tests, and packed smoke tests on Linux, macOS, and Windows. Exercise the real installed `configra` executable or Windows shim from a clean consumer. Cover the minimum supported Node.js version.                    |
| When a preset or dependency set changes | Clean consumer installs using the generated manifests with the minimum and latest supported npm, Composer, and PHP versions. Run each affected check with passing and failing inputs. Verify the actual config the tool loads and exercise hook or build outputs where relevant. |
| Scheduled and before public releases    | Verify supported dependency ranges in a fresh consumer and repeat the documented quickstart. Use a real terminal for the wizard and real commits for hook activation, staged checks, and commit-message rules.                                                                   |

- Run the preset gate with `npm run test:consumer`, locally only through `npm run test:vm`. The `Consumer installs` workflow runs it on Linux and Windows with Node.js 24.15 and the latest release when a preset, the generator, or a dependency set changes, and weekly. It covers each JavaScript, TypeScript, and React combination, and the Composer and PHP cases.
- Keep representative generated examples and compare normalized plans across equivalent projects in differently named checkout directories. Verify that adding a tooling manifest to an existing project preserves how its JavaScript files run.
- Inject failures at each write boundary, including the final state write. Test concurrent runs, canceled previews, and reruns after an interrupted write when affected files have since been edited. Include first generation, updates and removals, symlink and Git-boundary changes after planning, CRLF checkouts, permission preservation, matching user-owned content, conflict decisions on repeat runs, and invalid or unsupported schemas.
- Cover prompt, flag, and JSON equivalence, partial overrides, omitted and empty settings, `--cwd` with an alternate config, missing configs, and stdout isolation when validation or subprocess execution fails. Cover `--config` paths relative to the caller, `--on-conflict` with both actions, `--exit-code` with and without pending changes, and `init` against a target that already has a saved config. Verify that save-only writes just `.configra/config.json` and dry runs and canceled previews leave the project untouched.
- Test bare `configra`, both help aliases, and each command's help through the packed CLI. Verify that each accepted flag appears with its purpose and supported values, that command help matches parser availability, and that help works outside a project.
- Test switching presets with `update`, such as `node` to `wordpress-site`, including removal of unchanged owned files the new preset no longer needs.
- Test preview parity, collisions with existing script names, reuse of compatible dependencies, and conflicts when an existing dependency cannot meet the selected tool's needs. Verify generation-only and requested-install behavior with missing target executables.
- Verify installation independently of generation and activation. Remove the last managed dependency, save the generated files, then reconcile on a separate run with no file changes. Repeat after a simulated install failure. Include a locked Composer app with an unrelated dependency that could be upgraded, a lifecycle script, and explicit plugin allow and deny settings. Use a fresh checkout with no Configra installed to run the generated checks after installing their dependencies.
- Confirm that `@cassidydc/configra` is available and release the first version as `0.1.0`. The CLI and JSON contract may change during `0.x`, but only in a minor release. A patch release keeps the flags, the JSON output, the config schema, the diagnostic codes, and the exit codes, so a caller can pin a tilde range such as `~0.1.0`. Record each breaking change in the changelog, and bump the output document's `version` and the config schema version with any breaking change to them, so a tool that calls Configra can detect it. When the config schema version changes, read the previous version, or reject it with a message that says how to migrate. Build the release tarball with `npm pack` and check its file list, public CLI entry point, schemas, and runtime templates. Test the quickstart from that artifact. Update `README.md` and `CHANGELOG.md`. Stage the same verified tarball as `@cassidydc/configra` and approve it, as milestone M describes. [Staged publishing](https://docs.npmjs.com/staged-publishing)

### Recurring checks

Repeat these checks on the given schedule and record each result here until the item is resolved. Before `0.1.0`, land a range change that a check calls for as a milestone J fix commit, which runs `npm run generate:ranges`, `npm run examples:update`, and `npm run test:vm`, because no other milestone may change generated files. If milestone J is already done, land it the same way before milestone M, and rerun any milestone L gate that already passed.

- [ ] **Monthly: Stylelint 18 support in `@wordpress/stylelint-config`.** Next check on 2026-12-23. Check whether the latest release declares a `stylelint` peer range that includes 18, and the status of [Gutenberg PR #87149](https://github.com/WordPress/gutenberg/pull/87149). When a release supports 18, verify a clean consumer install under normal peer checks, the same results as Stylelint 17 for the default config, and that the `scss` config loads, since 27.2 extends `'./'`, which Stylelint 18 can't resolve. Then move the `wordpress` CSS standard to Stylelint 18, update the shipped dependency fixtures and the README, and close this item.
  - 2026-11-23: 27.2.0 requires `stylelint ^17.14.1`, and PR #87149 is a draft. npm `overrides` installed it cleanly on Stylelint 18 with identical default-config results, but the `scss`, `stylistic`, and `scss-stylistic` configs failed to load.
- [ ] **Monthly: TypeScript 7 in the shipped ranges.** Milestone J runs the first check, and the next one is due a month later. Both dependency sets ship `typescript` `~6.0.3`, and 7.0.2 is the latest release. Check whether `typescript-eslint` supports 7, and what Configra reports in a project that already declares 7. When the tools support it, move the shipped range, regenerate the ranges and the examples, update the README, and close this item.
  - 2026-11-29: `npm outdated` reports 7.0.2 as the latest release. Not tested yet.

## Non-goals

- Outside milestones A, D, and J, changes to the CLI flags, JSON output, saved-config or state schemas, diagnostic codes, exit codes, or generated files. `examples/` must stay byte-identical except in the fix commits that change a generated file. Milestone E makes two exceptions: it removes the unreachable `SELECTION_TOOL_UNAVAILABLE` code and the state schema's `mode` field, which is never written.
- Full `.gitignore` syntax for exclusions. The first release accepts three forms and rejects the rest.
- Escaping glob and shell characters in package paths. The first release rejects those paths.
- Selecting a plugin or theme directory that is a symbolic link. The first release reports it and leaves it out.
- Next-release features, including shortening the generated Lefthook exclusions.
- New runtime dependencies. The only new development dependency is `@vitest/coverage-v8`. Defect 19 uses ESLint's own `includeIgnoreFile`, so the dependency sets don't change either.
- Reducing the CI matrix.

## Decisions

Recorded on 2026-11-29, unless an entry gives a later date.

- **Timing.** Restructure before `0.1.0` and rerun the launch gates afterwards, so the first published release has the final internal layout.
- **Pacing.** Decided on 2026-12-01. Work through milestones A to L continuously. Stop only for a blocker that needs the owner's decision and would take a lot of work to undo.
- **Local checks.** Decided on 2026-12-01. Run the checks locally before every push. The tests that install packages, and anything that controls a desktop or needs a real terminal, run in fresh macOS and Ubuntu Tart VMs, never on the development Mac.
- **GitHub Actions.** Decided on 2026-12-01. Keep the workflows as a second check after the local one. They cost nothing on a public repository with standard runners, they are the only Windows coverage, and the release workflow gives the package its provenance.
- **Branch history.** Squash-merge `refactor` into `main`.
- **Removed files.** Delete old files instead of archiving them in the tree, and record every removal in `removed-files.md`. Keep the previous code recoverable through the `archive/previous-code` tag on `ef6f930`. Changed on 2026-11-30 from a tag on the last commit before the cleanup.
- **Untracked files.** Decided on 2026-11-30. Move the earlier toolsets under the archive's `docs/reference/previous/` and its `docs/TODO.md` to `Assets/previous-toolsets/`, beside `Repos/`, before deleting the archive.
- **Smoke matrix.** Keep all 9 OS and Node.js cells.
- **Fix scope.** Fix every listed defect before `0.1.0`. Changed on 2026-11-30: milestone A fixes defect 18 first, so every milestone gets a passing consumer run. Milestone D fixes the severe defects before the restructure, most severe first, and milestone J fixes the polish items after it.
- **Release order.** Decided on 2026-11-30. Squash-merge into `main` first and release from `main`, so the `v0.1.0` tag and npm's provenance point at a commit on `main`, and the tag doesn't keep the branch history in every clone.
- **PHP fixes.** Decided on 2026-11-30. `lint:fix` follows each PHP_CodeSniffer version's exit codes. It fails on version 4 while unfixable problems remain, and passes on version 3, which doesn't report them.
- **Package paths.** Accept letters, digits, `.`, `_`, and `-` in each segment, and reject every other character with an error. Accept spaces only if a path with a space passes every generated check, as defect 14 describes.
- **First publish.** Changed on 2026-12-01. Stage `0.1.0` from the release workflow with a stage-only token, and approve it on npmjs.com with 2FA. If the staged version lacks provenance, approve it anyway and note it in the GitHub release's notes. Add a trusted publisher limited to staged publishing just before the next release, because an unused configuration expires after 2 days. This replaces trying trusted publishing first and falling back to publishing directly with a token.
- **Git boundaries.** Decided on 2026-12-01. Save each nested repository that discovery finds in `.configra/config.json`, and generate an ignore entry from that saved list for every tool that checks the whole project, so the generated checks and fix commands stop at it. Never drop an entry because its directory is missing, so a checkout without the repository, such as CI with an uninitialized submodule, generates the same files. The saved paths follow the package-path character rule, and a discovered repository whose path breaks it gets a warning and no entry. Record nothing in a `wordpress-site` project, where no tool checks the whole project. This replaces entries taken from each run's discovery, which would differ between machines.
- **CRLF in PHP.** Decided on 2026-12-01. With `crlf`, the generated PHP_CodeSniffer ruleset sets the line-ending sniff to CRLF, so the setting applies to PHP files too.
- **Tools with nothing to check.** Decided on 2026-12-01. Keep a tool that has nothing to check in the saved selections, leave it out of the generated setup, and warn with `SELECTION_TOOL_NOTHING_TO_CHECK`. Only a tool passed with `--tools` in the same run raises the error. Configra saves every list in full, so the saved list can't show which tools the user asked for.
- **Repeatable installs.** Decided on 2026-12-01. `--install` runs the scoped Composer update only when `composer.json` changed in the run or an install is pending. Otherwise it installs from the lock or skips Composer, so a caller can pass the flag on every run without moving `composer.lock`.
- **Line endings.** Decided on 2026-11-30. Generate an owned `.gitattributes` line by default in `0.1.0`, moved up from the next release, so a Windows checkout passes the generated checks.
- **Ignored files.** Decided on 2026-11-30. The generated ESLint config honors the project's `.gitignore`, and Stylelint and the PHP tools follow where they support it.
- **`engines.node`.** Decided on 2026-11-30. Write it only into a manifest that Configra creates. This replaces the archived plan's rule for existing private manifests.
- **Dry-run blockers.** Decided on 2026-11-30. With `--install` or `--install-hooks`, a dry run reports what would stop the run as an error and exits with code 1.
- **PHPStan scan directories.** Decided on 2026-11-30 and changed on 2026-12-01. Scan the parent plugin and theme directories instead of naming each unselected one. The committed files include a generated PHP config that lists, when PHPStan runs, whichever of them exist, so the files are the same on every machine and a checkout without one of them still passes.
- **Symlinked packages.** Decided on 2026-11-30. Keep them out of scope in `0.1.0` and report them with a message that says why.
- **Defect list.** Decided on 2026-11-30. Keep the entries in [defects.md](defects.md) and a one-line table in this plan.
- **PHP target below PHPStan's range.** Use the lowest version PHPStan accepts and warn, so a plugin that declares an older PHP still gets analysed.
- **Lock scope.** Hold the lock through install and hook activation, as the archived plan specifies.
- **Version stamps.** Keep the versioned `$schema` URL and `configraVersion`. A plan whose only differences are those stamps reports no changes. A state written by a newer release stops the run with the error `STATE_VERSION_NEWER`, changed on 2026-12-01 from a warning, so an older release never writes its files back.
- **Exclusions.** Accept a directory name, a directory path, and a file-name glob. Reject every other form with an error.
- **Configra's JavaScript files.** Name them `.mjs` in every project. Entry file names still follow the module type.
- **Commit-message default.** Default the mode to `off` when Lefthook isn't selected and nothing sets it.
- **Test order.** Write each planner module's unit tests before its function moves, not after the splits.
- **Devella integration.** Decided on 2026-11-30. Devella calls the packed CLI with `--json` as a supported use. Keep `./package.json` in the `exports` map, bump the output and config schema versions with any breaking change during `0.x`, and ship breaking changes only in minor releases, so Devella's `~0.1.0` range is safe. The scenarios, the caller smoke test, and the launch gates run the calls Devella makes. The conflict prompts of a flag run in a terminal are part of the contract too, because Devella hands the terminal to Configra to settle conflicts. The plugin and theme presets, the nested layout, and the minimum versions in `configra --version --json` stay in [next-release-plan.md](next-release-plan.md), in its first two steps, because they add features after the first release's scope. Devella's site layout already works with `0.1.0`: a root `wp-config.php` makes it a site, and the checks cover only root files and the selected packages, so it needs no exclusions.
- **Test VMs.** Decided on 2026-12-07. `npm run test:vm` runs the macOS and Ubuntu clones in parallel, with 6 GB of memory for macOS and 4 GB for Ubuntu, and takes `macos` or `ubuntu` to run one. The `ghcr.io/cirruslabs/ubuntu:24.04` tag was confirmed by pulling it on 2026-12-07.
- **Line-ending rule.** Decided on 2026-12-07. Adding the rule reports the info diagnostic `PLAN_LINE_ENDINGS_RENORMALIZE`. Retaining a contradicting project rule keeps Configra's line out, because two rules for every file would leave Git's choice to their order.
- **Guardrail tests.** Decided on 2026-12-07. The smoke test derives the expected packed files from `src/`, so a new source file needs no list update. The Devella-layout check uses community JavaScript in the site's tab style, because this repository doesn't install the WordPress ESLint config. The planning snapshot records each parent path it checks, so a parent swapped for a symlink after planning stops the run with `APPLY_PROJECT_CHANGED`.
- **Saved repositories.** Decided on 2026-12-07. The config field is `repositories`. Each entry is excluded anchored to the root. A hand-edited entry that breaks the character rule stops the run with `SELECTION_INVALID_REPOSITORY`, and a discovered one gets the warning `DISCOVERY_REPOSITORY_UNSUPPORTED`.
- **Pending Composer packages.** Decided on 2026-12-07. `.configra/state.json` keeps them in `pendingComposer`, and a successful Composer install rewrites the state without it under the lock. The installed tools are read from Composer's `installed.json`.
- **Settled conflicts.** Decided on 2026-12-07. `update --dry-run --exit-code` exits with code 3 only for changes or undecided conflicts. A decided conflict stays in the document with its decision.
- **Exclusion forms.** Decided on 2026-12-07. Configra stores a directory path with a leading `/`, which anchors it in every tool that can anchor, and accepts a directory name, a directory path, or a file-name glob of letters, digits, spaces, `.`, `_`, `-`, and `*`. PHP_CodeSniffer and PHPStan match a directory path at any depth, because they can't anchor a pattern to the root. An invalid entry raises `SELECTION_INVALID_EXCLUSION`, and a removal that isn't a default raises the warning `SELECTION_UNKNOWN_EXCLUSION`.
- **Helper entry checks.** Decided on 2026-12-07. Each helper script exits with an error on Node.js below 24.15 before it checks `import.meta.main`.
- **Option-shaped staged files.** Decided on 2026-12-07. Every pre-commit command ends its options with `--` before `{staged_files}`. The PHP helpers prefix a name that starts with `-` with `./`.
- **PHP_CodeSniffer version.** Decided on 2026-12-07. The PHP tool helper reads the installed major version from Composer's `installed.json`, and treats an unknown version as 3.
- **Composer directories.** Decided on 2026-12-07. A `vendor-dir` or `bin-dir` outside the project stops the run with `PLAN_COMPOSER_DIRECTORY_UNSUPPORTED`. A custom vendor directory is added to the exclusions, anchored to the root.
- **Entry rename notice.** Decided on 2026-12-07. `ENTRY_RENAME_SUGGESTED` says a `.js` entry file no longer loads only when `package.json` declares `"type": "commonjs"`. Without a declared type, Node.js detects the ESM syntax and still loads it, so the notice only suggests the new name.
- **PHPStan's lowest version.** Decided on 2026-12-07. PHPStan targets PHP 7.1 at least, and a lower target raises the warning `PLAN_PHPSTAN_VERSION_RAISED`.
- **Scan config.** Decided on 2026-12-07. The generated file is `.configra/phpstan-scan.php`. A `php.scanDirectories.remove` entry goes under `excludePaths.analyseAndScan` with PHPStan's `(?)` suffix, so a checkout without it still runs.
- **Shared modules.** Keep `ids.ts`, `constants.ts`, `diagnostics.ts`, and `schemas/` at the `src/` root, so `components/` never has to be imported by the modules it depends on.
