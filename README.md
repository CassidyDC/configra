# Configra

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="dev/assets/logos/iris-diamonds/configra-logo-stacked-dark.svg">
    <img alt="Configra" src="dev/assets/logos/iris-diamonds/configra-logo-stacked.svg" width="280">
  </picture>
</p>

Configra generates editable linting, formatting, and Git hook configuration for Node.js projects, web frontends, Next.js applications, PHP packages, Laravel applications, WordPress sites, plugins, and themes, Python and Django projects, Go, Rust, Tauri, and Wails projects, and macOS apps. The generated checks run on their own, so a project keeps working without Configra installed.

## Quickstart

Configra needs Node.js 24.15 or later and npm 11 or later. Run it in the project you want to set up:

```sh
npx @cassidydc/configra init
```

In a terminal, `init` opens the setup wizard. To set up a project without prompts, pass the selections as flags:

```sh
npx @cassidydc/configra init --project node --languages javascript,typescript --install --install-hooks --yes
```

Preview any run without writing anything with `--dry-run`, as text or as one JSON document with `--json`. The package publishes a JSON Schema for each document: `@cassidydc/configra/schemas/output.v1.json` for `init` and `update`, and `@cassidydc/configra/schemas/version.v1.json` for `configra --version --json`. An unexpected failure still prints one document, with the error `INTERNAL_ERROR` and exit code 1. A dry run given `--install` or `--install-hooks` also checks what those phases need, and reports what would stop them as errors with exit code 1, as the real run would. It starts only programs on your `PATH`, such as Git and npm to read their versions, and none from the project. Run `configra --help` or `configra init --help` for every option. The [examples](https://github.com/CassidyDC/configra/tree/main/examples) show the generated files and JSON plan for representative selections.

## What Configra sets up

- **Presets:** Node.js projects, web frontends, Next.js applications, PHP packages, Laravel applications, WordPress sites, plugins, and themes, Python and Django projects, Go, Rust, Tauri, and Wails projects, and macOS apps, with the WordPress or community coding standards, TypeScript, SCSS, React, and Vue.
- **Tools:** EditorConfig, `.gitignore` rules, a `.gitattributes` line-ending rule, Prettier, markdownlint, ESLint, Stylelint, `php -l`, PHP_CodeSniffer, Laravel Pint, PHPStan, Ruff, Django's system checks, gofmt, rustfmt, and swift-format.
- **Opt-in tools:** a TypeScript type check, SCSS linting, PHP compatibility checks, mypy, go vet, Clippy, SwiftLint, an Xcode build, linters for shell scripts, SQL, Dockerfiles, PowerShell, TOML, and spelling, commitlint, actionlint, VS Code settings, a GitHub Actions workflow, an `AGENTS.md` guide, and builds with Vite, Webpack, `@wordpress/scripts`, or `@wordpress/build`, each set up only when you [select it](#languages-and-opt-in-tools).
- **Scripts:** `lint` runs every read-only check, `lint:fix` applies fixes, and `format:check` and `format` run Prettier, and Pint, Ruff, gofmt, rustfmt, swift-format, shfmt, or Tombi where they're selected. Each tool also gets its own script, such as `lint:js`.
- **Git hooks:** Lefthook checks staged files before each commit, runs PHPStan and the type checks before each push, and checks commit-message subjects.
- **Safe updates:** previews, ownership tracking, and conflict handling, so rerunning Configra never overwrites your changes.

The PHP and WordPress presets and the PHP tools also need PHP 7.4 or later and Composer 2.7 or later. The Laravel preset needs PHP 8.3 or later. The Python tools need uv 0.8 or later, or a virtual environment with Python 3.11 or later and pip. The Go and Rust tools come with [Go](https://go.dev/doc/install) and [Rust](https://rust-lang.org/tools/install), and use whichever version you have. The Swift tools need macOS and Xcode 16 or later, or its Command Line Tools.

The generated checks require the line ending from the formatting settings, LF by default. Git for Windows converts text files to CRLF on checkout unless the repository says otherwise, so Configra adds `* text=auto eol=lf` to `.gitattributes`, or `eol=crlf` with the `crlf` setting, and leaves the file's other lines alone. The rule goes at the top, so your own rules, such as `*.bat text eol=crlf`, still win. With the `crlf` setting, Configra adds rules that keep LF for the files whose tools accept nothing else: Go files, Swift files that swift-format checks, shell scripts that ShellCheck or shfmt checks, and a Laravel application's PHP files. In the nested layout, a package that sets another line ending than the directory around it gets a rule of its own, such as `packages/lib/** eol=crlf`. An existing rule for every file that sets line endings differently raises a conflict. After the rule first applies, files committed with other line endings show as modified until you run `git add --renormalize .` and commit the result.

Each tool gets two files. Configra owns the file in `.configra/`, such as `.configra/eslint.mjs`, and rewrites it when your selections change. Your project owns the tool's usual entry file, such as `eslint.config.js`. Configra creates it once to load its file, and your settings after that line win. Lefthook is the exception: Configra owns `lefthook.yml`, and your settings go in `lefthook-project.yml`, which overrides it. Configra's own JavaScript files always use `.mjs`, so they load under any module type and never move. Entry files use `.js` when `package.json` declares `"type": "module"` and `.mjs` otherwise. If the module type later changes to CommonJS, Configra warns that a `.js` entry file no longer loads and names the file to rename it to. The markdownlint entry file is always `.markdownlint-cli2.mjs`, because markdownlint-cli2 doesn't read a `.js` config.

EditorConfig and Prettier share the formatting settings. Six file types keep their own indentation, whatever the project uses: YAML has two spaces, PHP has four with the community standard, Python, Rust, and Swift have four, and Go has tabs.

## Usage

### Setup wizard

In a terminal, `configra init` with no saved config and no selection flags opens the setup wizard. It suggests a preset, languages, and UI from the project's files, and lets you accept the preset's defaults in one step or customize each choice. For a WordPress site with selected directories, it also asks whether their checks live at the site root or in each directory, which is the [nested layout](#nested-layout). In another project, it asks which of the directories that hold their own manifest, such as `package.json`, should get their own setup. For Python tools, it asks whether uv or pip installs them when the project's files don't say. After the preview, choose an outcome:

- **Generate files** saves `.configra/config.json` and writes the tooling files.
- **Generate and install** also installs the declared dependencies.
- **Save config only** writes just `.configra/config.json`. Run `configra update` later to generate the files.
- **Change an answer** goes back to any earlier question, or back to the preview without changes.

The wizard asks how to settle each conflict and asks separately before activating Git hooks. When Configra can't continue, the wizard says why. If a different answer or outcome would fix the problem, it offers that change. Otherwise it asks you to exit, fix the problem, and run Configra again, and it exits with code 1 without writing anything. A flag value that isn't valid stops it the same way. When a saved directory was deleted or can't be selected anymore, the wizard names it, leaves it out, and keeps the other selections. Canceling, such as with Escape or Ctrl+C, leaves the project untouched and exits with code 130. Open the wizard for an existing setup with `configra update --interactive`.

Runs with selection flags or a saved config skip the wizard. In a terminal, they still show the preview, ask how to settle each conflict, and ask before writing. Pass `--yes` to approve without prompting and `--on-conflict retain` or `replace` to settle every conflict. To settle one conflict, pass `--decision <id>=retain` or `--decision <id>=replace` with its ID from the JSON output, such as `--decision .editorconfig=replace`. Repeat the flag for each conflict. A decision outranks `--on-conflict`, which settles the rest. Outside a terminal and with `--json`, a valid run writes without prompting, and unsettled conflicts exit with code 2.

### Languages and opt-in tools

`--languages` takes `javascript`, `typescript`, `css`, `scss`, `php`, `python`, `go`, `rust`, and `swift`, and `--ui` takes `react` and `vue`. JavaScript and TypeScript share one ESLint installation, and CSS and SCSS share one Stylelint installation, so each pair uses the same coding standard.

A setup keeps its saved tool list when `--languages` adds a language. When the list leaves out one of the new language's default tools, Configra warns with `SELECTION_LANGUAGE_WITHOUT_TOOLS` and names the tools to pass to `--add-tools`.

- **SCSS.** Prettier formats `.scss` files with the rest of the project. Linting them is the opt-in `stylelint-scss` tool.
- **Vue.** ESLint checks `.vue` components with the essential rules of `eslint-plugin-vue` and reads JavaScript and TypeScript script blocks, and Prettier formats the components. Stylelint doesn't read the `<style>` blocks inside them. Vue is set up for the community JavaScript standard only, because the WordPress ESLint rules are written for React.

These tools are set up only when you select them. Add one to the tool list with `--add-tools`, take one out with `--remove-tools`, or select it in the wizard's tool list:

```sh
configra update --languages javascript,typescript --add-tools tsc
```

| Tool                | Needs                        | Sets up                                                                                                                    |
| ------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `tsc`               | `typescript`                 | The `typecheck` script, a starter `tsconfig.json`, and ESLint's type-aware rules.                                          |
| `stylelint-scss`    | `scss`                       | The `lint:scss` script and a staged check, with the standard's SCSS rules.                                                 |
| `php-compatibility` | `php`                        | The `lint:php-compatibility` script and a staged check against the minimum PHP version.                                    |
| `commitlint`        | Lefthook                     | commitlint in the `commit-msg` hook, in place of the generated script.                                                     |
| `pint`              | `php`                        | Laravel Pint in `format` and a staged check, only in the `laravel` preset, which selects it by default.                    |
| `vite`              | `javascript` or `typescript` | A [Vite](#web-frontends-and-nextjs) build, in the `web-frontend`, `wordpress-plugin`, and `wordpress-theme` presets.       |
| `webpack`           | `javascript` or `typescript` | A [Webpack](#web-frontends-and-nextjs) build of its own, in the same presets as `vite`.                                    |
| `wp-scripts`        | `javascript` or `typescript` | A [WordPress build](#wordpress-builds) with `@wordpress/scripts`, in the `wordpress-plugin` and `wordpress-theme` presets. |
| `wp-build`          | `javascript` or `typescript` | A [WordPress build](#wordpress-builds) with `@wordpress/build`, in the `wordpress-plugin` preset.                          |
| `mypy`              | `python`                     | The `lint:mypy` script and a `pre-push` check, with [django-stubs](#python-and-django) in the `django` preset.             |
| `go-vet`            | `go`                         | The `lint:go` script, which runs [`go vet`](#go-and-rust) on the whole module.                                             |
| `clippy`            | `rust`                       | The `lint:rust` script, which runs [Clippy](#go-and-rust) on the whole crate or workspace.                                 |
| `swiftlint`         | `swift`                      | The `lint:swift` script and a staged check with [SwiftLint](#macos-apps).                                                  |
| `xcodebuild`        | `swift`                      | The `lint:xcode` script, which [builds an Xcode scheme](#macos-apps), only in the `macos-app` preset.                      |
| `shellcheck`        |                              | The `lint:shell` script and a staged check of [shell scripts](#file-linters).                                              |
| `shfmt`             |                              | shfmt in `format` and a staged check of [shell scripts](#file-linters).                                                    |
| `sqlfluff`          |                              | The `lint:sql` script and a staged check of [SQL files](#file-linters) in the dialect you select.                          |
| `hadolint`          |                              | The `lint:docker` script and a staged check of [Dockerfiles](#file-linters).                                               |
| `psscriptanalyzer`  |                              | The `lint:powershell` script and a staged check of [PowerShell scripts](#file-linters).                                    |
| `tombi`             |                              | The `lint:toml` script, Tombi in `format`, and staged checks of [TOML files](#file-linters).                               |
| `cspell`            |                              | The `lint:spelling` script and a staged [spelling check](#file-linters).                                                   |
| `actionlint`        |                              | Checks of the GitHub Actions workflow files.                                                                               |
| `vscode`            |                              | Editor settings and extension recommendations in `.vscode/`.                                                               |
| `github-actions`    |                              | A workflow in `.github/workflows/quality.yml` that runs the checks on pull requests.                                       |
| `agents-md`         |                              | A guide to the project's commands and commit policy in `AGENTS.md`.                                                        |

- **Type check.** `typecheck` runs `tsc --noEmit` with the project's `tsconfig.json`, as part of `lint` and in the `pre-push` hook. When the project has no `tsconfig.json`, Configra creates a starter one with strict checks, and the file is the project's from then on. The starter resolves modules as Node.js does, or as a bundler does in a WordPress preset or with a UI framework. The starter names no type packages, so add the ones the project needs, such as `@types/node`. An existing `tsconfig.json` is used as it is, so it must cover the files to check: `tsc --noEmit` checks nothing in one that only lists `references`. With the community standard, ESLint also runs the typescript-eslint rules that read type information, and reports a TypeScript file that the `tsconfig.json` leaves out. With Vue, the script runs `vue-tsc --noEmit`, which also checks the components, and ESLint leaves the type-aware rules off, because TypeScript alone can't read a component that a TypeScript file imports. `tsc` stops with `TS18003` until the project has a TypeScript file. The WordPress standard gets the script without the type-aware rules, because `@wordpress/eslint-plugin` bundles its own TypeScript parser.
- **SCSS linting.** The community standard uses `stylelint-config-standard-scss`, and the WordPress standard uses the SCSS config of `@wordpress/stylelint-config`. The rules apply to `.scss` files only, with or without the `stylelint` tool, which lints CSS.
- **PHP compatibility.** PHP_CodeSniffer checks the code against the minimum PHP version in the saved selections, `php.targetVersion`, which a WordPress plugin's or theme's header sets, and reports what that version can't run. The WordPress PHP standard uses PHPCompatibilityWP, which leaves out what WordPress polyfills, and the community standard uses PHPCompatibility. Add your own exclusions to `php-compatibility.xml.dist`. See [PHP compatibility releases](#php-compatibility-releases) for what each standard's release covers.
- **commitlint.** commitlint checks each commit message as a Conventional Commit with `@commitlint/config-conventional`, and limits the header to 72 characters, as the generated script does. Add your own rules to `commitlint.config.js`. It needs `--commit-messages conventional`, which a new setup that selects it gets by default, and only the project root sets it up.
- **VS Code.** `.vscode/settings.json` has Prettier format the project's files on save, points PHP at PHP_CodeSniffer's fixer, Python at Ruff, and Go, Rust, Swift, shell scripts, and TOML at the extensions of their own formatters, and leaves CSS problems to Stylelint, for the tools you selected. `.vscode/extensions.json` recommends their extensions. Both files stay yours: Configra owns only the keys and recommendations it adds, keeps your comments and layout, asks before it changes a setting you already have, and doesn't recommend an extension listed under `unwantedRecommendations`. Only the project root sets it up, also for a nested layout, where VS Code's PHP extensions look for the tools at the root, so they're recommended only when the root has them.
- **GitHub Actions.** `.github/workflows/quality.yml` runs `lint` and `format:check` on each pull request, and each build you selected. It installs the packages your lockfiles record, in the project and in each nested directory, so commit `package-lock.json`, `composer.lock`, and `uv.lock`, or the install fails. With a package manager other than npm, write your own workflow that runs the generated scripts, because this one runs `npm ci`. For pip, it creates the virtual environment and installs the requirements files. For Go and Rust, it installs [what the checks need](#go-and-rust). It runs on Ubuntu, or on macOS when a [Swift tool](#macos-apps) is selected. It uses the Node.js minimum from `engines.node`, and PHP at the saved `php.targetVersion` when a PHP check is selected, or the highest among the nested directories, and raises either one to the minimum the checks need. When `composer.lock` was resolved on a newer PHP than the workflow's, set `config.platform.php` in `composer.json` to the target version. Each action is pinned to a commit, and `configra update` moves the pins to the ones the installed release ships. Configra owns the file, so put your own jobs in another workflow. GitHub reads workflows only from the root of a repository, so run Configra there.
- **actionlint.** `lint:actions` and the `pre-commit` hook check the workflow files with [actionlint](https://github.com/rhysd/actionlint). npm doesn't provide it, so each developer [installs it](https://github.com/rhysd/actionlint/blob/main/docs/install.md), such as with `brew install actionlint`, and the check fails without it. It needs a Git repository and at least one workflow file. The generated workflow installs a pinned version with Go. When ShellCheck is installed too, as it is on GitHub's runners, actionlint also checks the scripts inside the workflows with it.
- **AGENTS.md.** The root `AGENTS.md` gives coding agents the project's layout, the commands that exist in it and in each nested directory, which files are generated, and the commit policy the hooks check. With `--agent-commits when-verified`, it tells agents to commit each completed task once the checks pass. Otherwise it tells them to commit only when asked. Configra never replaces an `AGENTS.md` it didn't create, whatever `--on-conflict` or `--decision` says. It shows the guide it would have written under `proposals` in the JSON output and at the end of the preview, so you can copy what you want. To take over a generated one, edit it and retain your version.

### WordPress sites

`configra init --project wordpress-site` sets up root tooling for a site that checks only the plugin and theme directories you select. WordPress core, unselected plugins and themes, and other third-party code stay out of every check.

```sh
configra init --project wordpress-site --package wp-content/plugins/example --package wp-content/themes/example
```

- Configra treats the target as a full site when it contains `wp-includes/` or `wp-config.php`, and as a `wp-content` directory when it has `plugins/` or `themes/` at the root. The wizard suggests the directories it finds and asks where they are when the layout is unclear. Select a single-file must-use plugin by its file path. Package paths go into the generated globs and scripts as written, so each one may hold only letters, digits, spaces, `.`, `_`, and `-`, and Configra saves it the way the filesystem spells it.
- The PHP tools check only selected plugins and themes, and the JavaScript, CSS, and Markdown checks only selected directories. Without a selection, the other checks cover only the site's own root files. A tool with nothing to check stays in the saved tool list but isn't set up, and Configra warns with `SELECTION_TOOL_NOTHING_TO_CHECK`. The next run that gives it something to check, such as one that selects the site's first plugin, sets it up. A tool passed with `--tools` that has nothing to check is an error.
- A plugin or theme that is a symbolic link, such as a repository linked into `wp-content/plugins/`, stays out of the checks, because Configra doesn't follow links out of the project. Run Configra in the linked repository instead. A dry run lists the links it skipped under `discovery.wordpress.links`.
- `php -l` runs through `.configra/scripts/php-lint.mjs`, which checks many files per run on PHP 8.3 and later and one file at a time on earlier versions, which otherwise check only the first file. `php -l` checks syntax for the PHP version that runs it, not for the site's minimum version. PHPStan's target version and the WordPress Coding Standards minimum narrow that gap, and the opt-in [PHP compatibility check](#languages-and-opt-in-tools) reports code the minimum version can't run.
- PHP_CodeSniffer and PHPStan run through `.configra/scripts/php-tool.mjs`, which runs Composer's `vendor/bin` scripts with `php` so they work the same way on Windows. PHPStan runs in the `pre-push` hook and in `lint`, and analyses the working tree, so uncommitted changes can affect the result. When the project uses `phpstan/extension-installer`, Configra leaves the PHPStan extensions that it loads to it.
- `lint:fix` runs `phpcbf`, whose exit codes depend on the PHP_CodeSniffer major version. The WordPress standard uses PHP_CodeSniffer 3, where `lint:fix` passes once `phpcbf` has fixed what it can, even if problems it can't fix remain. The community standard uses PHP_CodeSniffer 4, where `lint:fix` fails while any problem remains, as it does for ESLint and Stylelint. Run `lint` to see what's left either way.
- Configra reads `Requires PHP`, `Requires at least`, and `Text Domain` from each selected plugin and theme, suggests a prefix from its directory name, and saves the results in `.configra/config.json`, where you can change them. PHPStan targets the lowest declared PHP version and scans the plugins and themes in whichever content directories exist when it runs, so it can resolve their functions and classes without reporting on them. A generated `.configra/phpstan-scan.php` lists those directories, so the committed files are the same on every checkout. List a directory PHPStan shouldn't scan in `php.scanDirectories.remove`.
- Composer runs with `--no-scripts`. With an existing `composer.lock`, Configra updates only the packages it manages with `--minimal-changes`, so unrelated locked versions stay put. The WordPress standard needs Composer to allow `dealerdirect/phpcodesniffer-composer-installer`. Configra adds that entry to `config.allow-plugins`, keeps an existing denial, and checks that PHP_CodeSniffer lists the standard after installing. The Composer update that removes the plugin runs with `--no-plugins`, because Composer 2.7 refuses to run while a locked plugin isn't allowed.
- Configra follows `config.vendor-dir` and `config.bin-dir` in `composer.json` in every generated file, ignores the vendor directory at the root in `.gitignore`, and skips it in every check. Both directories must be inside the project.

### Web frontends and Next.js

`configra init --project web-frontend` sets up a site or single-page app that runs in the browser, and `--project nextjs` sets up a Next.js application:

```sh
configra init --project web-frontend --ui react --add-tools vite
configra init --project nextjs --languages typescript
```

- `init` without `--project` stops and names the `nextjs` preset when `package.json` depends on `next`, and the `web-frontend` preset when it depends on `vite` and the project has an `index.html` at its root. The wizard starts on that preset.
- **Web frontend.** ESLint checks JavaScript and TypeScript with the browser's global variables, and Stylelint checks CSS. Choose React or Vue with `--ui`.
- **Vite.** The opt-in `vite` tool installs [Vite](https://vite.dev/) and the plugin of each selected UI framework, and adds the `dev`, `build`, and `preview` scripts. `vite.config.js` merges your settings into `.configra/vite.mjs`. Configra writes no application code, so the build needs an `index.html` of yours, and React or Vue among your own dependencies. With SCSS, Configra also installs `sass-embedded`, which Vite compiles it with. A starter `tsconfig.json` that Configra creates with Vite selected includes Vite's types. Add `"types": ["vite/client"]` to one that exists already. A project that has a Vite setup of its own doesn't need the tool.
- **Webpack.** The opt-in `webpack` tool is the alternative to Vite. `build` bundles `src/index` into `dist/`, and `start` rebuilds when a file changes. `.configra/webpack.mjs` compiles JavaScript, TypeScript, and JSX with esbuild and loads CSS, SCSS, and Vue components for the languages and UI frameworks you selected, and `webpack.config.js` merges your settings into it. Vite and Webpack write the same files, so select one of them.
- **Next.js.** ESLint uses Next.js's own config, [`eslint-config-next`](https://nextjs.org/docs/app/api-reference/config/eslint), in place of Configra's community rules: `core-web-vitals`, and `typescript` when TypeScript is selected. It runs through the ESLint CLI. The type-aware rules that the `tsc` tool turns on elsewhere stay off. The project's `dev`, `build`, and `start` scripts stay as they are, and the checks skip `.next/` and `next-env.d.ts`. Keep `eslint-config-next` on the same version as `next`. npm prints [peer warnings](#npm-peer-warnings-with-the-wordpress-and-nextjs-eslint-setups) when it installs the config.

### PHP packages and Laravel applications

`configra init --project php` sets up a PHP project or Composer package, and `--project laravel` sets up a Laravel application:

```sh
configra init --project php
configra init --project laravel --add-tools phpstan
```

- `init` without `--project` stops and names the `laravel` preset when `composer.json` requires `laravel/framework`, and the `php` preset when the project has a `composer.json` and no `package.json`. The wizard starts on that preset.
- The checks run against the lowest PHP version that `require.php` in `composer.json` allows. Configra saves it as `php.targetVersion` on the first run, so change it there when the requirement changes.
- The generated checks run through npm scripts, so Configra adds a `package.json` to a PHP package that has none.
- **PHP.** PHP_CodeSniffer checks the community standard, PSR-12, and PHPStan runs at level 5. Files are indented with four spaces, as PSR-12 asks.
- **Laravel.** [Laravel Pint](https://laravel.com/docs/pint) checks and formats PHP with Laravel's own style, in `format:check`, `format`, and a staged check, in place of PHP_CodeSniffer. Prettier formats the other files with four spaces and single quotes, as a new Laravel application does. The checks also skip `storage/app/`, `storage/framework/`, `storage/logs/`, `bootstrap/cache/`, and the files that Laravel IDE Helper generates. Configra leaves the Vite config and the `build` script alone.
- **PHPStan in Laravel.** Add the `phpstan` tool to analyze the application with [Larastan](https://github.com/larastan/larastan), which teaches PHPStan Laravel's facades, models, and container. It reads the whole application, including its tests, and reports the placeholder `tests/Unit/ExampleTest.php` of a new one until you replace that test.
- **Pint's own settings.** `pint.json` extends `.configra/pint.json`, and your settings there win. Pint merges lists by position, so an `exclude` list in `pint.json` replaces Configra's first entries instead of adding to them. Add exclusions to `.configra/config.json` instead, which applies them to every check.

### Python and Django

`configra init --project python` sets up a Python application or package, and `--project django` sets up a Django project:

```sh
configra init --project python --install
configra init --project django --python-installer pip --python-environment env --add-tools mypy
```

- `init` without `--project` stops and names the `django` preset when the project has a `manage.py` that names Django settings, and the `python` preset when it has a `pyproject.toml`, `setup.py`, or `Pipfile` and no `package.json` or `composer.json`. The wizard starts on that preset.
- The generated checks run through npm scripts and Lefthook, so Configra adds a `package.json` to a Python project that has none. `.configra/scripts/python-tool.mjs` runs each tool with the interpreter of the project's virtual environment, so you don't have to activate it. It looks for `.venv` and `venv` in the project and the directories above it, up to the repository's root, and then for the activated environment.
- **Ruff.** [Ruff](https://docs.astral.sh/ruff/) lints Python with its default rules and sorted imports, and formats it, in `lint`, `format:check`, and a staged check. `.configra/ruff.toml` holds the shared settings, with 88 characters to a line. Your own configuration extends it, and your settings there win. That's `[tool.ruff]` in `pyproject.toml` or the `.ruff.toml` or `ruff.toml` the project has, and otherwise a new `ruff.toml`. An `exclude` of yours replaces Configra's list, so use `extend-exclude`, or add exclusions to `.configra/config.json`, which applies them to every check.
- **mypy.** The opt-in `mypy` tool type-checks the whole project in `lint` and in the `pre-push` hook. It uses the mypy configuration the project has, in `mypy.ini`, `.mypy.ini`, `pyproject.toml`, or `setup.cfg`. Without one, Configra creates a starter `mypy.ini` that is the project's from then on. mypy needs Python 3.10 or later, and django-stubs needs 3.11.
- **Django.** `lint:django` runs `manage.py check` with the settings that `manage.py` names, in `lint` and in the `pre-push` hook. It imports your settings and apps, so they have to load wherever the checks run, including the generated workflow. `manage.py` can be at the project root or one directory below it. With `mypy`, Configra also installs [django-stubs](https://github.com/typeddjango/django-stubs) and loads its plugin in the starter `mypy.ini`. Add both to a mypy configuration of your own.
- **uv.** Configra uses [uv](https://docs.astral.sh/uv/) when the project has a `uv.lock` or a `[tool.uv]` table, and for a new project. It declares the tools in the `dev` group of `[dependency-groups]` in `pyproject.toml`, and adds a minimal `[project]` table when there is none, because uv can't lock without one. `--install` runs `uv sync --inexact --no-install-project`, which updates `uv.lock` and `.venv`, leaves other packages installed, and doesn't build your project. Run `uv sync` yourself to install the project too.
- **pip.** With `--python-installer pip`, Configra declares the tools in the development requirements file the project has, such as `requirements-dev.txt` or `requirements/dev.in`, or creates `requirements-dev.txt`. `--install` installs `requirements.txt` and that file with the pip of a virtual environment that already exists, and never creates one. Name one other than `.venv` or `venv` with `--python-environment`. If you compile a `.in` file, such as with pip-tools, compile and install it yourself. Configra never uninstalls a package from a virtual environment, so a tool you remove stays there until you uninstall it.
- **Other setups.** When the project's files point to neither, such as with Poetry or only a `requirements.txt`, Configra writes the tools' configuration, declares nothing, and warns with `PLAN_PYTHON_INSTALLER_UNSELECTED`. Choose an installer with `--python-installer`, or add the packages to your own development dependencies. Until one is chosen, `--install` stops before it writes anything.
- A tool the project already declares stays as it is, whatever its version. One declared only in a group or extra that a development setup leaves out joins the `dev` group by name, without a range, so the version you set there decides. Configra owns only the requirements it adds, keeps the rest of `pyproject.toml` with its comments and order, and stops with `PLAN_SETTINGS_INVALID` when the file's layout has no place for a change, such as an inline table.

### Go and Rust

`configra init --project go` sets up a Go module, and `--project rust` sets up a Rust crate or Cargo workspace:

```sh
configra init --project go --add-tools go-vet
configra init --project rust --add-tools clippy
```

- `init` without `--project` stops and names the `go` preset when the project has a `go.mod`, and the `rust` preset when it has a `Cargo.toml`, with no other language's manifest beside it. The wizard starts on that preset.
- The generated checks run through npm scripts and Lefthook, so Configra adds a `package.json` to a project that has none. gofmt, `go vet`, rustfmt, and Clippy come with Go and Rust, so Configra lists them under `prerequisites` and never installs them.
- **gofmt.** `format:check`, `format`, and a staged check run gofmt on every Go file that the exclusions don't skip. They also leave out `testdata/` and the files and directories whose names start with `.` or `_`, as Go does.
- **go vet.** The opt-in `go-vet` tool runs `go vet ./...` in `lint`. It compiles the module and downloads its dependencies, so it isn't in a Git hook. It needs a `go.mod` and at least one package.
- **rustfmt.** `format:check`, `format`, and a commit with staged `.rs` files run `cargo fmt --all` on every crate of the workspace. Put settings in the project's `rustfmt.toml`. rustfmt follows the crates' modules, so it doesn't read Configra's exclusions, and the hook checks all the code, not only the staged files.
- **Clippy.** The opt-in `clippy` tool runs `cargo clippy --workspace --all-targets` in `lint` and fails on warnings. It compiles the workspace, so it isn't in a Git hook either. Set lint levels under `[lints.clippy]` in `Cargo.toml`.
- The checks skip `target/` in a project with Rust, and Configra ignores it in `.gitignore`. In the generated workflow, `setup-go` installs the Go version that `go.mod` names, and `rustup` adds rustfmt and Clippy to the runner's toolchain or to the one that `rust-toolchain.toml` names.

### Tauri and Wails apps

`configra init --project tauri` and `--project wails` set up a desktop app that combines a web frontend with Rust or Go code:

```sh
configra init --project tauri --languages typescript,css,rust --ui react --add-tools clippy
configra init --project wails --add-tools go-vet
```

- `init` without `--project` stops and names the `tauri` preset when `src-tauri/` holds a Tauri configuration, and the `wails` preset when the project has a `wails.json` or a `go.mod` that requires Wails. The wizard starts on that preset.
- **Tauri.** The frontend's checks and the saved settings are at the root, as in the `web-frontend` preset, and Cargo runs in `src-tauri/`, so it reads the `.cargo/config.toml` and `rust-toolchain.toml` there. The checks skip `src-tauri/gen/`, and the `frontendDist` directory when `tauri.conf.json` has a `beforeBuildCommand` that fills it.
- **Wails.** The Go module is at the root, and the frontend has its own `package.json`, so Configra uses the [nested layout](#nested-layout) and selects the frontend directory as a `web-frontend` package with the languages and UI framework its files use. Its checks skip the bindings that Wails generates, in `frontend/wailsjs/` for version 2 and `frontend/bindings/` for version 3. Configra follows `frontend:dir` and `wailsjsdir` in `wails.json`. Pass `--layout single` to check everything from the root instead.
- Configra leaves each app's build commands, Vite config, and framework configuration alone, and adds no build of its own to a new setup.
- `go vet` fails when a directory that the code embeds is missing, so build the frontend once before you run it in a fresh checkout. In the generated workflow, Configra installs the Linux libraries that the app compiles against and puts an empty page where the Wails frontend's build goes.

### macOS apps

`configra init --project macos-app` sets up a native Swift app in an Xcode project:

```sh
configra init --project macos-app --add-tools swiftlint,xcodebuild --xcode-scheme "My App"
```

- `init` without `--project` stops and names the preset when an Xcode project at the root builds for macOS. The wizard starts on that preset.
- The generated checks run through npm scripts and Lefthook, so Configra adds a `package.json` to a project that has none. The Swift tools need macOS, and Configra installs none of them.
- **swift-format.** `format:check` and a staged check run Apple's [swift-format](https://github.com/swiftlang/swift-format), which comes with Xcode 16 and later and its Command Line Tools, and fail for everything it reports. `format` rewrites the files. A few of its rules, such as the ones for names, report problems that only you can fix. `.swift-format` is yours: Configra owns only its `version`, `lineLength`, and `indentation` keys, with 100 characters to a line and Xcode's four spaces, and you add the rest.
- **SwiftLint.** The opt-in `swiftlint` tool runs [SwiftLint](https://github.com/realm/SwiftLint) in `lint`, `lint:fix`, and a staged check, and fails on warnings. Install it yourself, such as with `brew install swiftlint`. It needs Xcode itself, not only the Command Line Tools. `.swiftlint.yml` loads `.configra/swiftlint.yml`, which turns off the rules swift-format covers and the one for TODO comments. Add your own settings to `.swiftlint.yml`.
- **Xcode build.** The opt-in `xcodebuild` tool builds a scheme for macOS in `lint`, so the checks report code that doesn't compile. It needs Xcode itself, takes as long as a build in Xcode, and isn't in a Git hook. It builds without code signing, so it needs no certificate in CI. Configra selects the only scheme the project shares, or the one you name with `--xcode-scheme`, and saves it as `xcode.scheme` in `.configra/config.json`. Share the scheme in Xcode, under **Product > Scheme > Manage Schemes**, so every checkout has it.
- Every check skips the files Xcode writes itself: `*.xcodeproj/`, `*.xcworkspace/`, `*.xcassets/`, `*.xcstrings`, `*.entitlements`, and `Info.plist`, along with `.build/` and `DerivedData/`. Configra never creates or changes them. It ignores Xcode's personal state and builds in `.gitignore` and leaves `Package.resolved` tracked.

### File linters

Seven opt-in tools check files that projects of any kind have. They're available in every preset except `wordpress-site`, whose checks cover only the selected directories. In its nested layout, select them for a directory under `overrides`.

```sh
configra update --add-tools shellcheck,shfmt,tombi,cspell
configra update --add-tools sqlfluff --sql-dialect postgres
```

Tombi and CSpell install through npm. Install the others yourself, or the checks that use them fail:

| Tool               | Checks                                                                    | Install, such as                                                                      | Your settings                   |
| ------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------- |
| `shellcheck`       | `*.sh` and `*.bash`                                                       | `brew install shellcheck`                                                             | `.shellcheckrc`                 |
| `shfmt`            | `*.sh` and `*.bash`                                                       | `brew install shfmt`                                                                  | `.editorconfig`                 |
| `sqlfluff`         | `*.sql`                                                                   | `uv tool install sqlfluff`                                                            | `.sqlfluff`                     |
| `hadolint`         | `Dockerfile`, `Containerfile`, and names such as `Dockerfile.dev`         | `brew install hadolint`                                                               | `.hadolint.yaml`                |
| `psscriptanalyzer` | `*.ps1`, `*.psm1`, and `*.psd1`                                           | PowerShell 7, then `Install-Module PSScriptAnalyzer -Scope CurrentUser` in PowerShell | `PSScriptAnalyzerSettings.psd1` |
| `tombi`            | `*.toml`                                                                  |                                                                                       | `tombi.toml`                    |
| `cspell`           | `*.md`, `*.mdx`, and the source files of the selected languages and tools |                                                                                       | `cspell.json`                   |

- Each settings file is yours from the start, except `.editorconfig`, and Configra keeps one that the project already has. `tombi.toml` and `cspell.json` load the file Configra owns in `.configra/`, as other tools' entry files do.
- **Shell scripts.** ShellCheck fails on every finding and follows the files a script sources. shfmt formats with the project's indentation, and with the indented `case` branches and leading `&&` and `|` of Google's shell style, which `.editorconfig` holds. Scripts without an extension aren't checked.
- **SQL.** `lint:sql` runs `sqlfluff lint`, which checks the layout too, and `lint:fix` runs `sqlfluff fix`. Select the dialect with `--sql-dialect` or in the wizard. Configra takes it from a `.sqlfluff` that already names one and saves it as `sql.dialect` in `.configra/config.json`. The scripts pass the saved dialect to SQLFluff, so it applies whatever `.sqlfluff` says. The starter file reads plain SQL, so set its `templater` for Jinja or dbt.
- **PowerShell.** The check fails on warnings, errors, and scripts that don't parse. `lint:fix` applies the corrections PSScriptAnalyzer has.
- **TOML.** `format` sorts the keys of files with a published schema, such as `pyproject.toml` and `Cargo.toml`, as their schema says, and `lint:toml` validates them. Tombi downloads the schemas and caches them, and validates nothing it can't download. When the project has a Taplo configuration, the preview says so, and Configra leaves it alone.
- **Spelling.** Put the project's own words in `project-words.txt`, one to a line. CSpell checks American English until you set another `language` in `cspell.json`, such as `en-GB`, and skips what `.gitignore` matches.

### WordPress plugins and themes

`configra init --project wordpress-plugin` and `--project wordpress-theme` set up a plugin or theme that is its own repository, with the tooling at its root:

```sh
configra init --project wordpress-plugin
```

- Configra treats the target as a plugin when a PHP file at its root has a `Plugin Name` header, and as a theme when its `style.css` has a `Theme Name` header, unless the target is a site. `init` without `--project` then stops and names the preset, and the wizard starts on it.
- The checks cover the whole project with the WordPress coding standards for JavaScript, CSS, and PHP, and skip the same directories as in a Node.js project.
- Configra reads `Requires PHP`, `Requires at least`, and `Text Domain` from the plugin's main file or the theme's `style.css`, and suggests a prefix from the project directory's name. It saves the text domain and prefix in `.configra/config.json` under `wordpress.packages` with the path `.`, so a checkout in a directory with another name generates the same files.
- PHPStan reads WordPress's functions and classes from the WordPress stubs alone, because the repository doesn't hold the rest of a site. To resolve another plugin's functions, add its stubs or a `scanDirectories` entry to `phpstan.neon.dist`.
- A plugin or theme that is its own Git repository inside a site checkout is set up the same way: run Configra in its directory. The site's setup can't select it with `--package`, so the site's checks report nothing about it. The site's PHPStan still scans it for functions and classes with the other plugins and themes, so the code that uses them resolves. List it in `php.scanDirectories.remove` to leave it out. The plugin's or theme's own setup reads nothing outside its directory.

### WordPress builds

Three opt-in tools build the JavaScript and CSS of a plugin or theme. Configra adds none of them by default:

```sh
configra init --project wordpress-plugin --add-tools wp-scripts
configra update --add-tools vite
```

- **`wp-scripts`.** The default choice for blocks and scripts. `build` and `start` run [`@wordpress/scripts`](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-scripts/) with your `webpack.config.js`, or `webpack.config.mjs` when `package.json` doesn't declare `"type": "module"`. The config starts from WordPress's own, so block entry points in `src/`, dependency extraction, and the `.asset.php` files work as usual, and the output goes to `build/`. Put settings for the scripts under `scripts`. Put settings for script modules, which WordPress builds in a second config with `npm run build -- --experimental-modules`, under `modules`. Entry points you add join the ones WordPress finds. WordPress loads its own copies of the `@wordpress/*` packages you import, but its ESLint rules ask you to declare them in `package.json` all the same.
- **`wp-build`.** [`@wordpress/build`](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-wp-build/) builds a plugin whose code is split into packages, and generates the PHP that registers them. It's still a 0.x release. It needs `wpPlugin.name` in `package.json`, at least one `packages/<name>/package.json`, and WordPress 6.5 or later in the plugin's `Requires at least` header. Configra saves that version as `wordpress.minimumVersion` in `.configra/config.json` on the first run, so change it there when the header changes. Until the project meets all three, Configra doesn't set the tool up and says why. Load `build/build.php` from the plugin's main file.
- **`webpack`.** [Webpack on its own](#web-frontends-and-nextjs), without a WordPress builder. It doesn't extract WordPress dependencies or write asset files.
- **`vite`.** Frontend assets that are separate from your blocks. Vite gets its own scripts, `vite:build` and `vite:watch`, the entry point `frontend/main.js`, which you can change in `vite.config.js`, and the output directory `dist/`, so it works beside `wp-scripts` or `wp-build`. Configra creates `vite-assets.php` when it's missing, and the file is yours from then on. If you don't use it, leave it in place, because the next run creates a deleted one again. Load it from the plugin's main file or the theme's `functions.php`, and it enqueues every entry point in Vite's manifest, with its styles, on the frontend. It uses script modules, which need WordPress 6.5 or later, and Configra warns when the plugin or theme supports an older version.

An update keeps the builder you selected. To switch, remove one and add the other in the same run, such as with `--remove-tools wp-scripts --add-tools wp-build`. `wp-scripts`, `wp-build`, and `webpack` write the same files or scripts, so only one can be selected. `webpack.config.js` is yours, so switching between `wp-scripts` and `webpack` leaves it as it is: delete it first, and Configra creates the one the new builder needs. `wp-scripts` and `wp-build` compile React and not Vue, so use Vite or Webpack for Vue components.

In a site, the builds belong to a plugin or theme, so select them for its directory under `overrides` in the [nested layout](#nested-layout).

### Nested layout

`--layout nested` sets up each selected directory as a project of its own, in any preset. The default `single` layout checks everything from the root with one set of settings: a site's selected plugins and themes, or the whole of any other project.

```sh
configra init --project wordpress-site --layout nested --package wp-content/plugins/example --package wp-content/themes/example
configra init --project node --layout nested --package apps/web --package services/billing
```

- Each selected directory gets its own `.configra/` folder, entry files, `package.json` scripts, and, for the PHP and Python tools, its own package declarations. Its checks run from its own directory, so an editor opened on the directory alone finds its configuration. The root keeps the saved selections, the ownership state, `lefthook.yml`, and `.gitattributes` for every directory, so always run Configra from the root.
- Select a directory by its path from the root. A selected directory can sit inside another one, such as `packages/api/tools/gen` inside `packages/api`. It then belongs to that directory in every way the others belong to the root. In a project that isn't a site, the wizard offers the directories that hold a `package.json`, `composer.json`, `pyproject.toml`, `setup.py`, `manage.py`, `go.mod`, or `Cargo.toml` of their own, or an Xcode project, and a dry run lists them under `discovery.packages`.
- A directory inherits the languages, UI frameworks, standards, tools, formatting, and exclusions of the directory around it, or of the root. A plugin or theme of a site gets the `wordpress-plugin` or `wordpress-theme` preset. In another project, a directory with a plugin or theme header gets that preset, one whose files match the `tauri`, `wails`, `macos-app`, `laravel`, `nextjs`, `web-frontend`, or `django` preset gets that one, and one with only a `composer.json`, a `package.json`, a Python project file, a `go.mod`, or a `Cargo.toml` gets `php`, `node`, `python`, `go`, or `rust`. A directory whose preset differs from the project's starts from that preset's defaults. Any other directory gets the project's preset. Configra saves each directory's preset as `project` under `overrides`.
- Change one directory's settings under `overrides` in `.configra/config.json`, keyed by its path. `standards` and `formatting` merge with the inherited values. `languages`, `ui`, and `tools` replace the inherited lists, and a language the directory adds brings its default tools. `php.targetVersion`, `php.phpstanLevel`, `python.installer`, `python.environment`, `xcode.scheme`, and `wordpress.minimumVersion` replace the inherited or detected values. A directory's own files decide its Python installer first, and then the directory around it does, whose virtual environment it shares when it has none. A Node.js project can give one directory TypeScript and React and another PHP:

  ```json
  {
    "project": "node",
    "layout": "nested",
    "packages": ["apps/web", "services/billing"],
    "overrides": {
      "apps/web": { "languages": ["typescript", "css"], "ui": ["react"] },
      "services/billing": { "languages": ["php"], "php": { "targetVersion": "8.3" } }
    }
  }
  ```

- At the root, `lint`, `lint:fix`, `format:check`, and `format` run the root's own checks and then the script of the same name in each directory directly inside it, once, through `npm --prefix`. A directory that holds selected directories does the same for them, so each one is visited once. `lint:local` runs only the checks of the directory it's in. In a site, the root's own checks cover the root files and any selected single file, such as a must-use plugin. In another project, they cover everything outside the selected directories.
- The root's `lefthook.yml` routes staged files. Each directory's tools run in that directory on the staged files inside it, and the tools of the directories around it skip them. A directory has no hooks of its own, so the project's Git repository must track it. A directory with its own repository can't be selected, and every check skips it. Run Configra inside it instead. To move a selected directory into its own repository, run the `update` that leaves it out of the selected packages before you run `git init` in it. In the other order, the run stops with `APPLY_UNSAFE_PATH` and writes nothing.
- `--install` installs each directory's tools in that directory, so each one has its own `node_modules/`, `vendor/`, and lockfiles. After cloning, install at the root and in each directory.
- Select an npm workspace that the root `package.json` registers by its exact name, such as `--package @acme/api`, and Configra saves it under that name. A workspace whose name is only its folder name, as npm registers one without a `name`, can be selected by its path too, and Configra saves the path. That includes a directory that becomes a workspace when Configra adds its `package.json`. Its checks, scripts, and hook commands run in its directory like any other selected directory's. npm installs every workspace from the root, which holds the one lockfile, so `--install` runs npm once at the root for all of them, and Composer still runs in each workspace that has PHP tools. A workspace you don't select stays under the root's checks. Selecting a workspace by its path when it has another name stops the run with `SELECTION_WORKSPACE_BY_PATH`, and two registered workspaces with the same name stop it with `SELECTION_WORKSPACE_DUPLICATE`, selected or not, because npm can't install them. A saved name or path keeps meaning the directory that the last run set up, even when another directory or workspace gets the same name later. When you select a name that a workspace gave itself and that's also a directory's path, the run stops with `SELECTION_WORKSPACE_DUPLICATE` until you select that workspace by its path or rename it. A dry run lists the registered workspaces under `discovery.workspaces`, and the wizard offers each one the way Configra saves it.
- In a site, a directory's PHP target and minimum WordPress version come from its own header, so directories that support different versions are each checked against their own. Each directory's PHPStan analyses that directory and scans the site's other plugins and themes for their functions and classes. A site can use the WordPress standards while one plugin uses the community JavaScript rules:

  ```json
  {
    "layout": "nested",
    "packages": ["wp-content/plugins/example", "wp-content/themes/example"],
    "overrides": {
      "wp-content/plugins/example": { "standards": { "javascript": "community" } }
    }
  }
  ```

- In a site, `--layout single` moves the checks back to the root, and the overrides stay saved, though the single layout doesn't apply them, so `--layout nested` restores each directory's settings. Another project takes no selected directories in the single layout, so clear them with `--layout single --package=`, which also drops their overrides. Deselecting one directory works the same way in every project.
- When a directory loses its tooling, Configra removes its tooling files that are unchanged and raises a conflict for each one you've edited. The entry files, manifests, lockfiles, and installed packages in the directory aren't Configra's, so they stay. Delete the entry files that load files that are gone, because they would stop the checks that now cover the directory, and whatever else the directory doesn't need. `PLAN_PACKAGE_TOOLING_REMOVED` names each directory that loses its tooling, the entry files to delete, and the tooling that checks the directory afterwards. A `tsconfig.json` loads none of the removed files, so keep it if the project uses it.
- The tooling files sit inside the plugin or theme, so keep them out of release archives. For `wp dist-archive`, add them to the directory's `.distignore`, along with `node_modules` and, when the plugin or theme ships no Composer packages of its own, `vendor`:

  ```text
  .configra
  .cache
  .editorconfig
  .gitignore
  .prettierignore
  .markdownlint-cli2.mjs
  eslint.config.*
  prettier.config.*
  stylelint.config.*
  phpcs.xml.dist
  phpstan.neon.dist
  package.json
  package-lock.json
  composer.json
  composer.lock
  node_modules
  ```

### Installing dependencies and activating hooks

Configra declares the tools as development dependencies in `package.json`, in `composer.json` for the PHP tools, and where [uv or pip](#python-and-django) reads them for the Python tools. It installs them only with `--install` and activates Git hooks only with `--install-hooks`:

```sh
configra init --install --install-hooks
```

- Installation runs `npm install --ignore-scripts --no-audit --no-fund`, so no lifecycle script runs and Lefthook's postinstall can't activate hooks. When the PHP tools are selected, Composer runs next, and then uv or pip for the Python tools. If one fails, the generated files stay in place and `configra update --install` retries it.
- Composer updates only Configra's PHP tools and any it removed, keeping every other locked version. `.configra/state.json` records the packages whose declarations changed until a Composer install succeeds, so a run without `--install` or a failed install still gets them reconciled later. When nothing changed, `--install` runs `composer install` if the tools are missing and skips Composer if they're installed, so repeating it leaves both lockfiles as they were.
- Configra installs JavaScript dependencies with npm only. In a project that uses another package manager, it still generates the files, and you install the declared dependencies with that package manager.
- When the project is a member of an npm workspace, npm would install in the workspace root, so `--install` stops before writing. Run Configra from the workspace root instead.
- Hook activation runs `npx --no -- lefthook install`. It needs a Git repository whose root is the project, Lefthook installed or installed by the same run, and no existing hooks or `core.hooksPath` from another hook manager.

Hooks stay inactive until someone activates them. After cloning a project that Configra set up, collaborators run:

```sh
npm ci --ignore-scripts
composer install --no-scripts  # When the PHP tools are selected
uv sync                        # When uv installs the Python tools
npx lefthook install
```

When pip installs the Python tools, they create a virtual environment and install the requirements files into it instead of running `uv sync`. In the nested layout, they also run the install commands in each selected directory. An npm workspace needs no npm install of its own, because the root's covers it.

The generated checks work with lifecycle scripts disabled. Put personal hook settings in `lefthook-local.yml`, which overrides both `lefthook.yml` and `lefthook-project.yml`. Running `lefthook run` by hand also installs the hooks as a side effect, so the generated scripts don't use it.

`lefthook.yml` lists the exclusions once for each hook, as the hook's own `exclude`, and every command of the hook skips the files they match. In `lefthook-project.yml`, an `exclude` on a command adds to that list, and an `exclude` on the hook itself replaces the list, so repeat the entries you still want. In the nested layout, the root's commands also carry an `exclude` of their own with the nested directories, and a command's `exclude` in `lefthook-project.yml` replaces that one.

markdownlint-cli2, CSpell, and Tombi read their arguments as globs, so they'd skip a staged `app/(shop)/[id]/notes.md`. The hook runs them through `.configra/scripts/staged-files.mjs`, which passes each file in a form that matches only that file. markdownlint-cli2 still skips the files its own configuration ignores.

The `pre-commit` hook checks only the staged content of each file, and the `commit-msg` hook validates the subject line. In a linked worktree or a submodule, that hook fails when the repository's path has an apostrophe, because Lefthook puts the path in the command as it is. If you remove Lefthook from the selected tools, the installed hooks keep passing without their config, and `npx lefthook uninstall` removes them.

### Saved selections and updates

`.configra/config.json` holds your selections and is the file to edit. `.configra/state.json` records which files, lines, and fields Configra owns. Commit both with the generated files, so another checkout can update them safely.

- `configra update` reapplies the saved selections, and its flags change them. It previews changes to files you've edited as conflicts instead of overwriting them.
- `configra update --dry-run --exit-code` exits with code 3 when the generated files have drifted from the selections, so CI can catch it. Pin the release in CI, such as `npx @cassidydc/configra@0.1.0 update --dry-run --exit-code`, and update it when you update the project. A new release alone isn't drift: it rewrites the release stamps in `.configra/` only alongside another change. A project last written by a newer release stops with an error, so run that release or a later one.
- On a fresh checkout that committed only `.configra/config.json`, `configra update --install` regenerates the files, recreates the state, and installs the tools. Use the same Configra release and commit your lockfiles for repeatable results.

Prettier, markdownlint, ESLint, Stylelint, Ruff, Tombi, and CSpell also skip what the project's `.gitignore` matches. mypy, PHP_CodeSniffer, Pint, PHPStan, gofmt, rustfmt, swift-format, SwiftLint, and the linters for shell scripts, SQL, Dockerfiles, and PowerShell don't read it. In a site the PHP tools check only the selected plugin and theme directories, and elsewhere they check everything the exclusions don't skip. Every generated check skips `node_modules/`, `vendor/`, `build/`, `dist/`, `.configra/`, `.cache/`, `*.min.js`, and `*.min.css`, and the Laravel preset [adds to them](#php-packages-and-laravel-applications). The Python tools add `.venv/`, `venv/`, and `__pycache__/`, the Rust tools add `target/`, and the Swift tools [add to them](#macos-apps) too. Change the list with `exclusions.add` and `exclusions.remove` in `.configra/config.json`. An added entry is a directory name such as `generated/`, which matches at any depth, a directory path such as `docs/api/`, which is relative to the project root, or a file-name glob such as `*.gen.js`. Other `.gitignore` forms, such as `**`, `!`, and a leading `/`, are errors. The entries count only below the project root, so a project checked out below a directory named `build` is checked like any other.

In a Node.js project and in a single plugin or theme, Configra adds each nested Git repository it finds, such as a submodule, to the `repositories` list in `.configra/config.json`, and every generated check and fix command skips it. Configra never drops an entry, so a checkout without the repository generates the same files. Discovery looks 6 directory levels deep and stops after 20,000 entries, so add a repository it misses to the list by hand, and delete an entry to check that directory again. A WordPress site checks only its selected packages, so it records only the repositories inside the selected directories.

### Calling Configra from another tool

A tool that sets up projects, such as a site generator, can run Configra and read the result:

- Depend on `@cassidydc/configra` with a tilde range, such as `~0.1.0`. During `0.x`, only a minor release changes the flags, the JSON output, the config schema, the diagnostic codes, or the exit codes.
- Resolve the CLI through `@cassidydc/configra/package.json` and its `bin` entry, and run it with `process.execPath`, so no shell or `npx` is involved. The package exports only `package.json` and the three schemas: `@cassidydc/configra/schemas/config.v1.json`, `@cassidydc/configra/schemas/output.v1.json`, and `@cassidydc/configra/schemas/version.v1.json`.
- Pass `--json`. Stdout then holds one JSON document, and the output of installs and hook activation goes to stderr. Check the document's `version` and the exit code: 0 for success, 1 for an error, 2 for undecided conflicts, 3 for drift with `--exit-code`, and 130 for a canceled run.
- Read `status`, `conflicts`, `phases`, and each `commands` entry's `approved` value to see what ran and what still needs approval. `proposals` holds content for files the project already has that Configra never replaces, such as `AGENTS.md`, and needs no decision. Diagnostics arrive only inside the document.
- In the nested layout, every path is relative to the project root, so a change's `path` and a conflict's `id` start with the directory they belong to. Each `commands` entry's `cwd` names the directory it runs in, an install phase that ran in a nested directory names it in `cwd`, and a nested directory's script names it in `package`.
- `prerequisites` lists the programs the generated checks and the installs need, such as PHP, with the lowest supported version, the version found, and what needs each one. The preview shows the same list. Configra never installs them, and a check whose program is missing fails instead of being skipped.
- Every approved command gets an entry in `phases`, matched by `phase`, `manager`, and directory. When a phase fails, the ones after it are `skipped`, including each install the run didn't reach.
- Settle each conflict by its `id` with `--decision <id>=<action>`, where the action is one of the conflict's `options`. A decision for a conflict the run doesn't raise stops the run with `PLAN_DECISION_UNKNOWN`, and an action the conflict doesn't offer stops it with `PLAN_DECISION_NOT_OFFERED`, both before anything is written, so plan again with `--dry-run --json` instead of reusing decisions made for an earlier state. `--decision` can't be combined with `--interactive`.
- `configra --version --json` prints the release and, under `minimums`, the lowest Node.js, npm, PHP, Composer, Python, uv, and Git versions the generated checks need, each as a full version such as `24.15.0`, so a caller can check its environment before it runs Configra.
- A caller may read and rewrite `.configra/config.json` under the published config schema, and `update --config <file>` replaces the saved selections with the file's. `.configra/state.json` is private.

A caller can also hand the terminal to Configra. A flag run in a terminal without `--json` prints the preview, asks how to settle each conflict, and asks for approval. Declining exits with code 130, and `--yes` skips the prompts and exits with code 2 while conflicts are undecided. The run writes the replaced content and saves each retained decision, so a following `update --json` has no undecided conflicts. Two cases save no decision. A file or manifest field that Configra no longer needs and the user keeps becomes the project's, so later runs don't ask about it. Keeping a competing configuration that would replace Configra's stops the run with `PLAN_RETAINED_CONFIG_INCOMPATIBLE` and exit code 1 before anything is written. After such an `init`, the saved config exists, so follow up with `update`. The prompts' wording isn't part of the contract.

### Leaving Configra

To stop using Configra, delete `.configra/config.json` and `.configra/state.json`. The generated files keep working as ordinary project files. The rest of `.configra/` can stay where it is, or you can rename it along with the import lines in the entry files.

### Diagnostic codes

Every diagnostic in the JSON document has a stable `code`, a `severity` of `error`, `warning`, or `info`, and a `message` written for people, which may change between releases. An error stops the run before it writes anything, except for the write, install, and activation failures that happen while it applies. Match on the code, not the message.

| Code                                      | Reports                                                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `ARG_CONFLICT`                            | Two options that can't be combined were passed.                                                                   |
| `ARG_INTERACTIVE_NO_TERMINAL`             | `--interactive` was passed without a terminal to prompt in.                                                       |
| `ARG_INVALID`                             | The arguments couldn't be parsed.                                                                                 |
| `ARG_INVALID_OPTION_VALUE`                | An option that takes no value was given one, or one that needs a value wasn't.                                    |
| `ARG_INVALID_VALUE`                       | An option's value isn't one it accepts.                                                                           |
| `ARG_MISSING_COMMAND`                     | `--json` was passed without a command.                                                                            |
| `ARG_OPTION_NOT_SUPPORTED`                | The command doesn't accept the option.                                                                            |
| `ARG_REQUIRES`                            | An option needs another option that wasn't passed.                                                                |
| `ARG_UNEXPECTED_ARGUMENT`                 | A positional argument was passed where none is accepted.                                                          |
| `ARG_UNKNOWN_COMMAND`                     | The command name isn't `init` or `update`.                                                                        |
| `ARG_UNKNOWN_OPTION`                      | An option isn't one Configra knows.                                                                               |
| `TARGET_NOT_FOUND`                        | The `--cwd` target isn't an existing directory.                                                                   |
| `CONFIG_NOT_FOUND`                        | The config file given with `--config` can't be read.                                                              |
| `CONFIG_PARSE_ERROR`                      | The saved config isn't valid JSON.                                                                                |
| `CONFIG_UNSUPPORTED_VERSION`              | The saved config has no schema version, or one this release doesn't read.                                         |
| `CONFIG_INVALID`                          | The saved config doesn't match the config schema.                                                                 |
| `STATE_PARSE_ERROR`                       | The ownership state isn't valid JSON.                                                                             |
| `STATE_UNSUPPORTED_VERSION`               | The ownership state has no schema version, or one this release doesn't read.                                      |
| `STATE_INVALID`                           | The ownership state doesn't match its schema.                                                                     |
| `STATE_VERSION_DIFFERS`                   | Another Configra release last wrote the project, and the plan changes it.                                         |
| `STATE_VERSION_NEWER`                     | A newer Configra release last wrote the project, so this one stops.                                               |
| `INIT_CONFIG_EXISTS`                      | `init` found a saved config. Use `update`.                                                                        |
| `INIT_WORDPRESS_DETECTED`                 | `init` without `--project` found a WordPress site, plugin, or theme.                                              |
| `INIT_PRESET_DETECTED`                    | `init` without `--project` found a project another preset sets up.                                                |
| `UPDATE_CONFIG_MISSING`                   | `update` found no saved config. Use `init`.                                                                       |
| `SELECTION_UNKNOWN_ID`                    | A preset, language, UI framework, standard, or tool ID isn't supported.                                           |
| `SELECTION_INVALID_STANDARD`              | A standard is set for a language that doesn't have it.                                                            |
| `SELECTION_UNSUPPORTED_STANDARDS`         | The selected standards can't be combined.                                                                         |
| `SELECTION_STANDARD_UNUSED`               | A standard is set for a language that isn't selected.                                                             |
| `SELECTION_TOOL_NEEDS_LANGUAGE`           | A selected tool needs a language that isn't selected.                                                             |
| `SELECTION_LANGUAGE_WITHOUT_TOOLS`        | An added language's default tools aren't in the saved tool list.                                                  |
| `SELECTION_UI_NEEDS_LANGUAGE`             | A UI framework needs JavaScript or TypeScript.                                                                    |
| `SELECTION_UI_STANDARD_UNSUPPORTED`       | A UI framework isn't set up for the selected JavaScript standard.                                                 |
| `SELECTION_UI_PRESET_UNSUPPORTED`         | A UI framework doesn't work with the project preset.                                                              |
| `SELECTION_COMMITLINT_NEEDS_CONVENTIONAL` | commitlint is selected with a commit-message mode other than conventional.                                        |
| `SELECTION_COMMIT_MESSAGES_NEED_LEFTHOOK` | A commit-message mode is set without the lefthook tool.                                                           |
| `SELECTION_PACKAGES_UNSUPPORTED`          | Packages were selected for a preset that doesn't use them.                                                        |
| `SELECTION_INVALID_PACKAGE`               | A package path has a character the generated globs and scripts can't hold.                                        |
| `SELECTION_PACKAGE_OUTSIDE_PROJECT`       | A package path leaves the project.                                                                                |
| `SELECTION_PACKAGE_NOT_FOUND`             | A package isn't an existing directory, must-use plugin file, or registered npm workspace.                         |
| `SELECTION_PACKAGE_SYMLINK`               | A package path is a symbolic link, which Configra doesn't follow.                                                 |
| `SELECTION_WORKSPACE_BY_PATH`             | An npm workspace with a name of its own was selected by its path.                                                 |
| `SELECTION_WORKSPACE_DUPLICATE`           | An npm workspace's name is also another workspace's name or a directory's path.                                   |
| `SELECTION_PACKAGE_PRESET_UNSUPPORTED`    | A nested package has a preset that can't be nested.                                                               |
| `SELECTION_PACKAGE_TOOL_ROOT_ONLY`        | A nested package lists a tool that only the project root sets up.                                                 |
| `SELECTION_OVERRIDE_UNUSED`               | The overrides name a package that isn't selected.                                                                 |
| `SELECTION_TOOL_PRESET_UNSUPPORTED`       | A selected tool doesn't work with the project preset.                                                             |
| `SELECTION_TOOLS_CONFLICT`                | Two selected tools write the same files or scripts.                                                               |
| `SELECTION_TOOL_NOTHING_TO_CHECK`         | A selected tool has nothing to check, or the project doesn't meet its requirements, so it's saved but not set up. |
| `SELECTION_INVALID_PYTHON_ENVIRONMENT`    | The selected Python environment isn't a directory path inside the project.                                        |
| `SELECTION_INVALID_XCODE_SCHEME`          | The Xcode scheme's name holds a character the generated scripts can't use.                                        |
| `SELECTION_PYTHON_ENVIRONMENT_UNUSED`     | A Python environment is selected with uv, which manages its own.                                                  |
| `SELECTION_PHP_VERSIONS_DIFFER`           | The selected packages require different PHP versions.                                                             |
| `SELECTION_WORDPRESS_VERSIONS_DIFFER`     | The selected packages require different WordPress versions.                                                       |
| `SELECTION_INVALID_EXCLUSION`             | An exclusion isn't one of the accepted forms.                                                                     |
| `SELECTION_UNKNOWN_EXCLUSION`             | An exclusion to remove isn't a default exclusion.                                                                 |
| `SELECTION_INVALID_REPOSITORY`            | A saved repository path has a character the generated globs can't hold.                                           |
| `DISCOVERY_REPOSITORY_UNSUPPORTED`        | A nested Git repository can't be saved, so the checks don't skip it.                                              |
| `PLAN_MANIFEST_INVALID`                   | `package.json` or `composer.json` isn't a JSON object.                                                            |
| `PLAN_SETTINGS_INVALID`                   | A shared settings file, such as `.vscode/settings.json`, can't take Configra's settings.                          |
| `PLAN_PATH_NOT_A_FILE`                    | A path Configra writes is a directory or another non-file.                                                        |
| `PLAN_PATH_UNREADABLE`                    | A path Configra reads can't be read, or a file it edits isn't UTF-8 text.                                         |
| `PLAN_RETAINED_CONFIG_INCOMPATIBLE`       | A retained competing config would replace Configra's.                                                             |
| `PLAN_ENGINES_BELOW_MINIMUM`              | `engines.node` allows a Node.js version the generated checks don't support.                                       |
| `PLAN_PYTHON_INSTALLER_UNSELECTED`        | Configra can't tell how the project installs its Python packages, so it doesn't declare the Python tools.         |
| `PLAN_PYTHON_BELOW_MINIMUM`               | The project supports a Python version that a selected tool doesn't run on.                                        |
| `PLAN_TOML_SETUP_FOUND`                   | The project sets up Taplo, or has Tombi settings that `tombi.toml` hides.                                         |
| `PLAN_VITE_WORDPRESS_VERSION`             | The code supports a WordPress version without the script modules a Vite build needs.                              |
| `PLAN_WORKFLOW_EMPTY`                     | The GitHub Actions workflow isn't generated, because no selected tool has a check to run.                         |
| `PLAN_WORKFLOW_PACKAGE_MANAGER`           | The generated workflow installs with npm, and the project uses another package manager without an npm lockfile.   |
| `PLAN_WORKFLOW_NOT_GIT_ROOT`              | GitHub won't run the workflow, because the project isn't the root of its Git repository.                          |
| `PLAN_COMPOSER_PLUGIN_DENIED`             | `composer.json` denies the plugin that registers PHP_CodeSniffer standards.                                       |
| `PLAN_COMPOSER_DIRECTORY_UNSUPPORTED`     | Composer's vendor or bin directory is outside the project.                                                        |
| `PLAN_LINE_ENDINGS_RENORMALIZE`           | The line-ending rule is new, so existing files may need renormalizing.                                            |
| `PLAN_PHPSTAN_VERSION_RAISED`             | The PHP target is below the lowest version PHPStan accepts.                                                       |
| `PLAN_DECISION_UNKNOWN`                   | A `--decision` names a conflict the run doesn't raise.                                                            |
| `PLAN_DECISION_NOT_OFFERED`               | A `--decision` names an action its conflict doesn't offer.                                                        |
| `PLAN_PACKAGE_TOOLING_REMOVED`            | A directory's own tooling is removed, and the files Configra doesn't own stay there.                              |
| `ENTRY_MISSING_REFERENCE`                 | A project entry file doesn't load the file Configra manages for it.                                               |
| `ENTRY_ORPHANED`                          | A project entry file stays, but the file it extends is being removed.                                             |
| `ENTRY_RENAME_SUGGESTED`                  | An entry file's name doesn't match the project's module type.                                                     |
| `APPLY_CONFLICTS_UNRESOLVED`              | Undecided conflicts kept the plan from applying.                                                                  |
| `APPLY_PENDING_RUN`                       | An earlier run stopped before it finished.                                                                        |
| `APPLY_LOCKED`                            | Another Configra run holds the project's lock.                                                                    |
| `APPLY_PROJECT_CHANGED`                   | The project changed after the plan was made.                                                                      |
| `APPLY_UNSAFE_PATH`                       | A write would follow a symbolic link or leave the project.                                                        |
| `APPLY_WRITE_FAILED`                      | Writing a file failed.                                                                                            |
| `PREREQUISITE_MISSING`                    | A program a requested phase needs isn't installed.                                                                |
| `PREREQUISITE_UNSUPPORTED`                | A program a requested phase needs is older than the supported minimum.                                            |
| `INSTALL_PACKAGE_MANAGER_UNSUPPORTED`     | The project uses a package manager other than npm.                                                                |
| `INSTALL_OUTSIDE_SCOPE`                   | npm would install in an enclosing workspace root.                                                                 |
| `INSTALL_COMPOSER_PLUGIN_DENIED`          | Composer would refuse the plugin that registers PHP_CodeSniffer standards.                                        |
| `INSTALL_PYTHON_INSTALLER_UNSELECTED`     | `--install` was passed without a choice between uv and pip.                                                       |
| `INSTALL_PYTHON_ENVIRONMENT_MISSING`      | pip has no virtual environment to install the Python tools into.                                                  |
| `INSTALL_FAILED`                          | Installing dependencies failed.                                                                                   |
| `HOOKS_NOT_SELECTED`                      | `--install-hooks` was passed without the lefthook tool.                                                           |
| `HOOKS_NO_REPOSITORY`                     | The project isn't in a Git repository.                                                                            |
| `HOOKS_NOT_GIT_ROOT`                      | The project isn't the root of its Git repository.                                                                 |
| `HOOKS_PATH_CUSTOM`                       | Git's `core.hooksPath` points to another hook manager.                                                            |
| `HOOKS_EXISTING`                          | The repository has hooks that Lefthook would replace.                                                             |
| `HOOKS_LEFTHOOK_MISSING`                  | The Lefthook binary isn't installed.                                                                              |
| `HOOKS_ACTIVATION_FAILED`                 | Activating the Git hooks failed.                                                                                  |
| `HOOKS_CLEANUP`                           | Lefthook's hooks stay installed after the lefthook tool is removed.                                               |
| `INTERNAL_ERROR`                          | An unexpected error stopped the run.                                                                              |

## Known issues

### npm peer warnings with the WordPress and Next.js ESLint setups

The WordPress JavaScript standard uses ESLint 10 with [`@wordpress/eslint-plugin`](https://www.npmjs.com/package/@wordpress/eslint-plugin). ESLint 9 reached [end of life](https://eslint.org/version-support/) on 2026-08-06. The plugin supports ESLint 10, and so does Next.js's [`eslint-config-next`](https://www.npmjs.com/package/eslint-config-next), but both bundle three plugins whose published peer ranges still stop at ESLint 9:

| Bundled plugin                                                                          | Used for                                                        | Upstream ESLint 10 work                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`eslint-plugin-react`](https://github.com/jsx-eslint/eslint-plugin-react) 7.37.5       | React rules such as `react/jsx-key`                             | Issue [#3977](https://github.com/jsx-eslint/eslint-plugin-react/issues/3977), pull request [#4022](https://github.com/jsx-eslint/eslint-plugin-react/pull/4022)                                                                                    |
| [`eslint-plugin-import`](https://github.com/import-js/eslint-plugin-import) 2.32.0      | Import checks such as `import/no-unresolved` and `import/named` | Support merged in [#3230](https://github.com/import-js/eslint-plugin-import/pull/3230), waiting for a release ([#3278](https://github.com/import-js/eslint-plugin-import/issues/3278))                                                             |
| [`eslint-plugin-jsx-a11y`](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y) 6.10.2 | Accessibility rules such as `jsx-a11y/alt-text`                 | Issue [#1075](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/issues/1075), pull requests [#1081](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/pull/1081) and [#1079](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/pull/1079) |

Both load all three, with or without React. As a result:

- `npm install` succeeds but prints `npm warn ERESOLVE overriding peer dependency`.
- `npm ls` reports `eslint@10 invalid` for those three plugins.

The warnings don't affect linting. The WordPress plugin wraps the React and import plugins in a compatibility layer, the accessibility plugin uses no removed ESLint APIs, and the React rule with a known ESLint 10 crash ([#3970](https://github.com/jsx-eslint/eslint-plugin-react/issues/3970)) is turned off. ESLint 10 and ESLint 9 report the same problems on the same files, in both setups. Configra doesn't add npm `overrides` to hide the warnings. They will go away once the three plugins publish ESLint 10 support and `@wordpress/eslint-plugin` and `eslint-config-next` pick up those releases.

### PHP compatibility releases

The opt-in PHP compatibility check uses the release of [PHPCompatibility](https://github.com/PHPCompatibility/PHPCompatibility) that works with each PHP standard's PHP_CodeSniffer version:

- The community PHP standard uses PHP_CodeSniffer 4, which only the PHPCompatibility 10 pre-releases support, so Configra declares `phpcompatibility/php-compatibility` as `^10.0.0-alpha3`. Composer accepts the pre-release for that package alone, and the range moves to the stable release once it's published.
- The WordPress PHP standard uses PHP_CodeSniffer 3, which the WordPress Coding Standards require. Its `phpcompatibility/phpcompatibility-wp` 2 builds on PHPCompatibility 9, whose checks know PHP up to 7.4, so it reports what a minimum version below 7.4 can't run and what later versions removed, but not the features PHP 8 added. PHPStan's target version covers part of that gap.

## Development

```sh
npm ci
npm run hooks:install  # Activate the Lefthook Git hooks
npm run check          # Type-check, lint, check formatting, and run the offline tests
npm run typecheck      # Type-check source, tests, and scripts
npm test               # Run the offline unit and integration tests
npm run build          # Compile src/ to dist/
```

The smoke and consumer tests install npm, Composer, and Python packages and run their code, so run them in a disposable machine, such as through `npm run test:vm`, which uses fresh Tart VMs. See [AGENTS.md](AGENTS.md) for every command, the commit policy, and the code conventions.

## License

[MIT](LICENSE)
