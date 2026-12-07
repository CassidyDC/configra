# Release Configra 0.1.0

This is the working plan for publishing the first release. It holds the features added to `0.1.0` before it ships, the release steps and the follow-up work that the archived [rebuild-plan.md](../archive/rebuild-plan.md) left open, and the recurring checks that can still change what `0.1.0` ships. The milestones keep their letters, M and N, so the rebuild plan's decisions still name them. [next-release-plan.md](next-release-plan.md) holds the work that has to wait until `0.1.0` is published.

## Current state

Recorded on 2026-12-08.

- Milestones A to L of the rebuild plan are complete, and every defect in the archived [defects.md](../archive/defects.md) is fixed.
- `refactor` is at `813994e`, with draft PR #1 into `main` open. Nothing is merged, staged, or published.
- The [test and release gates](../archive/rebuild-plan.md#test-and-release-gates) passed on `b6dc1d3`, as the rebuild plan's "Launch gates passed" decision records. `813994e` changed only the plan, and CI and the consumer workflow passed on it too.
- The [features before the release](#features-before-the-release) have not started. Once step 1 lands, the launch gates that passed on `b6dc1d3` no longer cover what `0.1.0` ships, so step 12 runs them again before milestone M.
- The rebuild plan's [decisions](../archive/rebuild-plan.md#decisions) still apply, in particular "Release order", "First publish", "Branch history", and "Release jobs".

## Features before the release

On 2026-12-08 the owner moved the presets, layouts, and integrations from [next-release-plan.md](next-release-plan.md) into `0.1.0`. The archived [refactor-plan.md](../archive/refactor-plan.md) had deferred them from the first release. They come before milestone M, and step 12 runs the launch gates again over the result.

### How to work through the steps

- Work through the steps in order. Steps 1 and 2 come first because Devella's standalone and child-local tooling setups depend on them. Each step builds on the ones before it, such as the package graph that the multi-directory presets reuse, and lands on `refactor` with `npm run check` passing.
- Use the same preview, ownership, and installation flow for every addition. Verify each one in clean consumer fixtures, and add its cases to `npm run test:consumer`, which runs locally only through `npm run test:vm`.
- Presets for other ecosystems still get the root `package.json` for Lefthook and the root scripts, and use EditorConfig and `.gitignore` alongside their own toolchains.
- Add each new tool's ranges to the fixture manifests in `dev/dependency-sets/` and regenerate them with `npm run generate:ranges`. Add representative selections to `examples/` with `npm run examples:update`.
- The rebuild removed the unused `available` tool flag. Reintroduce it with the first tool that ships before its renderer.
- When a step's verification passes, add a dated line under its heading saying so, and record the step in the `0.1.0` section of `CHANGELOG.md` and in `README.md`.

### 1. Add the WordPress plugin and theme presets

Devella's standalone theme and plugin setups need these presets, and the nested layout in step 2 reuses them for its children.

- **WordPress plugin (`wordpress-plugin`).** Check a single plugin as its own project, with the WordPress standards, the PHP tools, and JavaScript and CSS checks scoped to the plugin directory. Read the minimum PHP and WordPress versions from the main plugin file's header.
- **WordPress theme (`wordpress-theme`).** Check a single theme the same way, reading the minimum versions from the `style.css` header.
- Have PHPStan use the WordPress stubs alone. A standalone plugin or theme repository doesn't hold the parent site's other plugins and themes, so scanning them would let PHPStan see them on a developer's machine but not in CI, and the same commit could pass in one and fail in the other. The nested layout in step 2 scans them for children of a site, where they're part of the same checkout.
- Report the minimum Node.js, npm, PHP, Composer, and Git versions in the `configra --version --json` document and its `version.v1.json` schema, so a tool such as Devella can check prerequisites before a target project exists. Nothing has consumed the version 1 document yet, so add them to it without changing its `version`.
- Suggest the matching preset when `init` runs in a directory that holds a plugin header or a theme `style.css`, as it suggests `wordpress-site` today.
- Accept a decision for each conflict from a caller, through a repeatable flag that names a conflict ID and `retain` or `replace`. `--on-conflict` settles every conflict the same way, and the saved decisions hold only `retain`, so a tool that runs Configra with `--json`, such as Devella, can't offer its own conflict prompts.

Verify:

- A plugin and a theme checked on their own, and each inside a site checkout, with the PHP target taken from their headers.
- `configra --version --json` reports the minimum versions, validates against its schema, and keeps `version` 1.
- A `--json` run that passes a decision for each conflict applies a mix of `retain` and `replace`, and saves the retained ones.

### 2. Support nested layouts and npm workspaces

The package graph built here is the base for every multi-directory preset in later steps.

- Add the opt-in `nested` layout, chosen with `--layout <id>` and saved as `layout` in selections. Start with WordPress sites, extend it to other projects, and support existing npm workspaces. Fresh setups keep defaulting to `single`. Let users discover and select packages, override inherited settings, and run checks from the root or an individual package.
- In a nested WordPress site, configure selected plugins and themes as child projects with a path, the `wordpress-plugin` or `wordpress-theme` preset from step 1, and optional settings overrides. Each child inherits applicable site settings and owns its entry files, `.configra/` folder, local tooling, dependencies, and `package.json` scripts, including children whose tools all come from Composer.
- Make each child's checks runnable from the root through the aggregate `lint` script and from the child directory through its own scripts, so they work whether the editor workspace is the site or a single plugin or theme. Add `lint:local` for root-only checks. Have aggregate checks delegate to each child once by path, and route staged checks to each selected child through the shared Git hooks.
- Let `--config` set standards and formatting per package. Children inherit applicable settings from their nearest selected parent. Explicit child standards merge by language, and explicit child tool and UI lists replace the inherited lists. A WordPress site can use WordPress defaults while a selected plugin or theme uses community JavaScript rules.
- Use a package graph to track selected package roots, relationships, workspace membership, and Git boundaries, starting from the list of nested repositories the single layout saves in `.configra/config.json`. Track configuration ownership, check working directories, and installer roots explicitly so a package can own checks in multiple directories while sharing a lockfile with its peers. Exclude selected child directories from parent-local checks.
- Have each child's PHPStan files analyse that child and scan the site's other plugins and themes. The single layout scans the parent plugin and theme directories, so exclude the child's own directory from its scan list. When directories in a single layout declare different minimum PHP or WordPress versions, suggest the nested layout.
- Switching back to the single layout keeps the selections and moves their checks to root tooling. Two children can override standards or tools in ways one root configuration can't hold, so keep each child's overrides saved for a later switch back, apply the site's settings to every child in the single layout, and show in the preview which checks change for each child. Preview removing unchanged owned child tooling under the normal conflict rules.
- Keep a selected single-file package, such as a must-use plugin file, under the site's tooling, so it needs no child manifest.
- Child `.configra/` folders, entry files, and manifests sit inside distributable plugins and themes. Document how to exclude them from release archives, such as with `.distignore`.
- Use paths for independent nested packages and exact registered names for npm workspaces. Validate duplicate names across all registered workspaces, including unselected ones.

Verify:

- Exercise a nested WordPress site, a mixed nested project, and a mixed npm workspace.
- Inheritance, per-package overrides such as a child using community rules, explicit selection and replay, duplicate workspace names, one aggregate visit per selected package, and staged routing.
- Child checks run from both the root and the child directory.
- Safe cleanup when switching layouts or deselecting a directory.
- A round trip from nested to single and back, with two children that use different JavaScript standards, restores each child's overrides.

### 3. Extend the launch languages and commit checks

These additions reuse the existing presets and tools, so they need no new infrastructure.

- **TypeScript.** Offer an opt-in `typecheck` script that runs `tsc --noEmit` using the project's `tsconfig.json`, along with type-aware lint rules. Offer to generate a starter `tsconfig.json` when the project lacks one. Use the existing config when present.
- **SCSS.** Add SCSS as a language choice that reuses CSS standards. Format selected SCSS files with Prettier. Offer SCSS linting as a separate opt-in that adds the necessary Stylelint configuration and dependencies for `.scss` files.
- **Vue.** Add Vue as a UI choice. Cover `.vue` files and support JavaScript and TypeScript script blocks through `eslint-plugin-vue`. Include Vue components in formatting when Prettier is selected.
- **PHP compatibility.** Offer PHPCompatibility, or PHPCompatibilityWP for WordPress projects, checked against the minimum PHP version recorded in saved selections.
- **commitlint.** Offer commitlint as a tool for Conventional Commits in place of the generated `commit-msg` script. Declare `@commitlint/cli` and `@commitlint/config-conventional`, generate `commitlint.config.js` or `.mjs` importing `.configra/commitlint.mjs`, and override its header length limit to 72 characters. Reject commitlint with other commit-message modes.
- **Shorter Lefthook exclusions.** The generated `lefthook.yml` repeats the full exclusion list for every command. Shorten it, such as with YAML anchors, if Lefthook's `extends` merge keeps the result unchanged. The rebuild plan deferred this because it changes every consumer's generated file, and before `0.1.0` there are no consumers.

Verify:

- Vue and SCSS coverage in formatting, linting, and staged checks.
- The `typecheck` opt-in with a generated starter `tsconfig.json` and with an existing one, which it preserves.
- PHP compatibility findings against the recorded minimum PHP version for both the community and WordPress standards.
- The merge, revert, fixup, and squash cases against both commitlint and the generated script.
- `lefthook dump` prints the same merged configuration before and after shortening the exclusions.

### 4. Add repository integrations

These opt-ins apply to every preset.

- **VS Code.** Offer `.vscode/settings.json` and `.vscode/extensions.json` with formatter, linter, and file-association settings and extension recommendations for the selected tools. Merge into existing JSONC files with format-aware edits and own only the keys Configra adds.
- **GitHub Actions.** Offer a `.github/workflows/quality.yml` workflow that runs the generated project checks on pull requests. Offer `actionlint` as a separate option for checking workflow files.
- **Agent instructions.**
  - Offer a root `AGENTS.md` as an opt-in for projects that want to document their development workflow and commit policy.
  - Generate a short `AGENTS.md` with the project layout, each package's working directory from the step 2 package graph where applicable, and commands for setup, linting, formatting, builds, and tests. Include only commands available in the target project. Identify generated files and where to change their inputs when applicable.
  - Document when to commit, which files to stage, and how to write the subject. Offer a commit-after-verification instruction as an explicit project choice, as Configra uses for its own repository. Recommend staging only the task's changes. For plain subjects, recommend a sentence-case imperative without a prefix, such as `Add the contributor guide`. For Conventional Commits, give an example such as `docs: add agent guidance`. With validation off, omit any generated commit-message format rule.
  - Derive commands, package paths, and commit-message guidance from the same resolved settings used to generate scripts and hooks. Keep project-specific coding guidance short, including the target package's JavaScript module conventions where applicable.
  - Include `AGENTS.md` in the normal preview. Preserve an existing unowned file and show any differing proposed guidance for manual adoption. Apply the existing ownership and conflict rules to files Configra generated.

Verify:

- Generated CI runs the same checks as the local scripts, and `actionlint` passes on the generated workflow.
- Opt-ins preserve existing VS Code JSONC settings and comments, and agent guidance.
- Each generated agent commit policy matches the hook configuration.

### 5. Add the PHP and Laravel presets

These reuse the Composer installation and PHP tools that the WordPress presets already use.

- **PHP (`php`).** Use `php -l`, PHP_CodeSniffer with the community standard, and PHPStan, installed through Composer.
- **Laravel (`laravel`).** Use `php -l` for syntax and Laravel Pint for PHP style checks and explicit fixes. Reuse Laravel's existing Vite config for frontend assets. Offer PHPStan with Larastan for opt-in Laravel-aware analysis. [Laravel Pint](https://laravel.com/docs/13.x/pint) · [Laravel Vite](https://laravel.com/docs/13.x/vite) · [Larastan](https://github.com/larastan/larastan)

Verify:

- A standalone PHP package with clean Composer installs on the minimum and latest supported PHP and Composer versions.
- Pint and Larastan in a Laravel fixture, with Laravel's Vite config left unchanged.

### 6. Add the web frontend presets and Vite

- **Standalone web frontend (`web-frontend`).** Configure browser globals and frontend asset checks for JavaScript or TypeScript. Offer React and Vue as UI choices and suggest Vite when the user opts into a build setup. [Vite project templates](https://vite.dev/guide/)
- **Next.js (`nextjs`).** Enable React as part of the preset. Generate an ESLint flat config using `eslint-config-next/core-web-vitals` and add `eslint-config-next/typescript` when TypeScript is selected. Run lint through the ESLint CLI and retain the project's Next.js development and build commands. [Next.js ESLint setup](https://nextjs.org/docs/app/api-reference/config/eslint)
- **Vite.** Offer an opt-in Vite build for standalone web frontends. Step 7 extends it to WordPress themes and plugins.

Verify:

- The Next.js flat config with and without TypeScript, and that the project's Next.js commands stay unchanged.
- A web frontend with React and with Vue, with and without the Vite build.

### 7. Add WordPress builds

- **WordPress builds.** Offer `@wordpress/build` as the default when WordPress build setup is selected and the project meets its layout and WordPress version requirements. Offer `@wordpress/scripts` as a selectable option and as the default for projects that require its Webpack-based block build. Preserve an existing builder selection on update unless the user chooses to switch. Keep standalone Webpack setup available as an independent option. [WordPress build](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-wp-build/) · [WordPress scripts](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-scripts/)
- **WordPress Webpack configuration.** For `@wordpress/scripts`, generate an editable `webpack.config.js` or `webpack.config.mjs` based on the target package's module type. Import the default export from `@wordpress/scripts/config/webpack.config.js` and add the selected project overrides. Preserve upstream block entry discovery, dependency extraction, and asset metadata. Apply each override to its intended config whether WordPress exports one config or separate script and module configs. Pass the generated filename explicitly with `--config` to both `wp-scripts build` and `wp-scripts start`. [Extending the WordPress Webpack config](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-scripts/#extending-the-webpack-config)
- **Vite in WordPress.** Offer Vite for independent frontend assets in WordPress themes and plugins. In a mixed WordPress setup, give Vite its own npm scripts, entry points, and output directory. Use Vite's manifest to enqueue its assets and preserve the WordPress builder's metadata and registration flow. [Vite backend integration](https://vite.dev/guide/backend-integration.html)

Verify:

- Both WordPress builders, including both upstream Webpack config shapes.
- Vite and `wp-scripts` built in both orders in a mixed fixture, with both builders keeping their assets and metadata.

### 8. Add the Python and Django presets

Python needs a new installer path and format-aware TOML edits for `pyproject.toml`, so build both first.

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

Tauri and Wails combine a web frontend from step 6 with a Go or Rust module, routed through the package graph from step 2.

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
  - Exclude Xcode-managed files such as `*.xcodeproj/`, `*.xcworkspace/`, `*.xcassets/**/Contents.json`, `*.xcstrings`, `*.entitlements`, and `Info.plist` from every check, and never generate the Xcode project, `.xcconfig` files, `Info.plist`, or entitlements.
  - Offer an opt-in `xcodebuild -scheme <scheme> build` for full local and CI checks, with the scheme saved in selections, and keep it out of Git hooks.
  - Require macOS and Xcode 16 or later, confirmed with `xcrun --find swift-format`.
  - The macOS targets in `npm run test:vm` use `macos-tahoe-base`, which has no Xcode. Add a macOS target that clones a Cirrus Labs image with Xcode 16 or later, and keep it optional like `macos-quickstart`, because the image is large. [swift-format](https://github.com/swiftlang/swift-format) · [SwiftLint](https://github.com/realm/SwiftLint)

Verify:

- Run the consumer fixtures in the macOS Xcode VM, with and without SwiftLint installed.
- Xcode-managed files stay out of every check, and the `xcodebuild` opt-in stays out of Git hooks.

### 11. Add the opt-in file linters

Each of these is independent, so they can land in any order.

- **TOML.** Offer opt-in Tombi formatting and validation for `.toml` files such as `pyproject.toml`, `Cargo.toml`, and `ruff.toml`. Generate `tombi.toml` for project settings and surface an existing Taplo setup in the preview before switching tools.
- **Spelling.** Offer opt-in CSpell for documentation and source files. Generate `cspell.json` with file scope and a shared project vocabulary.
- **Bash and POSIX shell.** Offer opt-in ShellCheck linting and `shfmt` formatting for shell scripts. Generate `.shellcheckrc` and add shell formatting settings to `.editorconfig`.
- **SQL.** Offer opt-in SQLFluff linting and formatting for `.sql` files. Generate `.sqlfluff` using a dialect the user selects, such as MySQL, PostgreSQL, or SQLite.
- **Dockerfiles.** Offer Hadolint for existing Dockerfiles and generate `.hadolint.yaml` for project-specific rules.
- **PowerShell.** Offer PSScriptAnalyzer for PowerShell scripts and generate `PSScriptAnalyzerSettings.psd1` for project-specific rules.

Verify:

- SQL dialect selection, the project spelling vocabulary, and TOML formatting.
- Shell, Dockerfile, and PowerShell linting with passing and failing inputs.

### 12. Run the launch gates again

The launch gates that passed on `b6dc1d3` don't cover steps 1 to 11.

- Run the [test and release gates](../archive/rebuild-plan.md#test-and-release-gates) over the new presets, layouts, tools, and flags: `npm run check`, `npm run test:vm`, `npm run test:vm -- ubuntu-minimum`, `npm run test:vm -- macos-quickstart`, the macOS Xcode target from step 10, and the CI and consumer workflows on PR #1.
- If the wizard's questions changed, update the README quickstart and `dev/scripts/quickstart-wizard.exp` to match before running `macos-quickstart`.
- Record the result as a dated decision in this plan, as the rebuild plan's "Launch gates passed" decision did. Milestone M follows.

## Milestones

The merge, the steps on npmjs.com, and the GitHub release are the owner's.

1. [ ] **M. First release.** Start after step 12. Set the release date in the `0.1.0` section of `CHANGELOG.md`, the only change to a shipped file after step 12's launch gates. Protect `main` so that the `CI` workflow's jobs are required. Don't require the `Consumer installs` jobs, because their path filter skips most pull requests, which would then wait forever. The release workflow runs them instead. Create the `npm` environment with a required reviewer, so the publish job waits for approval. Mark PR #1 ready for review, then squash-merge it into `main` and wait for CI to pass there. Confirm `@cassidydc/configra` is still available on npm. Create a short-lived stage-only granular token on npmjs.com and store it as the `NPM_STAGE_TOKEN` secret in the `npm` environment. The package can't be selected before it exists, so grant the token access to the `@cassidydc` organization's scope, and check how the token form offers that when creating it. Create a GitHub release tagged `v0.1.0` on `main`, which runs `.github/workflows/release.yml` to test the tarball and stage it with provenance. Check the staged package on npmjs.com, including that it shows provenance, because no first-party source confirms that `npm stage publish --provenance` attaches it with a token. If it doesn't, approve `0.1.0` anyway and say so in the GitHub release's notes, since `CHANGELOG.md` is already in the staged tarball, because trusted publishing, which adds provenance, can only be configured once the package exists. Provenance then starts with the next release. If the staged package is wrong in any other way, run `npm stage reject <stage-id>`, delete the GitHub release and its `v0.1.0` tag, fix the problem through a pull request to `main`, and release again. Otherwise approve `0.1.0` with 2FA, and run `npm view @cassidydc/configra@0.1.0`. Then revoke the token on npmjs.com and remove the `NPM_STAGE_TOKEN` secret from the `npm` environment. Add a trusted publisher limited to staged publishing, for this repository with the workflow file `release.yml` and the environment `npm`, no more than 2 days before the next release, because a configuration that hasn't published within 2 days [expires](https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire).
2. [ ] **N. After the release.** Check the package page on npmjs.com, including how the README's logos render, and run `npx @cassidydc/configra@0.1.0 --version` from the registry. With the owner's confirmation, delete the `refactor` and `dev` branches on GitHub, because this repository doesn't delete merged branches automatically. Move the open [recurring checks](#recurring-checks) into [next-release-plan.md](next-release-plan.md), then move this plan to `dev/docs/plans/archive/`. Fix the relative links between the plans in this file and in [next-release-plan.md](next-release-plan.md), because nothing checks links between files. Point `AGENTS.md` at [next-release-plan.md](next-release-plan.md), and add an Unreleased section to `CHANGELOG.md`. Update the repository's description and topics on GitHub, and add a security policy. Move the stable contract into `docs/`, as the rebuild plan's [Documentation](../archive/rebuild-plan.md#documentation) findings describe.

## Recurring checks

Repeat these checks on the given schedule and record each result here until the item is resolved. If a check calls for a range change before `0.1.0` is published, land it on `refactor` in its own commit, which runs `npm run generate:ranges` and `npm run examples:update`. Land it before step 12 if it can, and otherwise run step 12 again after it.

- [ ] **Monthly: Stylelint 18 support in `@wordpress/stylelint-config`.** Next check on 2026-12-23. Check whether the latest release declares a `stylelint` peer range that includes 18, and the status of [Gutenberg PR #87149](https://github.com/WordPress/gutenberg/pull/87149). When a release supports 18, verify a clean consumer install under normal peer checks, the same results as Stylelint 17 for the default config, and that the `scss` config loads, since 27.2 extends `'./'`, which Stylelint 18 can't resolve. Then move the `wordpress` CSS standard to Stylelint 18, update the shipped dependency fixtures and the README, and close this item.
  - 2026-11-23: 27.2.0 requires `stylelint ^17.14.1`, and PR #87149 is a draft. npm `overrides` installed it cleanly on Stylelint 18 with identical default-config results, but the `scss`, `stylistic`, and `scss-stylistic` configs failed to load.
- [ ] **Monthly: TypeScript 7 in the shipped ranges.** Next check on 2027-01-07. Both dependency sets ship `typescript` `~6.0.3`, and 7.0.2 is the latest release. Check whether `typescript-eslint` supports 7, and what Configra reports in a project that already declares 7. When the tools support it, move the shipped range, regenerate the ranges and the examples, update the README, and close this item.
  - 2026-11-29: `npm outdated` reports 7.0.2 as the latest release. Not tested yet.
  - 2026-12-07: `typescript-eslint` 8.74.0 declares `typescript` `>=4.8.4 <6.1.0`, so neither standard supports 7 yet. In a project that declares `^7.0.2`, Configra raised a conflict for `devDependencies.typescript`. Retaining it, the community setup's `npm install` failed with `ERESOLVE`, and the WordPress setup installed with peer warnings, but ESLint stopped with "typescript-eslint does not support TS 7.0". The conflict message now says so when the project's range is newer than the shipped one. Next check on 2027-01-07.

## Decisions

- **Plan split.** Decided on 2026-12-08. Once milestones A to L were complete, milestones M and N and the open recurring checks moved here, and the rebuild plan and its defect list moved to `dev/docs/plans/archive/` together, ahead of milestone N, which had planned that move after the release.
- **Features in 0.1.0.** Decided on 2026-12-08. The next-release plan's eleven steps moved into this plan as [features before the release](#features-before-the-release), so `0.1.0` ships them and the release waits for them and for step 12's launch gates. Only the work that needs the published package, Devella, or real use stayed in [next-release-plan.md](next-release-plan.md). The owner chose this over building them on a branch for minor releases after `0.1.0`.
