# Changelog for Configra

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The CLI and JSON contract may change between `0.x` releases, and breaking changes are listed here.

## [0.1.0] - Unreleased

### Added

- Plan the first release and the next release of the rebuilt CLI.
- Add repository configuration for EditorConfig, ESLint, Prettier, markdownlint, Lefthook, and VS Code.
- Add type checking, Vitest, the `tsc` build, a packed smoke test, and a CI matrix on Linux, macOS, and Windows.
- Record the milestone 1 spike results in the first-release plan, including a tool version per coding standard and PHP 7.4 as the minimum.
- Use ESLint 10 for the WordPress standard and document its known npm peer warnings in the README.
- Raise the Node.js minimum to 24.15, which Stylelint 18 requires, and keep WordPress CSS on Stylelint 17 until its config supports 18.
- Add the command and option table, help output, selection normalization, the resolver, and the planner for the Node.js preset, with JavaScript, TypeScript, and React coverage.
- Preview plans with `--dry-run` as text or one versioned JSON document, and exit with code 3 for pending changes with `--exit-code`.
- Publish JSON Schemas for saved selections and machine-readable output, plus generated examples under `examples/`.
- Ship tested dependency ranges generated from fixture manifests that Dependabot keeps current.
- Apply plans: write files atomically under a per-project lock, record ownership state last, and settle conflicts with `--on-conflict retain` or `replace`. Unresolved conflicts exit with code 2 without writing.
- Finish an interrupted run by rerunning: Configra adopts the files the earlier run wrote that match the new plan and reports the rest as conflicts.
- Base a fresh manifest's module type only on files whose module system follows `package.json#type`.
- Name the JavaScript files in `.configra/`, including the helper scripts, `.mjs` in every project, so a module type change never renames them. Entry files follow the module type: `.js` in ESM packages and `.mjs` otherwise.
- Install the declared dependencies with `--install`, using npm with lifecycle scripts disabled, and retry a failed install with `configra update --install`.
- Activate the Git hooks with `--install-hooks` after checking for a Git root, an available Lefthook binary, and hooks from other hook managers.
- Stop before writing when `--install` would run outside the project, such as in an enclosing npm workspace root, or with a package manager other than npm.
- Suggest `npx lefthook uninstall` when a plan removes `lefthook.yml` while its hooks are installed.
- Add clean consumer install tests for each JavaScript, TypeScript, and React combination with `npm run test:consumer`.
- Manage this repository's EditorConfig, Prettier, markdownlint, ESLint, and Lefthook setup with Configra.
- Add the setup wizard to `configra init` and `configra update --interactive`, with suggestions from the project's files, a Change an answer step, and the Generate files, Generate and install, and Save config only outcomes.
- Show the preview in a terminal, ask how to settle each conflict, and ask for approval before writing. Canceling or declining exits with code 130 and writes nothing.
- Add the WordPress site preset with Stylelint, `php -l`, PHP_CodeSniffer, and PHPStan. Checks cover only the selected plugin and theme directories, and PHPStan scans the unselected ones for symbols.
- Read each selected plugin and theme's PHP and WordPress versions and text domain, suggest prefixes, and save them in `.configra/config.json`. The wizard asks to confirm them.
- Install the PHP tools with Composer after npm, updating only the managed packages when a lockfile exists, and check that PHP_CodeSniffer registered the WordPress standard.
- Add generated helpers that batch `php -l` on PHP 8.3 and later and run Composer-installed tools the same way on every platform.
- Add a `.gitattributes` line-ending rule to the default tools, so a Windows checkout gets the line endings the generated checks require. An existing rule for every file that sets line endings differently raises a conflict.
- Keep the generated checks and fix commands out of nested Git repositories in a Node.js project. Configra saves each one it finds in the `repositories` list of `.configra/config.json`, so every checkout generates the same ignore rules whether or not it holds them.
- Add a release workflow that tests the packed tarball in a clean consumer and publishes that same file with npm trusted publishing and provenance.
- List every diagnostic code and what it reports in the README.

### Fixed

