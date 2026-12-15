# Release Configra 0.1.0

This is the working plan for publishing the first release. It holds the features added to `0.1.0` before it ships, the release steps and the follow-up work that the archived [rebuild-plan.md](../archive/rebuild-plan.md) left open, and the recurring checks that can still change what `0.1.0` ships. The milestones keep their letters, M and N, so the rebuild plan's decisions still name them. [next-release-plan.md](next-release-plan.md) holds the work that has to wait until `0.1.0` is published.

## Current state

Recorded on 2026-12-15.

- Milestones A to L of the rebuild plan are complete, and every defect in the archived [defects.md](../archive/defects.md) is fixed.
- `refactor` has draft PR #1 into `main` open. Nothing is merged, staged, or published.
- The [test and release gates](../archive/rebuild-plan.md#test-and-release-gates) passed on `b6dc1d3`, as the rebuild plan's "Launch gates passed" decision records. CI and the consumer workflow passed on `813994e` too, which changed only the rebuild plan.
- The [features before the release](#features-before-the-release) are in progress, and their [Progress](#progress) list shows which have landed. Steps 1 to 2c have passed. Step 3 is committed on `refactor`, and its box waits for `npm run test:vm`, the `ubuntu-minimum` target, and the [corrections owed](#corrections-owed) that don't wait for the owner. Those steps changed the source, so the launch gates that passed on `b6dc1d3` no longer cover what `0.1.0` ships, and step 12 runs them again before milestone M.
- CI passes on `cb5e5c6` in every cell, including the three Windows `Tests` cells that failed on `d74fd02`. The cause was in the helper in `tests/hooks.ts`, as [Corrections owed](#corrections-owed) records, and not in the generated hooks.
- Devella's stage 5 has started and is uncommitted in its checkout, whose `HEAD` is `d6e6104`. That commit and the two before it, `51273c2` and `3f402c7`, change only Devella's plan, on top of `82a91f2`. The gate command that step 12 names, `npm run test:vm -- --configra <tarball>`, isn't in a Devella commit yet.
- The rebuild plan's [decisions](../archive/rebuild-plan.md#decisions) still apply where this plan's decisions don't replace them, in particular "Release order", "First publish", "Branch history", and "Release jobs". This plan replaces two parts of its "Devella integration" decision: the plugin and theme presets, the nested layout, and the minimum versions ship in `0.1.0`, and Devella settles conflicts with `--decision` instead of taking over the terminal.

## Features before the release

On 2026-12-08 the owner moved the presets, layouts, and integrations from [next-release-plan.md](next-release-plan.md) into `0.1.0`. The archived [refactor-plan.md](../archive/refactor-plan.md) had deferred them from the first release. They come before milestone M, and step 12 runs the launch gates again over the result.

### Progress

Check a step when its verification passes, and add the date.

- [x] 1. WordPress plugin and theme presets (2026-12-08)
- [x] 2a. Nested WordPress sites (2026-12-08)
- [x] 2b. Other nested projects (2026-12-08)
- [x] 2c. npm workspaces (2026-12-08)
- [ ] 3. Launch languages and commit checks
- [ ] 4. Repository integrations
- [ ] 5. PHP and Laravel presets
- [ ] 6. Web frontend presets and Vite
- [ ] 7. WordPress builds
- [ ] 8. Python and Django presets
- [ ] 9. Go, Rust, Tauri, and Wails presets
- [ ] 10. macOS app preset
- [ ] 11. Opt-in file linters
- [ ] 12. Launch gates

### Corrections owed

Reviews found these defects in work that has already landed. Fix each one in a commit of its own, and check its box with the date once the checks that cover it pass: for a fix that only Windows or a consumer case can show, the CI or consumer workflow cells on the fixed commit. Clear the ones that don't wait for the owner before checking the next step's box under [Progress](#progress).

- [x] **Staged-routing tests on Windows.** Fixed on 2026-12-15 in `cb5e5c6`, whose three Windows cells pass. The tests compared a path that holds the short name `RUNNER~1` with the long one Lefthook runs in, so the generated hooks were right. The defect was: Three tests fail in CI's Windows cells at `d74fd02`, as [Current state](#current-state) and the "CI after each step" decision describe.
- [x] **A site's PHPStan reads a plugin or theme that has its own repository.** Fixed on 2026-12-15 in the README, because the site's code can call that plugin's functions. The doc comment went with the fix for repositories in the single layout. The defect was: The README says of such a directory inside a site checkout that "neither setup reads the other's files". The site's generated scan file lists every entry of the content directories without looking for `.git`, so PHPStan scans the directory for symbols. Correct the README, or leave such directories out of the scan. The doc comment on `savedRepositories` in `src/generator/workflow.ts` also says a site records no repositories, and the code below it records the ones inside nested packages.
- [x] **Retained decisions that aren't saved.** Fixed on 2026-12-15: the README says both, and a retained field removal, whose saved decision did make the next run report drift, no longer saves one. The defect was: The README says a flag run in a terminal "saves each retained decision", so a following `update --json` has no undecided conflicts. A retained removal of a whole file isn't saved, as the "Retained removals and empty directories" decision records, and retaining a competing config can end with `PLAN_RETAINED_CONFIG_INCOMPATIBLE`. Say both. A retained removal of a manifest field goes through the ordinary conflict and is saved, unlike a file's, so check too that the next unchanged `update` reports no drift for it, and fix it the way the file case was fixed if it does.
- [x] **Repositories inside a selected plugin or theme in the single layout.** Fixed on 2026-12-15: the single layout records them too. The README already gives the depth limit. The defect was: Configra saves a Git repository it finds inside a selected package under `repositories`, so every check skips it, only in the nested layout (`savedRepositories` in `src/generator/workflow.ts`). In the single layout a site's checks cover each selected directory recursively, so a repository inside one, such as a vendored library, is checked. Discovery also stops at its depth limit. Check both layouts with a repository inside a selected directory, and either record it in the single layout too or say in the README what isn't skipped.
- [x] **Installs a failed install didn't reach.** Fixed on 2026-12-15, also for a run that another run's lock or a failed write stops. The README says so. Devella's agent still has to be told. The defect was: When one install command fails, the run reports that phase as failed and the hook activation as skipped, but the install commands after it get no phase at all (`skipPhases` is called with `install: false` in `src/generator/workflow.ts`). A nested layout plans several installs, so a caller that matches `phases` against `commands` finds some missing. Report each one as `skipped`, which adds entries the output schema already allows, and say in the README's "Calling Configra from another tool" that every approved command gets a phase. Devella's agent found this on 2026-12-15.
- [ ] **The minimum npm isn't tested.** `minimums.npm` is `11.0.0`. The `ubuntu-minimum` target and the consumer workflow's minimum cells run the npm that Node.js 24.15.0 bundles, which was 11.12.1 in the VM run of 2026-12-08, and the workflow's comment calls that the minimum. Install npm 11.0.0 in both before the consumer cases run. If a shipped tool fails there, raise the minimum to the lowest npm that passes and tell Devella's agent, because Devella compares npm with `minimums`.
- [ ] **A nested package that becomes its own repository.** Waits for the owner. When a directory leaves `packages` after it got its own `.git`, the run plans to delete the files Configra owns inside it, and `unsafePath` in `src/generator/apply.ts` stops the run with `APPLY_UNSAFE_PATH` before any write, because the files are now outside the project. This was read from the code at `d74fd02` and not run. Devella meets it when a child moves from child-local tooling to a standalone scope, because its Git stage runs before its tooling stage. Either the caller runs the `update` that drops the directory before `git init`, which Devella's plan takes as its rule at its commit `51273c2`, refusing the move instead if its stage 5 step 6 shows in a VM that the order can't be built, or Configra skips the removals below a new repository boundary with a warning and leaves the files there, as it leaves entry files. The first needs no change here.

### How to work through the steps

- Before working on a step, read [Corrections owed](#corrections-owed). The `AGENTS.md` procedure reads only this section, [Current state](#current-state), and [Progress](#progress), so this line is what leads there.
- Work through the steps in order. Steps 1 and 2a come first because Devella's standalone and child-local tooling setups depend on them. Each step builds on the ones before it, such as the package graph that the multi-directory presets reuse, and lands on `refactor` with `npm run check` passing, in a state that could ship.
- The owner can cut the scope after any finished step: run step 12 over what has landed, and move the remaining steps to [next-release-plan.md](next-release-plan.md). Move a single step or preset there the same way when a package it depends on blocks it, so another project's release never holds `0.1.0`.
- A cut moves each step's section, its Verify list, and its line under [Progress](#progress) to that plan's [Feature steps cut from 0.1.0](next-release-plan.md#feature-steps-cut-from-010), with the requirements unchanged and the step's number kept as its name. When the cut takes every remaining step, step 12 is then the first unchecked box here. When it takes a single preset out of a step, such as Next.js from step 6, only the preset's requirements and Verify cases move, under a name such as `6 (Next.js)`, and the step's box stays here for the rest of its work. In the same commit, repoint the links and step references that the move breaks in both plans, record the cut as a dated decision, update [Current state](#current-state), and tell Devella's agent when the cut takes away something its plan relies on. A cut never waives step 12's Devella gate.
- Use the same preview, ownership, and installation flow for every addition. Verify each one in clean consumer fixtures, and add its cases to `npm run test:consumer`, which runs locally only through `npm run test:vm`.
- Presets for other ecosystems still get the root `package.json` for Lefthook and the root scripts, and use EditorConfig and `.gitignore` alongside their own toolchains.
- Add each new tool's ranges to the fixture manifests in `dev/dependency-sets/` and regenerate them with `npm run generate:ranges`. Add representative selections to `examples/` with `npm run examples:update`.
- No published release has fixed the config, output, or version schemas, so no `version` changes before `0.1.0`. Devella's uncommitted stage 5 tests keep copies of all three, so tell its agent about every change, as the rule below says. Add each new field and ID to version 1 of the schema that holds it: `config.v1.json`, `output.v1.json`, or `version.v1.json`. Add each new diagnostic code to the catalog in `src/diagnostics.ts`, because the output schema keeps a diagnostic's `code` a plain string. In the same step, update the help output and the README, including its table of diagnostic codes.
- Configra installs tools only through npm, Composer, and, from step 8, `uv` or `pip`. A tool that an npm package ships, such as commitlint or CSpell, installs through npm like the existing ones. Every other tool is a prerequisite the developer installs: `actionlint`, the Go and Rust toolchains, `swift-format`, SwiftLint, ShellCheck, `shfmt`, SQLFluff, Hadolint, and PowerShell with PSScriptAnalyzer. Report each one in the `prerequisites` list of the preview and the JSON output, with what needs it and any minimum version a generated command depends on, and say how to install it in the README. Generating the files never needs it. The generated scripts and hooks call it directly and fail when it's missing, so a check is never skipped silently.
- A step that adds a runtime or a prerequisite provisions it where its cases run, in the same step: in the macOS and Ubuntu targets of `dev/scripts/test-vm.ts`, and in `.github/workflows/consumer.yml`, which sets up only Node.js, PHP, and Composer on Linux and Windows today.
- Step 4's integrations cover every preset. Each preset, language, and tool that lands after step 4 adds its part to the generated VS Code settings and recommendations, CI workflow, and `AGENTS.md` commands in its own step, and verifies it there.
- The rebuild removed the unused `available` tool flag. Reintroduce it with the first tool that ships before its renderer.
- When a step's verification passes, check its box under [Progress](#progress) with the date, and record the step in the `0.1.0` section of `CHANGELOG.md` and in `README.md`.
- After pushing a step, read the CI result for its commit, because CI's Windows cells are the only Windows coverage. Fix a failure before checking the next step's box.
- A step that adds or changes PHP tools or Composer packages also runs `npm run test:vm -- ubuntu-minimum` before its box is checked, because the default run has only the latest PHP and Composer.
- When a step changes what a caller relies on, which is a flag, the JSON output, a schema, a diagnostic code, or an exit code, tell Devella's agent the commit, through the owner or its session, so its fixtures and plan follow.
- Whenever work on this plan resumes, read the next-check dates under [Recurring checks](#recurring-checks) and run the checks that are due.
- The aggregate `format` and `format:check` scripts run one formatter today, the first one `scriptFields` in `src/generator/plan/scripts.ts` finds. The first step that adds a second formatter makes them run every selected one, and verifies a project where two formatters each find and fix a problem of their own.
- A step's text says what the owner asked for. Where the work narrowed or changed it, the step's entry under [Decisions](#decisions) says how, and the decision describes what shipped.

### 1. Add the WordPress plugin and theme presets

Devella's standalone theme and plugin setups need these presets, and the nested layout in step 2 reuses them for its children.

- **WordPress plugin (`wordpress-plugin`).** Check a single plugin as its own project, with the WordPress standards, the PHP tools, and JavaScript and CSS checks scoped to the plugin directory. Read the minimum PHP and WordPress versions from the main plugin file's header.
- **WordPress theme (`wordpress-theme`).** Check a single theme the same way, reading the minimum versions from the `style.css` header.
- Have PHPStan use the WordPress stubs alone. A standalone plugin or theme repository doesn't hold the parent site's other plugins and themes, so scanning them would let PHPStan see them on a developer's machine but not in CI, and the same commit could pass in one and fail in the other. The nested layout in step 2 scans them for children of a site, where they're part of the same checkout.
- Report the minimum Node.js, npm, PHP, Composer, and Git versions in the `configra --version --json` document and its `version.v1.json` schema, so a tool such as Devella can check prerequisites before a target project exists. Add them as a required `minimums` object with the keys `node`, `npm`, `php`, `composer`, and `git`, each a full version such as `24.15.0`, taken from the `minimums` constant in `src/constants.ts`.
- Suggest the matching preset when `init` runs in a directory that holds a plugin header or a theme `style.css`, as it suggests `wordpress-site` today.
- Accept a decision for each conflict from a caller through `--decision <id>=<action>`, which can be repeated. The ID is a conflict's `id` from the JSON output, and the action is `retain` or `replace`. Without the flag, `--on-conflict` settles every conflict the same way and the saved decisions hold only `retain`, so a tool that runs Configra with `--json`, such as Devella, couldn't offer its own conflict prompts. The planner already takes a decision for each ID from the prompts, so the flag feeds the same input.
  - A `--decision` outranks `--on-conflict`, which outranks a saved `retain`, so a caller can name some conflicts and settle the rest one way.
  - Split the value at its last `=`, because an ID can hold one. Report a value without an ID, one with another action, and an ID passed twice as `ARG_INVALID_VALUE`.
  - Stop before writing with `PLAN_DECISION_UNKNOWN` when a decision names a conflict the run doesn't raise, and with `PLAN_DECISION_NOT_OFFERED` when the conflict's `options` don't include the action. The caller then plans again instead of applying a decision it made for an older state of the project.

Verify:

- A plugin and a theme checked on their own, and each inside a site checkout, with the PHP target taken from their headers.
- `configra --version --json` reports the minimum versions in `minimums`, validates against its schema, and keeps `version` 1.
- A `--json` run that passes a `--decision` for each conflict applies a mix of `retain` and `replace`, and saves the retained ones. A run that passes some with `--on-conflict` settles the rest that way.
- A decision for a conflict the run doesn't raise, or for an action the conflict doesn't offer, stops the run before any write.
- A `--decision` value without an ID, with another action, or with an ID passed twice is reported as `ARG_INVALID_VALUE`.
- `init` suggests the matching preset in a directory that holds a plugin header or a theme `style.css`.

### 2. Support nested layouts and npm workspaces

The package graph built here is the base for every multi-directory preset in later steps. The step has three parts, and each one is verified and checked off on its own. Devella's child-local tooling needs only part 2a.

#### 2a. Nested WordPress sites

- Add the opt-in `nested` layout, chosen with `--layout <id>` and saved as `layout` in selections. Fresh setups keep defaulting to `single`. Let users discover and select packages, override inherited settings, and run checks from the root or an individual package.
- In a nested WordPress site, configure selected plugins and themes as child projects with a path, the `wordpress-plugin` or `wordpress-theme` preset from step 1, and optional settings overrides. Each child inherits applicable site settings and owns its entry files, `.configra/` folder, local tooling, dependencies, and `package.json` scripts, including children whose tools all come from Composer.
- A child must belong to the site's own Git repository, because the shared Git hooks can only route staged files inside one repository. A plugin or theme with its own repository stays outside the project in both layouts. Configra keeps rejecting it as a package with `SELECTION_PACKAGE_OUTSIDE_PROJECT`, no parent or child check covers it, and it gets its tooling from a run of Configra inside it with a step 1 preset.
- Make each child's checks runnable from the root through the aggregate `lint` script and from the child directory through its own scripts, so they work whether the editor workspace is the site or a single plugin or theme. Add `lint:local` for root-only checks. Have aggregate checks delegate to each child once by path, and route staged checks to each selected child through the shared Git hooks.
- Let `--config` set standards and formatting per package. Children inherit applicable settings from their nearest selected parent. Explicit child standards merge by language, and explicit child tool and UI lists replace the inherited lists. A WordPress site can use WordPress defaults while a selected plugin or theme uses community JavaScript rules.
- Use a package graph to track selected package roots, relationships, and Git boundaries, starting from the list of nested repositories the single layout saves in `.configra/config.json`. Track configuration ownership, check working directories, and installer roots explicitly, so a package can own checks in multiple directories, and so part 2c can add workspace membership and packages that share a lockfile. Exclude selected child directories from parent-local checks.
- Have each child's PHPStan files analyse that child and scan the site's other plugins and themes. The single layout scans the parent plugin and theme directories, so exclude the child's own directory from its scan list. When directories in a single layout declare different minimum PHP or WordPress versions, suggest the nested layout.
- Switching back to the single layout keeps the selections and moves their checks to root tooling. Two children can override standards or tools in ways one root configuration can't hold, so keep each child's overrides saved for a later switch back, apply the site's settings to every child in the single layout, and show in the preview which checks change for each child. Preview removing unchanged owned child tooling under the normal conflict rules.
- Keep a selected single-file package, such as a must-use plugin file, under the site's tooling, so it needs no child manifest.
- Child `.configra/` folders, entry files, and manifests sit inside distributable plugins and themes. Document how to exclude them from release archives, such as with `.distignore`.

Verify:

- Exercise a nested WordPress site.
- Inheritance, per-package overrides such as a child using community rules, explicit selection and replay, one aggregate visit per selected package, and staged routing.
- Child checks run from both the root and the child directory.
- A plugin with its own Git repository is rejected as a child, and the site's checks and its siblings' checks skip it.
- A selected single-file package stays under the site's tooling.
- Switching layouts or deselecting a directory removes only the files Configra owns, under the conflict rules, and names what stays.
- A round trip from nested to single and back, with two children that use different JavaScript standards, restores each child's overrides.

#### 2b. Other nested projects

- Extend the `nested` layout from WordPress sites to the other presets, so a project such as a `node` one can select child directories by path, each with its own settings and local tooling under the rules of part 2a. The multi-directory presets in later steps, such as Tauri and Wails in step 9, build on this.

Verify:

- Exercise a mixed nested project.
- Explicit selection and replay, inheritance and per-package overrides, one aggregate visit per selected package, staged routing, and checks run from both the root and each child.

#### 2c. npm workspaces

- Support existing npm workspaces in the `nested` layout. Select each workspace by its exact registered name, where independent nested packages use paths. Validate duplicate names across all registered workspaces, including unselected ones.
- Add workspace membership to the package graph. Workspaces share the root's lockfile, so keep each one's installer root apart from its check working directories.

Verify:

- Exercise a mixed npm workspace.
- Duplicate workspace names, selection by name and replay, one aggregate visit per selected workspace, staged routing, and one install at the root that holds the lockfile.

### 3. Extend the launch languages and commit checks

These additions reuse the existing presets and tools, so they need no new infrastructure.

- **TypeScript.** Offer an opt-in `typecheck` script that runs `tsc --noEmit` using the project's `tsconfig.json`, along with type-aware lint rules. Offer to generate a starter `tsconfig.json` when the project lacks one. Use the existing config when present.
- **SCSS.** Add SCSS as a language choice that reuses CSS standards. Format selected SCSS files with Prettier. Offer SCSS linting as a separate opt-in that adds the necessary Stylelint configuration and dependencies for `.scss` files.
- **Vue.** Add Vue as a UI choice. Cover `.vue` files and support JavaScript and TypeScript script blocks through `eslint-plugin-vue`. Include Vue components in formatting when Prettier is selected.
- **PHP compatibility.** Offer PHPCompatibility, or PHPCompatibilityWP for WordPress projects, checked against the minimum PHP version recorded in saved selections.
- **commitlint.** Offer commitlint as a tool for Conventional Commits in place of the generated `commit-msg` script. Declare `@commitlint/cli` and `@commitlint/config-conventional`, generate `commitlint.config.js` or `.mjs` importing `.configra/commitlint.mjs`, and override its header length limit to 72 characters. Reject commitlint with other commit-message modes.
- **Shorter Lefthook exclusions.** The generated `lefthook.yml` repeats the full exclusion list for every command. Write the list once for each hook, as the hook's own `exclude`, which Lefthook combines with a command's `exclude`. A test on 2026-12-08 with Lefthook 2.2.2, the lowest version in the shipped range, showed every command skipping the files in the hook's list. It also showed that a project's `exclude` for a command in `lefthook-project.yml` then adds to Configra's list, where today it replaces that command's copy, and that a project's `exclude` on the hook itself replaces the list. Say both in the README. The rebuild plan deferred this because it changes every consumer's generated file, and before `0.1.0` there are no consumers.

Verify:

- Vue and SCSS coverage in formatting, linting, and staged checks.
- The `typecheck` opt-in with a generated starter `tsconfig.json` and with an existing one, which it preserves.
- PHP compatibility findings against the recorded minimum PHP version for both the community and WordPress standards.
- The merge, revert, fixup, and squash cases against both commitlint and the generated script.
- With the list on the hook, every command skips a staged file under each excluded path and checks one outside them, a command's `exclude` in `lefthook-project.yml` adds to the list, and a hook's `exclude` there replaces it.

### 4. Add repository integrations

These opt-ins apply to every preset. Two of them need planner work that later steps reuse, so build it first:

- **Keys in shared JSONC files.** The planner owns whole files, entry files, lines of three line-based files, and fields of `package.json` and `composer.json`. VS Code's files need ownership of single keys, and of single items of an array such as `recommendations`, with edits and removals that keep the file's comments and layout.
- **Prerequisites Configra doesn't install.** `actionlint` is the first one. The output schema's prerequisite names are a closed list of six, and only a dry run's report carries the list. Open the list, and show each prerequisite with what needs it in every run's preview and JSON output. Each later step adds its prerequisites the same way.

Then add the integrations:

- **VS Code.** Offer `.vscode/settings.json` and `.vscode/extensions.json` with formatter, linter, and file-association settings and extension recommendations for the selected tools. Merge into existing JSONC files with format-aware edits and own only the keys Configra adds.
- **GitHub Actions.** Offer a `.github/workflows/quality.yml` workflow that runs the generated project checks on pull requests. Set up only the runtimes the selected tools need, such as Node.js at the project's `engines.node` minimum and PHP at the saved PHP target, and install the project's dependencies from its lockfiles. Pin each action to a full commit SHA with its version in a comment, as Configra's own workflows do. Configra owns the file, so `update` moves the pins with each release. Decide in this step how the pins stay current in this repository, as `dev/dependency-sets/` keeps the npm and Composer packages current. Decide too what the workflow sets up when `engines.node` is missing or lower than Configra's minimum, when the saved PHP target is lower than the PHP the tools need, and when a lockfile is missing, and how it installs a nested layout's packages and workspaces. Record each as a decision. Offer `actionlint` as a separate option for checking workflow files.
- **Agent instructions.**
  - Offer a root `AGENTS.md` as an opt-in for projects that want to document their development workflow and commit policy.
  - Generate a short `AGENTS.md` with the project layout, each package's working directory from the step 2 package graph where applicable, and commands for setup, linting, formatting, builds, and tests. Include only commands available in the target project. Identify generated files and where to change their inputs when applicable.
  - Document when to commit, which files to stage, and how to write the subject. Offer a commit-after-verification instruction as an explicit project choice, as Configra uses for its own repository. Recommend staging only the task's changes. For plain subjects, recommend a sentence-case imperative without a prefix, such as `Add the contributor guide`. For Conventional Commits, give an example such as `docs: add agent guidance`. With validation off, omit any generated commit-message format rule.
  - Derive commands, package paths, and commit-message guidance from the same resolved settings used to generate scripts and hooks. Keep project-specific coding guidance short, including the target package's JavaScript module conventions where applicable.
  - Include `AGENTS.md` in the normal preview. Preserve an existing unowned file and show any differing proposed guidance for manual adoption. The planner replaces an unowned file today when its conflict is settled with `replace`, so this file needs a path that no flag or decision can overwrite. Apply the existing ownership and conflict rules to files Configra generated.

Verify:

- The generated workflow's install and check commands are the ones that pass in a clean consumer in the VM, a failing check fails the same command there, and `actionlint` passes on the workflow. Nothing runs a generated workflow on GitHub, so the step's decision says that it wasn't run there.
- Every action in the generated workflow is pinned to a full commit SHA with its version in a comment, and `update` moves the pins in a fixture generated with older ones.
- Opt-ins preserve existing VS Code JSONC settings and comments, and agent guidance.
- Each generated agent commit policy matches the hook configuration.

### 5. Add the PHP and Laravel presets

These reuse the Composer installation and PHP tools that the WordPress presets already use.

- **PHP (`php`).** Use `php -l` from the PHP runtime, and PHP_CodeSniffer with the community standard and PHPStan, both installed through Composer.
- **Laravel (`laravel`).** Use `php -l` for syntax and Laravel Pint for PHP style checks and explicit fixes. Reuse Laravel's existing Vite config for frontend assets. Offer PHPStan with Larastan for opt-in Laravel-aware analysis. [Laravel Pint](https://laravel.com/docs/13.x/pint) · [Laravel Vite](https://laravel.com/docs/13.x/vite) · [Larastan](https://github.com/larastan/larastan)

Verify:

- A standalone PHP package with clean Composer installs on the minimum and latest supported PHP and Composer versions. The minimum takes `npm run test:vm -- ubuntu-minimum`.
- Pint and Larastan in a Laravel fixture, with Laravel's Vite config left unchanged. Laravel needs a newer PHP than Configra's minimum, so settle the preset's own minimum PHP and Composer in the VM first, report it as the preset's requirement, and run its cases only where the runtime meets it.

### 6. Add the web frontend presets and Vite

- **Standalone web frontend (`web-frontend`).** Configure browser globals and frontend asset checks for JavaScript or TypeScript. Offer React and Vue as UI choices and suggest Vite when the user opts into a build setup. [Vite project templates](https://vite.dev/guide/)
- **Next.js (`nextjs`).** Enable React as part of the preset. Generate an ESLint flat config using `eslint-config-next/core-web-vitals` and add `eslint-config-next/typescript` when TypeScript is selected. Run lint through the ESLint CLI and retain the project's Next.js development and build commands. [Next.js ESLint setup](https://nextjs.org/docs/app/api-reference/config/eslint)
  - Check the install before building the preset. On 2026-12-08, npm 11.20.0 resolved `eslint-config-next` 16.5.1 beside ESLint 10.16.0 only by overriding the peer ranges of `eslint-plugin-import`, `eslint-plugin-jsx-a11y`, and `eslint-plugin-react`, which stop at ESLint 9. Those are the three plugins behind the README's known issue for the WordPress ESLint setup. This was a lockfile-only resolution, and the lint wasn't run.
  - `@wordpress/eslint-plugin` wraps two of those plugins in a compatibility layer, and `eslint-config-next` may not. Ship the preset only if its lint runs on ESLint 10 and reports the same problems as on ESLint 9 for the same files, and then document the peer warnings as a known issue. Compare the two in a consumer case in the VM that installs the same fixture twice, once with ESLint 9 and once with ESLint 10. A registry or network failure there isn't a result, so run it again. Otherwise move the preset and its Verify cases to [Feature steps cut from 0.1.0](next-release-plan.md#feature-steps-cut-from-010), as a cut of a single preset, and finish the rest of the step.
- **Vite.** Offer an opt-in Vite build for standalone web frontends. Step 7 extends it to WordPress themes and plugins.

Verify:

- The Next.js flat config with and without TypeScript, and that the project's Next.js commands stay unchanged.
- A web frontend with React and with Vue, with and without the Vite build.

### 7. Add WordPress builds

- **WordPress builds.** Offer `@wordpress/scripts` as the default when WordPress build setup is selected. Offer `@wordpress/build` as an opt-in when the project meets its layout and WordPress version requirements. It was a 0.x release, 0.29.0, on 2026-12-08, so it isn't the default yet. Preserve an existing builder selection on update unless the user chooses to switch. Keep standalone Webpack setup available as an independent option. [WordPress build](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-wp-build/) · [WordPress scripts](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-scripts/)
- **WordPress Webpack configuration.** For `@wordpress/scripts`, generate an editable `webpack.config.js` or `webpack.config.mjs` based on the target package's module type. Import the default export from `@wordpress/scripts/config/webpack.config.js` and add the selected project overrides. Preserve upstream block entry discovery, dependency extraction, and asset metadata. Apply each override to its intended config whether WordPress exports one config or separate script and module configs. Pass the generated filename explicitly with `--config` to both `wp-scripts build` and `wp-scripts start`. [Extending the WordPress Webpack config](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-scripts/#extending-the-webpack-config)
- **Vite in WordPress.** Offer Vite for independent frontend assets in WordPress themes and plugins. In a mixed WordPress setup, give Vite its own npm scripts, entry points, and output directory. Use Vite's manifest to enqueue its assets and preserve the WordPress builder's metadata and registration flow. [Vite backend integration](https://vite.dev/guide/backend-integration.html)

Verify:

- Both WordPress builders, including both upstream Webpack config shapes. The generated `build` and `start` scripts both pass the config through `--config`. Run the build. For `start`, which doesn't exit, check the script's text, or stop the watcher after its first successful compilation.
- An update that keeps the saved builder, and the standalone Webpack setup without a WordPress builder.
- Vite and `wp-scripts` built in both orders in a mixed fixture, with both builders keeping their assets and metadata.

### 8. Add the Python and Django presets

Python needs a new installer path and format-aware TOML edits for `pyproject.toml`, so build both first. The installer path reaches past `src/generator/install.ts`: the output schema's `manager` values, the dependency sets and `npm run generate:ranges`, the planned commands and their approval, the phases, and the recovery after a failed install all know only npm and Composer today. Decide first what `--install --json` does when no Python environment is selected, and record it.

- **Python (`python`).** Use Ruff and optional mypy, installed through `uv` or `pip`.
  - Use Ruff for linting and formatting with shared settings across both installation paths. Support existing Ruff settings in `pyproject.toml` or a standalone Ruff config. Choose the default location for new Ruff configuration before implementing the preset.
  - Offer mypy as an opt-in for static type checking. Use `pyproject.toml` or `mypy.ini` for settings, respect the project's existing configuration, and install mypy as a development dependency through the selected Python installer.
  - Recommend `uv` for fresh setups and use the existing `uv` workflow when the project has a `uv.lock`. Declare Ruff in the development dependency group and let `uv` manage the lockfile and virtual environment when installation is approved.
  - Offer `pip` for an existing virtual environment selected by the user. Install through that environment's Python interpreter and follow the project's development requirements workflow when present. When the installation workflow is unclear, offer configuration generation and request a choice before installing.
- **Django (`django`).** Reuse Ruff and the selected `uv` or `pip` workflow. Run `manage.py check` with the project's Python environment and settings. Offer `django-stubs` when the user enables Django-aware mypy checking. [Django system checks](https://docs.djangoproject.com/en/dev/topics/checks/) · [Django stubs](https://github.com/typeddjango/django-stubs)

Verify:

- Both Python install workflows, including a project with an existing `uv.lock` and one with an existing virtual environment.
- Edits to an existing `pyproject.toml` keep unrelated tables and comments.
- Django checks, with and without the optional mypy setup.

### 9. Add the Go, Rust, Tauri, and Wails presets

Tauri and Wails combine a web frontend from step 6 with a Go or Rust module, routed through the package graph from step 2. The graph is built only in the nested layout today, and discovery finds only directories with a `package.json` or `composer.json`. So decide first how an app's two directories are represented, as nested packages or as checks with a working directory of their own in the single layout, and record it before building either preset.

- **Go (`go`).** Wire `gofmt` into project checks and Git hooks. Offer `go vet ./...` as an opt-in for full local and CI checks.
- **Rust (`rust`).** Wire `rustfmt` into project checks and Git hooks. Offer `cargo clippy` as an opt-in for full local and CI checks.
- **Tauri (`tauri`).** Reuse the web frontend tooling for the app's JavaScript or TypeScript and run Rust formatting and optional Clippy in `src-tauri/`. Respect the project's Tauri build commands and frontend configuration. [Tauri frontend setup](https://v2.tauri.app/start/frontend/)
- **Wails (`wails`).** Run Go formatting and optional `go vet` in the app's Go module. Reuse the web frontend tooling in the app's frontend directory, typically `frontend/`. Exclude generated Wails bindings from frontend lint and format checks and respect the project's Wails build commands. [Wails project structure](https://wails.io/guides/dev/project-structure/)

Verify:

- Go and Rust formatting and the optional analysis in standalone fixtures.
- Tauri and Wails routing, with each check running in its own directory and Wails bindings excluded.

### 10. Add the macOS app preset

- **macOS app (`macos-app`).** Add a `swift` language for native SwiftUI and AppKit apps, without separate UI IDs until a tool treats them differently.
  - Generate `.swift-format` for Apple's swift-format, which ships with Xcode 16 and later, with the shared line width and Xcode's 4-space indentation, and match it in a `[*.swift]` EditorConfig section. Run `swift format lint --strict` in checks and hooks and `swift format --in-place` for explicit fixes.
  - Offer SwiftLint as an opt-in with a generated `.swiftlint.yml` that disables rules swift-format already covers. Treat it as a PATH prerequisite installed through Homebrew or Mint and report a diagnostic when it's missing.
  - Add `xcuserdata/`, `*.xcuserstate`, `DerivedData/`, `build/`, `.build/`, `*.xcresult`, and `.swiftpm/xcode/` to `.gitignore`, and keep `Package.resolved` tracked.
  - Exclude Xcode-managed files such as `*.xcodeproj/`, `*.xcworkspace/`, `*.xcassets/**/Contents.json`, `*.xcstrings`, `*.entitlements`, and `Info.plist` from every check, and never generate the Xcode project, `.xcconfig` files, `Info.plist`, or entitlements. The exclusions a user can save take only a directory path or a file-name glob, so the preset defines these patterns itself.
  - Offer an opt-in `xcodebuild -scheme <scheme> build` for full local and CI checks, with the scheme saved in selections, and keep it out of Git hooks.
  - Require macOS and Xcode 16 or later, confirmed with `xcrun --find swift-format`.
  - The macOS targets in `npm run test:vm` use `macos-tahoe-base`, which has no Xcode. Check first whether its Command Line Tools already provide `swift-format`, with `xcrun --find swift-format` in the VM. The development Mac's Command Line Tools 27.0 do. If they do, run the swift-format and SwiftLint cases in the existing macOS target, and accept the Command Line Tools in place of Xcode. Only the `xcodebuild` opt-in then needs Xcode, so add an optional target that clones a Cirrus Labs image with Xcode, like `macos-quickstart`, for that case alone. If they don't, that target runs every case. Name the target in this step. Its run is then part of this step's verification and of step 12.
  - Add a macOS job to `.github/workflows/consumer.yml` for these cases. It runs only Linux and Windows today, and GitHub's macOS runners include Xcode. [swift-format](https://github.com/swiftlang/swift-format) · [SwiftLint](https://github.com/realm/SwiftLint)

Verify:

- Run the consumer fixtures in a macOS VM and on the macOS runner, with and without SwiftLint installed, and the `xcodebuild` opt-in where Xcode is installed.
- Xcode-managed files stay out of every check, and the `xcodebuild` opt-in stays out of Git hooks.

### 11. Add the opt-in file linters

Each of these is independent, so they can land in any order.

- **TOML.** Offer opt-in Tombi formatting and validation for `.toml` files such as `pyproject.toml`, `Cargo.toml`, and `ruff.toml`. Generate `tombi.toml` for project settings and surface an existing Taplo setup in the preview before switching tools. The `tombi` npm package was at 1.11.4 on 2026-12-08. Confirm that it's Tombi's own build before installing through npm, and treat Tombi as a prerequisite otherwise.
- **Spelling.** Offer opt-in CSpell for documentation and source files. Generate `cspell.json` with file scope and a shared project vocabulary.
- **Bash and POSIX shell.** Offer opt-in ShellCheck linting and `shfmt` formatting for shell scripts. Generate `.shellcheckrc` and add shell formatting settings to `.editorconfig`.
- **SQL.** Offer opt-in SQLFluff linting and formatting for `.sql` files. Generate `.sqlfluff` using a dialect the user selects, such as MySQL, PostgreSQL, or SQLite.
- **Dockerfiles.** Offer Hadolint for existing Dockerfiles and generate `.hadolint.yaml` for project-specific rules.
- **PowerShell.** Offer PSScriptAnalyzer for PowerShell scripts and generate `PSScriptAnalyzerSettings.psd1` for project-specific rules.

Verify:

- SQL linting and formatting in a selected dialect, the project spelling vocabulary, and TOML formatting and validation.
- Shell linting and `shfmt` formatting, and Dockerfile and PowerShell linting, with passing and failing inputs.

### 12. Run the launch gates again

The launch gates that passed on `b6dc1d3` don't cover the feature steps. Run this step after step 11, or after the last finished step when the owner cuts the scope. Work through it in order, from a clean checkout, so every result belongs to one candidate commit.

1. **Run the recurring checks that are due**, so a range change lands before the candidate is named.
2. **Bring the quickstart up to date.** If the wizard's questions changed, update the README quickstart, `dev/scripts/quickstart.sh`, and `dev/scripts/quickstart-wizard.exp` to match, and commit.
3. **Name the candidate.** Push it, and tell Devella's agent its commit, through the owner or its session. Devella captures its fixtures from that commit, runs its stage 6, and names the Devella commit where stage 6 passed.
4. **Run Configra's gates on the candidate.** Run the [test and release gates](../archive/rebuild-plan.md#test-and-release-gates) over the new presets, layouts, tools, and flags: `npm run check`, `npm run test:vm`, `npm run test:vm -- ubuntu-minimum`, `npm run test:vm -- macos-quickstart`, the Xcode target if step 10 added one, and the CI and consumer workflows on PR #1.
5. **Check the Devella site fixture.** Compare the fixture in `tests/fixtures/wordpress.ts` with the site Devella creates at the commit it named, and update the fixture and regenerate the `devella-site` scenarios with `npm run examples:update` when they differ. The fixture mirrors Devella's stages 3 and 4 as of `132926a`, and Devella's stage 5 can still change the site. Three differences are known. The fixture's selections pass `commitMessages: "conventional"`, where Devella passes its wizard's answer, which defaults to `plain`. Its `devella-config.json` has no `devConfig` section. It also has no `tooling` section, which Devella's stage 5 fills with the wizard's answers and an `applied` record, as its agent reported on 2026-12-14 from uncommitted work. The fixture isn't a shipped file, so updating it keeps the candidate. Commit and push the fixture and scenario changes on their own, confirm that no shipped file changed, and run again the gates whose tests read it, which includes CI on PR #1.
6. **Run Devella's packed-tarball tests against the candidate.** Configra has no `prepack` script, so run `npm run build` and then `npm pack` here, and never pack a `dist/` left from an earlier build. Record the tarball's SHA-256. Then run `npm run test:vm -- --configra <tarball>` in a clean checkout of Devella at the commit it named. The run creates and deletes only its own `devella-test-` VMs, and it must not run while Configra's `npm run test:vm` is running, because both together exceed the development Mac's memory. It covers a Devella-created site with the WordPress core directory installed by Composer in `wordpress/` and `wp-content` at the root, a standalone plugin and a standalone theme that each have their own Git repository and hooks, and child-local tooling in the nested layout.
7. **Record the result** as a dated decision in this plan, as the rebuild plan's "Launch gates passed" decision did, with the candidate's commit, the commit the gates last ran on if a fixture change followed it, Devella's commit, the tarball's SHA-256, and the workflow runs. Milestone M follows.

These rules hold for the whole step:

- The Devella gate is required. It was optional at milestone L only because Devella's VM script didn't take a Configra tarball yet, and a contract problem that Devella finds after `0.1.0` is published needs another Configra release. The gate waits for Devella's stage 6, whose `--configra` input Devella's stage 5 builds. Only the owner can waive it or reduce what it covers, and the launch-gates decision then says so. When Devella's stage 6 hasn't passed, or its run fails for a reason on Devella's side, finish the other gates, leave this step unchecked, and save a handoff note that says what blocks it. When the owner waives the gate or reduces it, record the decision with what it leaves out, skip only that, and record the result in item 7 once everything else has passed.
- The gate tests a local build of the release candidate, not the file that is published. After it, milestone M changes only the release date in `CHANGELOG.md`, and `.github/workflows/release.yml` builds its own tarball from `main`, runs `npm run test:smoke` on it, and stages it. So nothing else may change between this step and the release.
- A change to a shipped file after its gates passed makes a new candidate, so start again at 3. A shipped file is anything `npm pack` puts in the tarball: `dist/`, which is built from `src/` and the build's assets, and the root's `package.json`, `README.md`, `LICENSE`, and `CHANGELOG.md`. A change in Devella alone that touches what its gate runs needs only 5 and 6 again, from the new Devella commit. The release date that milestone M sets is the one exception.

## Milestones

The merge, the steps on npmjs.com, and the GitHub release are the owner's. Work through each list in order.

### M. First release

Start after step 12.

- [ ] Set the release date in the `0.1.0` section of `CHANGELOG.md`, the only change to a shipped file after step 12's launch gates. Commit it, push it to `refactor`, and wait for CI to pass on PR #1's new head.
- [ ] Protect `main` so that the `CI` workflow's jobs are required. Don't require the `Consumer installs` jobs, because their path filter skips most pull requests, which would then wait forever. The release workflow runs them instead.
- [ ] Create the `npm` environment with a required reviewer, so the publish job waits for approval.
- [ ] Mark PR #1 ready for review, then squash-merge it into `main` and wait for CI to pass there. Note the squash commit, which the release is made from.
- [ ] Confirm `@cassidydc/configra` is still available on npm.
- [ ] Create a short-lived stage-only granular token on npmjs.com and store it as the `NPM_STAGE_TOKEN` secret in the `npm` environment. The package can't be selected before it exists, so grant the token access to the `@cassidydc` organization's scope, and check how the token form offers that when creating it.
- [ ] Create a GitHub release tagged `v0.1.0` on that squash commit, which runs `.github/workflows/release.yml` to test the tarball and stage it with provenance. The workflow checks that the tag matches `package.json` and that `CHANGELOG.md` has a `0.1.0` section, but not that the section carries the date, so check that first.
- [ ] When the workflow's pack job has passed, approve the `npm` environment's deployment in the run. The publish job waits for that approval before it stages the tarball.
- [ ] Check the staged package on npmjs.com, including that it shows provenance, because no first-party source confirms that `npm stage publish --provenance` attaches it with a token.
  - If it lacks provenance, approve `0.1.0` anyway and say so in the GitHub release's notes, since `CHANGELOG.md` is already in the staged tarball. Trusted publishing, which adds provenance, can only be configured once the package exists, so provenance then starts with the next release.
  - If the staged package is wrong in any other way, run `npm stage reject <stage-id>`, delete the GitHub release and its `v0.1.0` tag, fix the problem through a pull request to `main`, and release again. PR #1 is merged by then, so step 12's gates run again on the fix's pull request when it changes a shipped file, with the consumer workflow started by hand when its path filter skips the pull request.
  - If the release workflow fails before the publish job stages anything, there is no stage to reject. Check on npmjs.com that nothing was staged, then rerun the failed jobs, or, when the failure needs a fix, delete the release and its tag and release again from the fix's commit on `main`. If the release is put off instead, revoke the token and remove the secret, as the last item says.
- [ ] Approve `0.1.0` with 2FA, and run `npm view @cassidydc/configra@0.1.0`.
- [ ] Revoke the token on npmjs.com and remove the `NPM_STAGE_TOKEN` secret from the `npm` environment. [next-release-plan.md](next-release-plan.md#after-010-is-published) adds the trusted publisher that replaces it.

### N. After the release

- [ ] Check the package page on npmjs.com, including how the README's logos render, and run `npx @cassidydc/configra@0.1.0 --version` from the registry. An agent runs that command only in a Tart VM, because it installs and runs packages.
- [ ] Tell Devella's agent that `0.1.0` is on the registry, so its stage 7 can start.
- [ ] With the owner's confirmation, delete the `refactor` and `dev` branches on GitHub, because this repository doesn't delete merged branches automatically. The commits the plans cite stay reachable through pull request #1, as [removed-files.md](../../references/removed-files.md) describes.
- [ ] Move the open [recurring checks](#recurring-checks), the open [corrections](#corrections-owed), and any decision still left to the owner into [next-release-plan.md](next-release-plan.md), then move this plan to `dev/docs/plans/archive/`. Fix the relative links between the plans in this file and in [next-release-plan.md](next-release-plan.md), because nothing checks links between files. `AGENTS.md` forbids editing the archived plans, so leave a short file at this file's old path that links to the archived copy and keeps a `Recurring checks` heading, for the archived rebuild plan's three links to this file.
- [ ] Point `AGENTS.md` at [next-release-plan.md](next-release-plan.md), and add an Unreleased section to `CHANGELOG.md`. That plan becomes the working plan, so give it a current state and the rules for working through it, and replace the "Continuing the plan" section of `AGENTS.md`, which describes this one.
- [ ] Update the repository's description and topics on GitHub, and add a security policy.
- [ ] Move the stable contract into `docs/`, as the rebuild plan's [Documentation](../archive/rebuild-plan.md#documentation) findings describe.

## Recurring checks

Repeat these checks on the given schedule and record each result here until the item is resolved. Read the next-check dates whenever work on this plan resumes and at the start of step 12, and run the checks that are due. A check reads registry metadata and release notes. Anything it has to install runs through `npm run test:vm`.

If a check calls for a range change before milestone M's merge, land it on `refactor` in its own commit, which runs `npm run generate:ranges` and `npm run examples:update` and updates the tests, diagnostics, and README text that name the old range. Land it before step 12 if it can, and otherwise run step 12 again after it. After the merge, leave a range change for the next release, unless `0.1.0` can't ship without it, which takes milestone M's reject path.

- [ ] **Monthly: ESLint 10 support in the three plugins behind the WordPress ESLint known issue.** Next check on 2027-01-14. `@wordpress/eslint-plugin` bundles `eslint-plugin-react`, `eslint-plugin-import`, and `eslint-plugin-jsx-a11y`, whose peer ranges stop at ESLint 9. The consumer cases for the WordPress standard expect `npm ls` to report exactly those three, in `knownPeerWarnings` in `tests/consumer/combinations.test.ts`. So once a clean install resolves a release of any one of them that supports ESLint 10, those cases fail, in the consumer workflow and in the release workflow that calls it. Check each plugin's `eslint` peer range on the registry. When one includes 10, check in the VM which versions a clean WordPress consumer install resolves, because `@wordpress/eslint-plugin`'s own ranges decide that, and update the expectation and the README's known issue together when the install changes. When none of the three is left, the test expects `npm ls` to pass, as it does for the community standard. The Next.js preset in step 6 waits on the same plugins.
  - 2026-12-14: `eslint-plugin-react` 7.37.5, `eslint-plugin-import` 2.32.0, and `eslint-plugin-jsx-a11y` 6.10.2 all stop at ESLint 9. `main` has no workflows before the merge, so nothing runs the consumer cases on a schedule until then. The last consumer run, on `d74fd02`, passed.

- [ ] **Monthly: Stylelint 18 support in `@wordpress/stylelint-config`.** Next check on 2026-12-23. Check whether the latest release declares a `stylelint` peer range that includes 18, and the status of [Gutenberg PR #87149](https://github.com/WordPress/gutenberg/pull/87149). When a release supports 18, verify a clean consumer install under normal peer checks, the same results as Stylelint 17 for the default config, and that the `scss` config loads, since 27.2 extends `'./'`, which Stylelint 18 can't resolve. Then move the `wordpress` CSS standard to Stylelint 18, update the shipped dependency fixtures and the README, and close this item.
  - 2026-11-23: 27.2.0 requires `stylelint ^17.14.1`, and PR #87149 is a draft. npm `overrides` installed it cleanly on Stylelint 18 with identical default-config results, but the `scss`, `stylistic`, and `scss-stylistic` configs failed to load.
- [ ] **Monthly: stable PHPCompatibility releases.** Next check on 2027-01-08. The community PHP standard ships `phpcompatibility/php-compatibility` `^10.0.0-alpha3`, a pre-release, and the WordPress standard ships `phpcompatibility/phpcompatibility-wp` `^2.1.8`, built on PHPCompatibility 9. Check Packagist for a stable PHPCompatibility 10, and for a PHPCompatibilityWP 3 that the WordPress standard's PHP_CodeSniffer version supports. When one is published, move the shipped range, regenerate the ranges and the examples, run the consumer cases, update the README's "PHP compatibility releases", and close the part it resolves.
  - 2026-12-08: PHPCompatibility 10.0.0-alpha3 (2026-11-17) requires PHP_CodeSniffer `^4.0.2`, and 9.3.5 is the latest stable release. PHPCompatibilityWP 3.0.0-alpha3 requires PHPCompatibility 10, so it needs PHP_CodeSniffer 4, which WordPress Coding Standards 3 doesn't support.
- [ ] **Monthly: TypeScript 7 in the shipped ranges.** Next check on 2027-01-07. Both dependency sets ship `typescript` `~6.0.3`, and 7.0.2 is the latest release. Check whether `typescript-eslint` supports 7, and what Configra reports in a project that already declares 7. When the tools support it, move the shipped range, regenerate the ranges and the examples, update the README, and close this item.
  - 2026-11-29: `npm outdated` reports 7.0.2 as the latest release. Not tested yet.
  - 2026-12-07: `typescript-eslint` 8.74.0 declares `typescript` `>=4.8.4 <6.1.0`, so neither standard supports 7 yet. In a project that declares `^7.0.2`, Configra raised a conflict for `devDependencies.typescript`. Retaining it, the community setup's `npm install` failed with `ERESOLVE`, and the WordPress setup installed with peer warnings, but ESLint stopped with "typescript-eslint does not support TS 7.0". The conflict message now says so when the project's range is newer than the shipped one. Next check on 2027-01-07.

## Decisions

- **Plan split.** Decided on 2026-12-08. Once milestones A to L were complete, milestones M and N and the open recurring checks moved here, and the rebuild plan and its defect list moved to `dev/docs/plans/archive/` together, ahead of milestone N, which had planned that move after the release.
- **Features in 0.1.0.** Decided on 2026-12-08. The next-release plan's eleven steps moved into this plan as [features before the release](#features-before-the-release), so `0.1.0` ships them and the release waits for them and for step 12's launch gates. Only the work that needs the published package, Devella, or real use stayed in [next-release-plan.md](next-release-plan.md). The owner chose this over building them on a branch for minor releases after `0.1.0`.
- **Scope cut.** Decided on 2026-12-08. The owner can release after any finished feature step, by running step 12 over what has landed and moving the rest to [next-release-plan.md](next-release-plan.md). A step or preset that another project's release blocks moves there too. The Next.js preset is the first candidate, because the plugins `eslint-config-next` bundles still stop at ESLint 9. On 2026-12-14 a plan review spelled out what a cut moves, in [How to work through the steps](#how-to-work-through-the-steps), and that a cut never waives the Devella gate.
- **Devella gate.** Decided on 2026-12-08. Devella's packed-tarball tests are a required launch gate in step 12, where they were optional at milestone L. The release waits on the feature steps anyway, and a contract problem found after publishing needs another release. Only the owner can waive the gate.
- **Caller contract names.** Decided on 2026-12-08, because Devella's plan cites them. The flag for a decision on one conflict is `--decision <id>=<action>`, its diagnostic codes are `PLAN_DECISION_UNKNOWN` and `PLAN_DECISION_NOT_OFFERED`, and the version document reports the minimum versions in a `minimums` object.
- **Nested children and Git.** Decided on 2026-12-08. A nested child must belong to its parent's Git repository. A directory with its own repository stays outside the project in both layouts, as the archived refactor plan set for the single layout, because shared hooks can't route staged files across repositories. Devella sets up such a plugin or theme as a standalone project. Configra tells the two apart by a `.git` entry in the directory, and doesn't ask Git whether the directory's files are tracked. No check covers a plugin or theme with its own repository, because a site checks only its selected packages. A repository inside a selected directory is saved under `repositories` and skipped in both layouts. The single layout didn't save those until 2026-12-15. PHPStan still scans a plugin or theme with its own repository for symbols with the site's other plugins and themes.
- **Tools outside npm and Composer.** Decided on 2026-12-08. Configra installs through npm, Composer, and `uv` or `pip` only. Any other tool is a prerequisite that Configra reports and never installs, and the generated checks fail without it instead of skipping.
- **Standalone plugin and theme settings.** Decided on 2026-12-08 in step 1. The `wordpress-plugin` and `wordpress-theme` presets check the whole project, as the `node` preset does, and save the root's text domain and prefix under `wordpress.packages` with the path `.`, so a checkout in a directory with another name generates the same files. The prefix suggestion comes from the project directory's name. Discovery reports the `plugin` and `theme` kinds only when the target has no site markers, and every preset that checks the whole tree records nested Git repositories.
- **Decisions and the prompts.** Decided on 2026-12-08 in step 1. `--decision` can't be combined with `--interactive`, because the wizard asks about each conflict itself. Every conflict offers both actions today, so `PLAN_DECISION_NOT_OFFERED` is covered by a unit test of the check and can't occur through the CLI until a conflict offers one action.
- **Devella settles conflicts with `--decision`.** Decided on 2026-12-08, from Devella's handoff. Devella's plan has it ask about each conflict itself and pass the answers with `--decision` on both `init` and `update`, instead of handing the terminal to Configra, which it never built. Its stage 5 implements that, uncommitted on 2026-12-14. This replaces the reason the archived rebuild plan's "Devella integration" decision gave for keeping the terminal conflict prompts in the caller contract. The README still documents handing over the terminal for other callers, and its tests stay, but no known caller depends on it.
- **Nested layout.** Decided on 2026-12-08 in step 2a.
  - `layout` is saved only when it's `nested`. `packages` lists the directories in both layouts, and `overrides` holds each directory's own settings by path, including the `project` preset Configra fills in. Names stay under `wordpress.packages` by path. In the nested layout an npm workspace is listed and keyed by its registered name instead, and the single layout takes its name or its path, as the "npm workspaces" decision says. The single layout keeps the overrides without applying them.
  - Each nested package is planned as a project of its own against its directory and then merged into the project's plan, so every path, conflict ID, and decision is relative to the project root. The root's `.configra/config.json` and `.configra/state.json` hold everything, and a package has no saved selections, state, or hooks of its own. The state lists each nested package under `packages`, with its own pending Composer packages.
  - A package inherits its languages, UI, standards, and tools from the nearest selected parent when that parent is a site or has the same preset, and otherwise starts from its own preset's defaults and keeps the parent's universal tools. Formatting and exclusions always inherit. A plugin's or theme's PHP target and minimum WordPress version come from its overrides, then its own header, then its parent. Lefthook and `.gitattributes` are set up only at the root, and a package that lists either gets `SELECTION_PACKAGE_TOOL_ROOT_ONLY`.
  - A package can't use a preset that selects packages itself, which stops the run with `SELECTION_PACKAGE_PRESET_UNSUPPORTED`.
  - The root's hooks get one command per package check, named `<path>:<check>`, with Lefthook's `root` set to the package, so the tool runs in the package on the staged files inside it. Lefthook 2.2.2 matches `glob` and `exclude` against paths from the repository root, so both carry the package's path.
  - Installs run in each package's own directory, except a workspace's npm packages, which the root's `npm install` covers. The project's dependency changes and pending Composer packages cover only its own manifests, and the report merges every package's.
  - A package's PHPStan scan file lists each entry of the site's plugin, must-use plugin, and theme directories except the package itself, and PHPStan skips `node_modules` inside them.
- **Nested projects outside sites.** Decided on 2026-12-08 in step 2b.
  - The package graph of step 2a already planned any preset, so step 2b adds what a project that isn't a site needs around it. A directory with a plugin or theme header gets that preset and any other directory gets the project's, and a plugin or theme saves its text domain and prefix under the root's `wordpress.packages` by path, as a site's directories do. A directory inside a plugin or theme keeps that plugin's or theme's names and saves none.
  - A directory inherits from the nearest selected directory around it, so one inside another selected directory takes that directory's settings, and the root's aggregate scripts reach it through that directory.
  - The single layout of these presets checks the whole project, so it takes no selected directories and stops with `SELECTION_PACKAGES_UNSUPPORTED`. `--package=` clears the saved list, which the help had promised for every list flag and the parser didn't do. Clearing drops the directories' overrides, with a `SELECTION_OVERRIDE_UNUSED` warning for each entry that held more than the preset Configra filled in.
  - Discovery reports the directories that hold a `package.json` or `composer.json` of their own as `discovery.packages`, and the wizard offers them in these presets. Selecting one sets the nested layout, and the wizard doesn't ask for a directory's own settings, which go under `overrides` in the config file.
  - `PLAN_PACKAGE_TOOLING_REMOVED` names the tooling that checks a directory afterwards: the nearest selected directory around it, then the project, or nothing for a deselected directory of a site.
- **npm workspaces.** Decided on 2026-12-08 in step 2c.
  - A workspace is one the project root's `package.json` registers. Its entry in `packages`, its key under `overrides` and `wordpress.packages`, and its `--package` value are the name npm registers it under, which is the manifest's `name` or, without one, the folder name npm makes up. Configra resolves each name to its directory before anything else, so the graph, the state, the conflict IDs, and every generated file go by paths. Only the saved config, the report's selections, and the report's `discovery.workspaces` carry names.
  - In the nested layout, a registered workspace selected by its path stops the run with `SELECTION_WORKSPACE_BY_PATH`, so the saved config always says which packages npm installs from the root. Registered names must be unique across selected and unselected workspaces, or the run stops with `SELECTION_WORKSPACE_DUPLICATE`, as npm itself refuses to install them. The single layout resolves a name the same way and accepts a workspace's path, because it installs nothing in the directory.
  - A workspace's npm packages are declared in its own `package.json` and installed by the root's `npm install`, which is planned whenever a workspace's manifest changes. No `npm install` runs in the workspace. Composer still installs in the workspace's directory.
  - The root's aggregate scripts reach a workspace with `npm --prefix <path> run <script>`, as they reach every other package, instead of `npm run --workspace`. The same command then works for a workspace inside another selected directory, where `--workspace` would look for the name in the wrong root.
  - Patterns with wildcards find the workspaces the bounded project scan reaches, which skips directories such as `build/` and `dist/` and stops 6 levels deep. A pattern that names one directory finds it wherever it is. Only the project root's workspaces count: a selected directory that registers workspaces of its own is left to npm, which installs its members from that directory.
- **Launch languages and commit checks.** Decided on 2026-12-08 in step 3.
  - An opt-in is a tool ID that the default tool list leaves out: `tsc`, `stylelint-scss`, `php-compatibility`, and `commitlint`. The saved `tools` list holds it like any other tool, and the wizard's tool list offers it unselected. `--tools` replaces the whole list, so `--add-tools` and `--remove-tools` add to and take from the list that the flag, the saved config, or the defaults give.
  - `tsc` adds the `typecheck` script to `lint` and the `pre-push` hook, as PHPStan is. The starter `tsconfig.json` is an entry file that loads nothing, so an existing one is adopted as it is, and removing the tool leaves it. It uses `NodeNext` modules, or a bundler's resolution in a WordPress preset or with a UI framework, whose imports usually have no extensions. With the community standard the TypeScript block uses `recommendedTypeChecked` with the project service. The WordPress standard gets the script alone, because `@wordpress/eslint-plugin` bundles its own `@typescript-eslint` plugin and a second copy would register the same plugin name twice. With Vue the script runs `vue-tsc --noEmit`, and the type-aware rules stay off, because the project service can't read components, so every component a TypeScript file imports would be reported as an unsafe value.
  - SCSS shares the CSS standard, as TypeScript shares JavaScript's. `stylelint` and `stylelint-scss` share one config and entry file, which the first selected one contributes, and each has its own script and staged check. The SCSS preset applies through an `overrides` entry for `.scss` files.
  - Vue is set up for the community JavaScript standard only, and the WordPress standard stops with `SELECTION_UI_STANDARD_UNSUPPORTED`, because its rules are written for React and no consumer fixture covers the pair. The Vue block uses `flat/essential`, as `create-vue` does. The larger presets add layout rules that conflict with Prettier.
  - PHP compatibility runs PHP_CodeSniffer with its own ruleset, `.configra/php-compatibility.xml`, and its own entry file, so it works with or without the `phpcs` tool. The community PHP standard ships PHP_CodeSniffer 4, which only the PHPCompatibility 10 pre-releases support, so its range is `^10.0.0-alpha3`. The WordPress standard ships PHP_CodeSniffer 3, so it uses `phpcompatibility/phpcompatibility-wp` 2, built on PHPCompatibility 9, whose checks stop at PHP 7.4. The README says both, and a recurring check follows the stable releases. Both need Composer's installer plugin, so the tool adds the same `allow-plugins` entry as the WordPress standard.
  - commitlint is set up at the project root only, keeps the hook command's name `commit-message`, and replaces the generated script. A new setup that selects it defaults to the `conventional` mode, and any other mode stops with `SELECTION_COMMITLINT_NEEDS_CONVENTIONAL`.
  - A hook's `exclude` holds the project's exclusions without the ones that cover a nested directory. Those stay on the root's own commands, because the hook's list applies to every command, including the nested directory's. A nested directory's commands repeat only what the hook doesn't list. The offline tests run Lefthook 2.2.2 over a generated hook file to check that every command skips each excluded path, that a command's `exclude` in `lefthook-project.yml` adds to the list, and that a hook's `exclude` there replaces it.
  - Two tools can now declare the same manifest field, such as `typescript` from ESLint and the type check, so the planner plans each field once, as the first tool declares it.
- **Repository integrations.** Decided on 2026-12-15 in step 4, as each part lands.
  - A tool contributes `settings` for a shared JSON file with comments: a key, or one item of an array. The planner owns each one by itself in the state, with the same conflicts as a manifest's fields, and one conflict for the file when it was deleted. `jsonc-parser` reads the files, and Configra makes the edits, because that library's own edits drop the comment after a removed key and move the one after the last key. A file Configra can't read, or a parent of the wrong type, stops the run with `PLAN_SETTINGS_INVALID`.
  - Prerequisites moved from `discovery.prerequisites`, which only a dry run had, to `prerequisites` at the top of the document, on every run. A name is any program, and `required` is `any version` when no generated command depends on one. A tool declares its own in the registry.
  - The VS Code settings are the opt-in tool `vscode`, at the project root only. It has Prettier format on save, because the hooks check the same files, and leaves PHP's format on save to the project. The extensions were chosen from the Marketplace on 2026-12-15: `esbenp.prettier-vscode`, because `prettier.prettier-vscode` is deprecated, and `ValeryanM.vscode-phpsab` for PHP_CodeSniffer, the only one of five with a release in the last eight months. No test opens VS Code.
  - The workflow is the opt-in tool `github-actions` and the check is `actionlint`, both at the project root only. The workflow file is one Configra owns, with its path in `.prettierignore` as `lefthook.yml` is, because a project's own formatting settings would restyle it.
  - The generated action pins are the ones this repository's own workflows use. `npm run generate:ranges` reads them into `src/components/dependency-ranges.ts`, so Dependabot's monthly update of `.github/workflows/` carries them, and the offline tests fail until the file is regenerated. `actionlint`'s version comes from `dev/dependency-sets/go/go.mod`, which Dependabot updates too, and the VM targets and the consumer workflow install it from there.
  - Node.js is the lowest version `engines.node` allows, and Configra's own minimum when the field is missing, invalid, or lower. PHP is `php.targetVersion`, and 7.4 when that's lower. In the nested layout the workflow uses the highest of each across the directories, because one job runs every directory's checks, and code for a newer PHP doesn't parse on an older one. The lower targets are still checked by PHPStan and PHPCompatibility.
  - The install commands are always `npm ci --ignore-scripts` and `composer install`, once at the root and once in each nested directory that has tools of its own, except that the root's install covers npm workspaces. A missing lockfile fails the job, and the README says to commit it. Choosing the command by whether a lockfile exists would have changed the file after the first install and reported drift.
  - A project that isn't the root of its Git repository gets the warning `PLAN_WORKFLOW_NOT_GIT_ROOT`, and a setup with no check gets no workflow and `PLAN_WORKFLOW_EMPTY`. `actionlint` without a workflow file counts as a tool with nothing to check, because it exits with an error there.
  - Nothing ran the generated workflow on GitHub. The consumer case commits a generated project, clones it, and runs the workflow's commands in the clone, then breaks one file for each check and expects its command to fail.
  - The guide is the opt-in tool `agents-md`, at the project root only. It renders from the same scripts, hooks, package graph, and contributed files as the rest of the plan, and adds the project's own `build` and `test` scripts. A change to those scripts is drift until the next `update`. It lists `npm install` instead of `npm ci`, because a fresh setup has no lockfile yet.
  - `agentCommits`, with the flag `--agent-commits`, says when the guide tells agents to commit: `on-request`, the default, or `when-verified`. The subject rule appears only when a `commit-msg` hook checks it.
  - A file Configra doesn't own at that path never raises a conflict, so no flag or decision can replace it. The run lists the guide under `proposals`, a new top-level list in the output document, and at the end of the preview, without the note that Configra manages the file. A generated guide follows the ordinary conflict rules, and once the project retains an edited one, the file is the project's and gets proposals.
- **PHP and Laravel presets.** Decided on 2026-12-15 in step 5.
  - Both presets select only PHP. A Laravel application's JavaScript and CSS are formatted by Prettier, and the project adds the languages when it wants ESLint and Stylelint. The PHP target is the lowest version `require.php` allows, saved on the first run as a WordPress header's is. A nested package reads its own `composer.json`.
  - `init` without `--project` stops with `INIT_PRESET_DETECTED` when `composer.json` requires `laravel/framework`, or when the project has a `composer.json` and no `package.json`, as it does for WordPress. In the nested layout, a directory's manifests choose its preset the same way. A dry run reports the suggestion as `discovery.project`.
  - Pint is the tool `pint`. It works only in the `laravel` preset, which selects it by default in place of PHP_CodeSniffer, because both check style and their rules differ. Another preset that selects it gets `SELECTION_TOOL_PRESET_UNSUPPORTED`. PHPStan is off by default in the preset, as the step's text asks, and loads Larastan when it's selected. It analyzes the tests too, and reports one problem in the skeleton, the placeholder test's `assertTrue(true)`, which the README says.
  - `pint.json` extends `.configra/pint.json`. Pint merges the two with `array_replace_recursive`, so a list in the entry file replaces entries by position, and the README says to add exclusions to Configra's config instead.
  - The preset's own minimum is PHP 8.3, which Laravel 13 and the current Pint need, reported in `prerequisites` and used by the generated workflow. Composer's minimum stays 2.7. The shipped Pint range is `^1.27`, the one Laravel 13's skeleton declares, because a higher one would raise a conflict in every new application. Dependabot therefore raises that set's ranges only when a release falls outside them.
  - The preset's formatting is four spaces and single quotes, which leaves the skeleton's Vite config unchanged. It skips what Laravel writes under `storage/` and `bootstrap/cache/` by path, so a directory named `storage` elsewhere is still checked.
  - YAML is now always indented with two spaces, in `.editorconfig` and in Prettier's config for the community standard, because the four-space presets would otherwise rewrite workflow files. PHP under the community standard is always indented with four in `.editorconfig`.
  - `format` and `format:check` run every selected formatter, one after the other, so a Prettier failure hides Pint's until it's fixed.
- **Removing a package's tooling.** Decided on 2026-12-08 in step 2a. A directory that stops being a nested package loses the files Configra owns under the normal conflict rules. Its entry files, manifests, lockfiles, and installed packages aren't Configra's, so they stay, and `PLAN_PACKAGE_TOOLING_REMOVED` says to delete them. The orphaned entry files stop the root's checks in the single layout until they're deleted, because each tool loads the config nearest to a file. The note names only the entry files that load a removed file, so it never says to delete a `tsconfig.json`, which step 3's type check adds as an entry file or adopts from the project. Deleting an entry file that was never edited would avoid that, but it would change the rule that entry files belong to the project, so it's left for the owner to decide, and `0.1.0` keeps the files until then. The preview doesn't list each directory's changed checks, as step 2a's text asked. `PLAN_PACKAGE_TOOLING_REMOVED` names the tooling that checks the directory afterwards and the settings of its own that stay saved, and the planned changes list the files and scripts the run removes.
- **Retained removals and empty directories.** Decided on 2026-12-08 in step 2a. A conflict over removing an edited file no longer saves its `retain` decision, because the file leaves Configra's ownership in that run and the saved decision made the next run report drift. Since 2026-12-15 a manifest field works the same way. Deleting a file also removes the directories it leaves empty inside a `.configra/` folder.
- **Default WordPress builder.** Decided on 2026-12-08. `@wordpress/scripts` is the default and `@wordpress/build` an opt-in while it's a 0.x release. The next-release plan makes it the default once it reaches 1.0.
- **CI after each step.** Decided on 2026-12-14 in a plan review. A step's box is checked on `npm run check` and `npm run test:vm`, and neither runs on Windows, so the CI result for each pushed step is read before the next step's box is checked. The first case was `d74fd02`, where three staged-routing tests failed on Windows. On 2026-12-15 the cause turned out to be the helper in `tests/hooks.ts`, which compared a path with a Windows short name with a long one, so the generated hooks needed no change.
- **Corrections owed.** Decided on 2026-12-14 in a plan review. Defects that a review finds in landed work go under [Corrections owed](#corrections-owed) with a box each, apart from the steps, so that "the first unchecked box under Progress" stays the step to work on. The ones that don't wait for the owner are cleared before the next step's box is checked.
- **Launch gate candidate.** Decided on 2026-12-14 in a plan review. Step 12 is an ordered procedure around one candidate commit. The quickstart scripts are brought up to date before any gate runs, Devella's agent is told the candidate and names the commit where its stage 6 passed, and the recorded result holds both commits and the tarball's SHA-256. A change to a shipped file afterwards makes a new candidate. Before, the step listed the gates without an order, and the fixture and the quickstart could change after the gates had run.
