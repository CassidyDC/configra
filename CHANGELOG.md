# Changelog for Configra

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The CLI and JSON contract may change between `0.x` releases, and breaking changes are listed here.

## [0.1.0] - Unreleased

The first release of Configra as a command-line tool. It needs Node.js 24.15 or later and npm 11 or later, and PHP 7.4 and Composer 2.7 or later for the PHP tools.

### Added

- `configra init` sets up linting, formatting, and Git hooks for a Node.js project or a WordPress site, plugin, or theme, and `configra update` reapplies the saved selections or changes them.
- In a terminal, the setup wizard suggests a preset, languages, and UI from the project's files, lets you accept the defaults or customize each choice, and offers to generate the files, generate them and install the tools, or save the selections only. `configra update --interactive` opens it for an existing setup.
- Flags select everything the wizard asks: `--project`, `--package`, `--layout`, `--languages`, `--ui`, `--standard`, `--tools`, and `--commit-messages`.
- Presets for Node.js projects and WordPress sites, plugins, and themes, with JavaScript, TypeScript, React, CSS, and PHP, and the WordPress or community coding standard for each language.
- Tools: EditorConfig, `.gitignore` rules, a `.gitattributes` line-ending rule, Prettier, markdownlint, ESLint 10, Stylelint, `php -l`, PHP_CodeSniffer, PHPStan, and Lefthook, whose hooks check staged files before a commit, run PHPStan before a push, and check commit-message subjects.
- Each tool gets a file Configra owns in `.configra/` and an entry file the project owns, which loads it and can override it. The generated `lint`, `lint:fix`, `format:check`, and `format` scripts, and one script per tool, run without Configra installed.
- In a WordPress site, the checks cover only the selected plugin and theme directories and single-file must-use plugins. Configra reads each one's required PHP and WordPress versions and text domain, suggests a prefix, and saves them for PHPStan and PHP_CodeSniffer. PHPStan scans the other plugins and themes for symbols without reporting on them.
- The `wordpress-plugin` and `wordpress-theme` presets set up a plugin or theme that is its own repository, with the tooling at its root. Configra reads the required PHP and WordPress versions and the text domain from its header, saves its text domain and prefix under the path `.`, and has PHPStan read the WordPress stubs alone. `init` without `--project` detects a plugin or theme and names its preset.
- `--layout nested` sets up each selected plugin and theme directory of a site as its own project, with its own `.configra/` folder, entry files, scripts, and installed tools. Each directory inherits the site's settings, is checked against the PHP and WordPress versions its own header declares, and takes its own standards, tools, and formatting from `overrides` in the saved selections. The root's `lint`, `lint:fix`, `format:check`, and `format` run every directory's checks, `lint:local` runs only the root's own, and the root's Git hooks route staged files to the directory that holds them. Switching back to `--layout single` removes the directories' tooling under the usual conflict rules and keeps their overrides for a later switch.
- A selected tool with nothing to check, such as a PHP tool before a site selects a plugin or theme, stays in the saved tool list but isn't set up until a later run gives it something to check.
- `--dry-run` previews a run as text or, with `--json`, as one JSON document, and `--exit-code` exits with code 3 when the generated files have drifted from the selections.
- Configra records the files, lines, and fields it owns in `.configra/state.json` and raises a conflict instead of overwriting your changes. Settle conflicts in the prompts, all at once with `--on-conflict retain` or `replace`, or one at a time with `--decision <id>=<action>`, and Configra keeps each retained decision.
- Writes are atomic and run under a per-project lock. Configra refuses to write through symbolic links or outside the project, finishes an interrupted run when you rerun it, and reads JSON files with a byte-order mark.
- `--install` installs the declared tools with npm, with lifecycle scripts disabled, and then with Composer, which updates only the packages Configra manages. `--install-hooks` activates the Git hooks once Configra has checked the repository for another hook manager.
- Every generated check skips dependencies, build output, minified files, nested Git repositories, and the exclusions you add in `.configra/config.json`.
- Versioned JSON Schemas for the saved selections and both JSON documents, exported as `@cassidydc/configra/schemas/config.v1.json`, `@cassidydc/configra/schemas/output.v1.json`, and `@cassidydc/configra/schemas/version.v1.json`. `configra --version --json` also reports the lowest Node.js, npm, PHP, Composer, and Git versions the generated checks need. The README lists every diagnostic code and exit code. During `0.x`, only a minor release changes the flags, the JSON output, the config schema, the diagnostic codes, or the exit codes.