- Anchor the generated `/phpcs.xml` and `/phpstan.neon` ignore lines to the root, so they no longer ignore the managed `.configra/phpcs.xml` and `.configra/phpstan.neon`.
- Anchor the generated `vendor/` ignore line to the root, where Composer installs, so a plugin's or theme's own `vendor/` directory stays tracked.
- Record the Composer packages a run changes in `.configra/state.json` until a Composer install succeeds, so removing the last PHP tool without `--install` still removes it from `composer.lock` later. A repeated `--install` with nothing to reconcile installs from the lock or skips Composer, leaving `composer.lock` untouched.
- Write `engines.node` only into a `package.json` that Configra creates, because hosting platforms read it to choose the runtime. The preview's prerequisites show the Node.js minimum for an existing manifest.
- Keep a retained deletion on every later run: a deleted file, line, or field with a saved `retain` decision raises the same settled conflict instead of being recreated. `update --dry-run --exit-code` exits with code 0 when the only differences are settled conflicts, which stay in the JSON document with their decisions.
- Drop a saved decision once its conflict no longer comes up, so a stale `retain` can't settle a later, unrelated conflict.
- Run the generated PHP helper scripts when their path goes through a symbolic link, and make every helper script exit with an error on a Node.js release below 24.15 instead of exiting unrun.
- End the options before the staged files in every pre-commit command, so a staged file named like an option, such as `--fix.js`, is checked as a file. The PHP helper scripts pass such names to PHP as paths.
- Validate `exclusions.add` and accept only a directory name, a directory path, or a file-name glob, and warn about an `exclusions.remove` entry that isn't a default. A directory path is now relative to the project root in every tool that can anchor it.
- Read `phpcbf` exit codes by the installed PHP_CodeSniffer major version: on 4.x, which the community standard uses, `lint:fix` now fails while problems remain.
- Follow `config.vendor-dir` and `config.bin-dir` from `composer.json` in `.gitignore`, the PHPStan config, the exclusions, and the check after a Composer install, and stop with `PLAN_COMPOSER_DIRECTORY_UNSUPPORTED` when either points outside the project.
- Write every new file with the configured `formatting.endOfLine`, keep an existing file's line endings, and set PHP_CodeSniffer's line-ending sniff to CRLF when the setting asks for it.
- Raise PHPStan's `phpVersion` to 7.1, the lowest version it accepts, when the selected code declares an older PHP requirement, and report `PLAN_PHPSTAN_VERSION_RAISED` with the declared version.
- Scan the plugins and themes through a generated `.configra/phpstan-scan.php` that lists whichever content directories exist when PHPStan runs, so adding or removing a plugin no longer reads as drift and a checkout without `mu-plugins/` still runs PHPStan. `php.scanDirectories.remove` entries become excluded paths.
- Skip the files the project's `.gitignore` matches in ESLint, through `includeIgnoreFile`, and in Stylelint, as Prettier and markdownlint already do.
- Reject a plain commit subject only when it starts with a lowercase letter, so subjects in scripts without letter case, or that start with a digit or a code span, pass.
- Report unexpected failures as `INTERNAL_ERROR` in the requested format, an unreadable file as `PLAN_PATH_UNREADABLE`, and a config without a schema version as missing one. Publish `version.v1.json` for the `--version --json` document.
- Treat a plan whose only differences are the release stamps in `.configra/` as up to date, so a new Configra release doesn't make `configra update --dry-run --exit-code` fail. The new stamps are written with the next other change, and a project last written by a newer release stops with `STATE_VERSION_NEWER` instead of being rewritten.
- Report what would stop `--install` or `--install-hooks` as errors with exit code 1 in a dry run too, instead of as warnings, so the preview matches the real run.
- Hold the per-project lock through installation and hook activation, not only the writes, so two runs never install in the same project at once.
- Correct a package path's case only on a filesystem that ignores case, so a differently cased path on a case-sensitive filesystem is reported as missing instead of matched.
- Run the Composer update that removes the WordPress standard's installer plugin with `--no-plugins`, so Composer 2.7 doesn't stop because `config.allow-plugins` no longer lists it.
- Turn commit-message checks off by default when the lefthook tool isn't selected, instead of saving `plain` and warning that no hook checks it.
- Give the reason when removing owned lines from a file the project keeps, which previewed with no reason.
- Read JSON files that start with a byte-order mark, as npm and Composer do, and keep the mark when rewriting `package.json`, `composer.json`, or the saved config.
- Say in a competing-configuration conflict and its prompt that replacing deletes the file or removes the field without keeping a copy, and give a `package.json` Configra creates the reason "Add" instead of "Update".
- Report a symlinked plugin or theme with `SELECTION_PACKAGE_SYMLINK`, which says to run Configra in the linked repository, and list the links discovery skipped under `discovery.wordpress.links`.
- Apply negated workspace patterns, such as `!packages/legacy`, so a project they exclude installs in its own directory instead of stopping `--install` with `INSTALL_OUTSIDE_SCOPE`.
- Report a bare `configra --json` as `ARG_MISSING_COMMAND` in a JSON document instead of printing the help text, and say in the help that `--help` always prints text.
- Remove the temporary files a run killed mid-write left beside its targets, and ignore them in Git.
- Keep a selected tool that has nothing to check, such as a PHP tool in a WordPress site with no plugin or theme yet, in the saved tool list and leave it out of the setup with the warning `SELECTION_TOOL_NOTHING_TO_CHECK`, instead of stopping with `SELECTION_PHP_NEEDS_PACKAGE` or generating an ESLint config with no files. A tool passed with `--tools` that has nothing to check is still an error.
- Say in the conflict for a `typescript` range newer than the tested one that typescript-eslint doesn't support it yet, so keeping it breaks the npm install or ESLint.
- Record owned ignore lines in their planned order, so an update that appends lines doesn't change the ownership state again on the next run.
