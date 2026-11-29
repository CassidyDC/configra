# Restructure and release Configra 0.1.0

Generated on 2026-11-29 from a review of the `refactor` branch at `74d9337`, and extended the same day by a second review that ran the built CLI at `7e01657` and a third at `961811e` that settled the unverified defects, added four more, and checked the Git, GitHub, and release setup. A fourth review on 2026-11-30 at `d7029f6` checked the CI history, the repository settings, and the generated configs. This is the working plan for the first release. It holds the fixes, the restructure, the release work left over from the archived [refactor-plan.md](../archive/refactor-plan.md), its test and release gates, and its recurring checks. The archived plan still describes the first release's product behavior. Milestone C changes behavior to fix the [defects](#defects) below. No other milestone changes the public CLI, JSON output, saved-config schema, or generated files. [next-release-plan.md](next-release-plan.md) holds the work deferred past the first release.

## Recommendation

Restructure in place. Don't rewrite. The code already follows the planned layers, all 143 offline tests pass in about 9 seconds, and `examples/` pins the generated output of four fresh projects byte for byte. A rewrite would throw away that safety net one week before the first publish. The structural problems are concentrated in a few oversized modules, some layering that leaks across `cli/` and `generator/`, scattered constants and diagnostic codes, and repository clutter. Each can be fixed in a small commit that leaves `examples/` unchanged.

The code isn't correct everywhere, though. Running the CLI against scratch projects found 20 defects, mostly in updates, removals, conflicts, and unusual paths, which `examples/` doesn't cover. Fix them before the restructure, each with a regression test, so the tests also protect the moves that follow.

Sequence, decided on 2026-11-29 and reordered on 2026-11-30:

1. Complete milestones A–I before publishing `0.1.0`, in order.
2. Rerun every launch gate on the fixed and restructured code (milestone J), because the 2026-11-23 results predate it.
3. Squash-merge `refactor` into `main`, then publish `0.1.0` from `main` (milestone K).
4. Finish the follow-up work (milestone L).

## Current state

| Area            | Measure                                                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Source          | 50 files, about 9,400 lines in `src/`                                                                                                           |
| Largest files   | `generator/plan.ts` 1,169, `cli/prompts/wizard.ts` 862, `cli/commands/workflow.ts` 580, `generator/apply.ts` 412, `components/tools/php.ts` 390 |
| Tests           | 18 files, 143 offline tests in 9.3 s, plus consumer and smoke projects                                                                          |
| Tracked files   | 992, of which 727 are the archived previous code and 79 are logo files                                                                          |
| Tracked content | `dev/docs/references/previous-code/` 0.9 MB, `dev/assets/logos/` 0.6 MB, and 13.7 MB of deleted images in the branch history                    |
| Branches        | `refactor` is 98 commits ahead of `main` with draft PR #1 open. `origin/dev` holds the previous implementation at its original paths            |
| CI              | The `CI` workflow passes on PR #1. The `Consumer installs` workflow has never passed, because its Windows jobs fail                             |

## Findings

### Defects

Found on 2026-11-29 and 2026-11-30 by running the built CLI against scratch projects. Items 1–12 and 14–20 were reproduced, and item 13 was confirmed by reading the code. Milestone C fixes item 18 first, because the Windows consumer jobs fail until then, and the rest in this order.

1. **A retained deletion lasts one run.** After `update --on-conflict retain` settles a deleted owned file, line, or field, the next `update` recreates it without a conflict. The create paths in `planFile`, `planLines`, and `planManifest` don't read the saved decisions. The archived plan requires an unchanged rerun to respect a retained decision. Treat a missing path with a saved `retain` as the same conflict, already decided, and skip the write.
2. **Saved decisions are never pruned.** `normalizeSelections` copies every saved decision forward, and the planner drops one only when its conflict comes back with another outcome. A stale `retain` can then settle a later, unrelated conflict with the same ID. After planning, keep only the decisions whose conflict that run raised. A retained deletion raises its conflict on every run after fix 1, so its decision stays.
3. **Unwritable targets pass the preview and fail during apply.** When `.gitignore`, `.prettierignore`, `package.json`, or `composer.json` is a symbolic link, the dry run reports no problem and plans to create the file. Apply then stops with `APPLY_UNSAFE_PATH` after it has written the files that sort earlier, such as 5 of 15. Only `planFile` checks what kind of entry sits at the path, and `applyWrites` checks each path just before writing it. Report `PLAN_PATH_NOT_A_FILE` from the line and manifest planners too, and check every target path before the first write as well as before each one. Reject paths in `.configra/state.json` that aren't normalized project-relative paths when the file is parsed, because the planner currently reads them and plans their removal before apply refuses.
4. **Unexpected errors bypass the JSON contract.** A `package.json` that contains `null` throws a `TypeError` in `settingFields`, which parses the manifest separately from `planManifest` with a weaker check. An unreadable file throws `EACCES` from the snapshot. `run` has no top-level catch, so both print a stack trace, and `--json` prints no document. Parse each manifest once through one validator, report an unreadable path as a diagnostic, and add a top-level catch that reports `INTERNAL_ERROR` in the requested format with exit code 1. A config with no `version`, or one that isn't an object, is reported as having `schema version undefined`, so say that the version is missing.
5. **A module type change breaks the entry files.** Configra names its own JavaScript files `.js` in ESM packages and `.mjs` elsewhere. When `package.json` `type` changes, `update` deletes `.configra/eslint.js` and creates `.configra/eslint.mjs`, while the project's `eslint.config.js` and `prettier.config.js` still import the deleted files. The only notice is `ENTRY_RENAME_SUGGESTED`, which says to rename the entry file "when convenient", and markdownlint's entry file gets a misleading `ENTRY_MISSING_REFERENCE`. Name Configra's own JavaScript files `.mjs` in every project, including the helper scripts, so they never rename. Entry file names still follow the module type. Reword `ENTRY_RENAME_SUGGESTED` to say that an entry file with ESM syntax no longer loads once the package is explicitly CommonJS.
6. **The PHP helper scripts pass silently through a symlinked path.** `php-lint.mjs` and `php-tool.mjs` decide whether they're the main module by comparing `fileURLToPath(import.meta.url)` with `process.argv[1]`. When the path contains a symbolic link, the two differ, nothing runs, and the script exits with code 0. `commit-msg.mjs` uses `import.meta.main` and works. Use `import.meta.main` in all three, and test each one through a symlinked directory. `import.meta.main` is undefined on older Node.js releases that lack it, where a helper would again exit with code 0 without running. Have each helper check the Node.js version first and exit with an error on a release below the minimum. This case wasn't reproduced.
7. **Exclusions aren't validated.** The config schema describes `exclusions.add` as `.gitignore` syntax, but each tool translates the entries its own way. An empty string becomes `**/`, which excludes every file from ESLint and the hooks. `/generated/` becomes `**//generated/**`, which matches nothing. `!keep.js` is taken literally, and a line break adds lines to `.prettierignore`. Accept three forms: a directory name such as `build/`, a directory path such as `docs/api/`, and a file-name glob such as `*.min.js`. Report every other form as an error, including empty strings, a leading `/`, `!`, `?`, `[...]`, `**`, and line breaks. Add `components/exclusions.ts` to validate the entries and translate them for every tool, including the `php-lint` helper, and correct the schema description. `exclusions.remove` silently ignores an entry that isn't a default exclusion, so report those with a warning.
8. **Every Configra release reads as drift.** The `$schema` URL in `.configra/config.json` and `configraVersion` in `.configra/state.json` both carry the Configra version, so `configra update --dry-run --exit-code` exits with code 3 in every project after an upgrade. The README recommends that command for CI. Keep both stamps, and treat a plan whose only differences are those stamps as up to date: it reports no changes and exits with code 0. Write the new stamps the next time the plan has another change, and report `STATE_VERSION_DIFFERS` only then. The exception is a state written by a newer release than the one running. Keep the warning for it even when nothing else changes, and say to run that release or a later one, because an older release would write its older files back. Unpinned `npx` runs the newest release, and a release that changes a generated file then reads as drift in every project, so pin the version in the README's CI example.
9. **A default selection warns about commit messages.** `configra init --tools prettier,editorconfig` reports `SELECTION_COMMIT_MESSAGES_NEED_LEFTHOOK` and saves `commitMessages: "plain"`, though nothing asked for commit-message checks. Default the mode to `off` when Lefthook isn't selected and neither a flag nor the saved config sets it. Keep the warning for a mode that was set.
10. **Line removals have no reason.** `planRemovals` passes an empty reason to `planLines`, so removing owned lines from a file with other content previews as `update .prettierignore` with nothing after it. Use the reason the file deletion already uses.
11. **`phpcbf` exit codes differ between PHP_CodeSniffer 3 and 4.** `php-tool.mjs` treats exit code 1 from `phpcbf` as success. In 3.x, which the WordPress standard uses, 1 means every fixable problem was fixed. The community standard ships 4.x, where [exit codes are combined flags](https://github.com/PHPCSStandards/PHP_CodeSniffer/wiki/Advanced-Usage): 0 means nothing is left, 1 means fixable problems remain, 2 means unfixable problems remain, and 4 means a fix failed. On 4.0.4, `phpcbf` exits with 2 whenever an unfixable problem remains, so `lint:fix` fails on the community standard where it passes on the WordPress standard. Read the installed major version in the helper. On 3.x keep 0 and 1 as success. On 4.x treat only 0 as success, so `lint:fix` fails while problems remain, as it does for ESLint and Stylelint. Document the difference in the README, and add a consumer test for each version with a problem `phpcbf` can't fix.
12. **Custom Composer directories break the PHP setup.** `php-tool.mjs` honors `config.bin-dir` and `config.vendor-dir`, but nothing else does. With `vendor-dir` set to `lib/composer`, the check after the Composer install runs `vendor/bin/phpcs`, fails, and blames `config.allow-plugins`. The PHPStan config includes `../vendor/szepeviktor/phpstan-wordpress/extension.neon`, which doesn't exist, and `.gitignore` gets `vendor/` instead of the real directory. Resolve both directories once from `composer.json` and use them everywhere.
13. **Apply doesn't refuse undecided conflicts.** Only the flag path in `main.ts` blocks a plan with undecided conflicts. When `settleConflicts` gives up after its five rounds, the wizard returns the plan as approved without showing the final preview or asking for approval. Make `applyWorkflow` refuse such a plan itself and report `APPLY_CONFLICTS_UNRESOLVED`.
14. **Package paths aren't checked for unsafe characters.** `--package` and the saved `packages` list accept any existing path. `wp-content/plugins/my[plugin]` and `a{b}` go into the ESLint, Stylelint, Prettier, markdownlint, and Lefthook globs unescaped, where they match other names, so every check passes without reading the directory. `c$(id)d` goes into a double-quoted package script, where a POSIX shell runs the command. On a case-insensitive filesystem, a path typed in the wrong case is saved as typed. Accept letters, digits, spaces, `.`, `_`, and `-` in each path segment, and report anything else as an error that names the character. Verify that a path with a space passes every generated check, and reject spaces too if it doesn't. Save each segment the way the filesystem spells it. This is ISS-013 in the archived `issues.md`.
15. **Staged file names that look like options.** The hook commands end with `{staged_files}` and no end-of-options separator. A staged `--write.yml` makes Prettier fail with `Cannot read properties of null`, and ESLint takes a staged `--fix.js` as an option and passes without checking the file. Put `--` before `{staged_files}` for each tool that accepts it, handle the names in the PHP helpers, and test an option-shaped name through a real commit. This is ISS-017 in the archived `issues.md`.
16. **Selecting Lefthook again raises a conflict on the project's own file.** When Lefthook is removed, Configra leaves `lefthook-project.yml` to the project. Selecting Lefthook again raises an `unowned-content` conflict on it, and `replace` overwrites the project's hook settings with the template. `planFile` adopts an existing entry file only when it contains the reference to Configra's file, and this entry file has none, because `lefthook.yml` extends it. Adopt an existing entry file that needs no reference. Reword `ENTRY_ORPHANED` for this file too, because the warning says it loads a Configra file that's being removed.
17. **A byte-order mark makes JSON files invalid.** A `package.json` or a config file that starts with a byte-order mark is reported as invalid JSON, though npm reads such a manifest. Some Windows editors write one. Skip the mark when reading any JSON file, and keep it when rewriting the file.
18. **A Windows checkout fails the generated checks.** Git for Windows converts text files to CRLF on checkout by default. Configra generates rules that require LF, through Prettier's `endOfLine`, EditorConfig's `end_of_line`, and PHP_CodeSniffer's line-ending sniff, but nothing that makes Git check files out with LF. In a clone with `core.autocrlf=true`, `lint:phpcs` fails on every PHP file and `format:check` fails on every file. The Windows jobs of the consumer workflow have failed in every completed run, most recently on `npm run lint` in the fresh clone in `tests/consumer/wordpress.test.ts`. Add a `gitattributes` tool to the default tools of both presets. It owns one line in `.gitattributes`, `* text=auto eol=lf`, or `eol=crlf` when the formatting setting is `crlf`, and leaves the other lines alone, as the `.gitignore` tool does. Raise a conflict when an existing rule for `*` sets `text` or `eol` differently. Say in the preview that files committed with other line endings show as modified until `git add --renormalize .` runs. Print the tool output in the consumer test's assertions, so a failure names its cause.
19. **ESLint checks files that Git ignores.** Prettier skips files that `.gitignore` matches, and the generated markdownlint config sets `gitignore: true`, but the generated ESLint config ignores only Configra's exclusions. In a project with a gitignored `out/` directory, `lint:js` reports its files while `format:check` and `lint:md` pass. Read the project's `.gitignore` in the generated ESLint config with `includeIgnoreFile`, in addition to the exclusions, without failing when the file is missing. Check Stylelint and the PHP tools the same way, and align each one that supports it.
20. **Plain commit subjects must start with an uppercase letter.** In plain mode, the default, `commit-msg.mjs` rejects a subject whose first character isn't an uppercase letter. That rejects subjects in scripts without letter case, such as Chinese and Arabic, and subjects that start with a digit or a backtick. Reject only a subject that starts with a lowercase letter.

### Repository contents

- **Stray images.** `generated_images/` held 22 `exec-*.png` files (18 MB) committed with the logo concepts in `690dce0`. Nothing referenced them, and `155420c` and `3cb26b6` deleted them. Squash-merging `refactor` into `main` keeps the 18 MB out of `main`'s history without rewriting the branch.
- **Archived code.** `dev/docs/references/previous-code/` is already scheduled for deletion before release. Its entry in `.configra/config.json` `exclusions.add` flows into `lefthook.yml`, `.prettierignore`, and every check scope, so remove both together.
- **Logo concepts.** `dev/assets/logos/` holds 11 color options plus 4 named sets. Keep the `electric-iris/` set, which is the only one with dark variants, and move the other sets, `color-options/`, the standalone wordmark, and the color preview out of the package repository.
- **Untracked leftovers.** An empty `test-project/` sits at the root. `.build/` is a Swift Package Manager cache that nothing in this repository creates, so remove it with its `.gitignore` line and its exclusion. The archive's own `.gitignore` hides 84 files under `docs/reference/previous/`, which hold three earlier toolsets, and `docs/TODO.md`. They're in no commit, so deleting the archive would lose them.
- **Recovering removed files.** The archived code, the logo concepts, and the images exist only in `refactor`'s commits. `main` has never held them, and the squash merge in milestone K won't bring those commits into `main`. `git clone` fetches every tag, so a tag on the last commit before the cleanup would add the 13.7 MB of images in its history to every clone. Tag `ef6f930` instead, the commit before `690dce0` added the images and the logo concepts. It holds all 727 archived files, which haven't changed since, and its history includes `origin/dev`, the previous implementation at its original paths. GitHub also keeps the whole branch fetchable at `refs/pull/1/head` after the branch is deleted. Record each removal in `dev/docs/references/removed-files.md`.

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
- **`examples/` pins only fresh projects.** The four examples are plans for projects that hold nothing but seed files. Updates, removals, conflicts, adoption, and interrupted runs are covered only by assertions on single fields, and every planner defect above was found there. Add scenario snapshots of the JSON plan and the text preview for existing projects: a tool removal, a preset switch, a module type change, each conflict kind with `retain` and with `replace`, a CRLF checkout, and a pending run. Assert for every example and scenario that a second run after apply plans no changes. `.gitattributes` normalizes line endings, so the CRLF scenario has to write its input files in the test. Prettier, markdownlint, and ESLint would check the snapshots, so exclude `tests/scenarios/` in `.configra/config.json` as `examples/` is. Regenerate the scenarios with the same command as the examples.
- **The planner needs real directories.** `Snapshot` reads lazily from disk, so planner tests have to create temporary projects. Use the memory source of the `ProjectReader` described under [Layering](#layering) for unit tests, and keep the disk source for integration tests.
- **Fixtures are referenced but missing.** `tsconfig.json` excludes `tests/fixtures` and the refactor plan lists it, but the directory doesn't exist. WordPress site skeletons are built inline in 11 places across the integration and consumer tests. Move shared project builders, such as a full site and a `wp-content` project, into `tests/fixtures/`, and drop the `tsconfig.json` exclusion, because the builders are TypeScript.
- **Symbolic links on Windows.** Creating a file symlink needs extra rights on Windows, so the existing tests skip those cases there and use junctions for directories. The tests for defects 3 and 6 need the same split.
- **The smoke test checks only required files.** It asserts that nine paths exist in the installed package, so an extra packed file goes unnoticed. Assert the whole file list, so the `exports` map and the restructure can't change what ships.
- **No coverage report.** `coverage/` is ignored and excluded, but nothing produces it. Add `@vitest/coverage-v8` and a `test:coverage` script to guide the new unit tests, without a threshold gate.

### Configuration and scripts

- **Add `erasableSyntaxOnly`.** `dev/scripts/` runs through Node's type stripping, so turning on `erasableSyntaxOnly` in `tsconfig.json` keeps source, tests, and scripts runnable the same way.
- **Avoid the shell in the build.** [build.ts](../../../../dev/scripts/build.ts) runs `npx tsc` with `shell: true` on Windows. Run `process.execPath` with `typescript/bin/tsc` resolved from `node_modules` instead. It also runs `chmod 755` on each asset's directory rather than on the assets, so check what that line is for. The consumer and smoke test helpers also pass arguments with `shell: true` on Windows, which the latest Node.js reports as deprecated. Run them through `cross-spawn`, as the source does.
- **Add one pre-commit command.** `AGENTS.md` asks for type checking, linting, formatting, and tests before each commit. Add `npm run check` to run all four, and point `AGENTS.md` at it.
- **Keep the managed files generated.** Change shared settings only through `.configra/config.json` and `node dist/cli/index.js update`, as `AGENTS.md` requires. Lefthook's repeated 12-line `exclude` lists are generated output for every consumer. Treat shortening them, such as with YAML anchors, as a product change for the next release, not part of this restructure.
- **Seal the package internals.** `package.json` has no `exports`, so every file under `dist/` can be imported by path and becomes public by accident. Before the first publish, add an `exports` map that exposes only `./package.json` and the published schemas.

### Continuous integration

- **Reuse the gates in the release.** `release.yml` repeats every CI step. Turn `ci.yml`'s jobs into a reusable workflow, call it from both, and keep only packing, the tarball smoke test, and publishing in the release job.
- **Widen the consumer path filter.** `consumer.yml` runs on `src/components/**` and `src/generator/**` but not `src/platform/package-managers/**`, which builds the npm and Composer commands it tests. Add `src/platform/**` and `package-lock.json`.
- **Keep the full smoke matrix.** All 9 cells of the OS and Node.js matrix build, pack, and install the CLI. Keep them all, so differences between Node.js 24 releases and the latest release surface in the packed CLI too.
- **Publish from a job that only publishes.** `release.yml` installs the development dependencies, builds, and packs in the job that holds `id-token: write`. Build, pack, and test the tarball in a job without the token, upload it as an artifact, and have the publish job download and publish that file.
- **Run the consumer installs before a release.** The gates require them before a public release, but `release.yml` doesn't run them. Call the consumer workflow from the release workflow.
- **Pin actions to commits.** The workflows reference actions by tag, such as `actions/checkout@v7` and `shivammathur/setup-php@v2`. Pin each to a commit SHA and let Dependabot update the pins.
- **Test the latest PHP.** `consumer.yml` pins PHP 8.5 as the latest version, and 8.6 is out. Move the pin to 8.6. The consumer tests passed locally on PHP 8.6.0 on 2026-11-30.
- **Cover the root dependencies with Dependabot.** `dependabot.yml` updates the dependency sets and the actions but not the root `package.json`, though its header says it covers the repository's tooling. Add the root directory. A dependency-set update also fails the tests until `npm run generate:ranges` and `npm run examples:update` run on its branch, so document those two steps in `AGENTS.md`.
- **Run the matrix after each milestone.** Local runs cover one platform and one Node.js release. Push after each milestone, so the matrix on PR #1 checks Linux, Windows, and the minimum Node.js release before the next milestone starts.
- **The consumer workflow has never passed.** Its Windows jobs failed in every completed run on PR #1, so the consumer gate has passed only on Linux and locally on macOS. Defect 18 causes the latest failures. Don't count the gate as met until all four cells pass.
- **Repository settings.** `main` has no branch protection or rulesets, so nothing requires CI before a merge. The `npm` environment that `release.yml` names doesn't exist yet, and GitHub creates it without protection on first use. The repository description still describes the earlier toolset, and there are no topics or security policy.

### Documentation

- The archived plan's [Filesystem structure](../archive/refactor-plan.md#filesystem-structure) lists `activate-hooks.ts`, `tests/fixtures/`, and `docs/`, none of which exist. The [target structure](#target-structure) below replaces it. Keep this plan's copy current as the work lands.
- The archived plan is 70 KB and is now the only description of the product behavior. After release, move the stable contract (JSON output, diagnostic codes, saved-config fields, and exit codes) into `docs/` as it proposes, so contributors don't need the archive.
- **README.** The logos use GitHub's `#gh-light-mode-only` and `#gh-dark-mode-only` fragments, which npm may not honor, so check the package page and fall back to one logo if both show. The paragraph that links the plans sits inside the installation section and has to go at release. The Development section lists linting and formatting but not type checking or tests. The file-naming sentence and the helper script names change with defect 5, and the CI example needs a pinned version.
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
  schemas/                     # Moved from generator/state/: config, state, and output schemas, and the emitter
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

Each milestone is one or more commits. Every commit must pass `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`, and leave `git diff --exit-code examples/` clean without running `npm run examples:update`. The exceptions are the milestone C commits whose fix changes a generated file. Run `npm run test:smoke` when a milestone moves files that the build copies or the CLI entry point loads, and `npm run test:consumer` when it touches renderers, install commands, or dependency sets. Push after each milestone and wait for the CI matrix on PR #1 to pass before starting the next.

1. [ ] **A. Repository cleanup.** The archive's `docs/issues.md` is already ported: of its 23 findings, only ISS-013 and ISS-017 still apply, as defects 14 and 15. First move the untracked `docs/reference/previous/` and `docs/TODO.md` out of the archive to `Assets/previous-toolsets/`, and every logo concept except `dev/assets/logos/electric-iris/` to `Assets/logos/`. `Assets/` is the folder beside `Repos/`, outside the repository, that already holds the owner's copy of `generated_images/`. Tag `ef6f930` as `archive/previous-code` and push the tag. Delete `dev/docs/references/previous-code/`, remove its exclusion from `.configra/config.json`, rebuild, and run `node dist/cli/index.js update`. Remove `test-project/`, and remove `.build/` with its `.gitignore` line and its exclusion. Add `dev/docs/references/removed-files.md` with one entry per removed path: what it held, the tag or commit that last contains it, the commit that removed it, the parts that might be worth recovering, and the command that brings it back. Use `git restore --source=archive/previous-code -- <path>` for the archived code. For the logo concepts and the `generated_images/` files that `155420c` and `3cb26b6` deleted, give the commit, `git fetch origin pull/1/head`, and the folder that holds the moved copies. Update `AGENTS.md` to point at the record instead of the archive.
2. [ ] **B. Guardrails.** Add the `import-x/no-restricted-paths` zones, initially allowing the existing `workflow.ts` exception. Add text-preview snapshots beside each example's `plan.json`, and the existing-project scenario snapshots under `tests/scenarios/`, so later moves can't change either. Assert that a second run after apply plans no changes for every example and scenario. Have `npm run examples:update` regenerate the scenarios too, exclude `tests/scenarios/` in `.configra/config.json`, and write the CRLF scenario's input files in the test. Assert the whole packed file list in the smoke test. Add `npm run check` and point `AGENTS.md` at it.
3. [ ] **C. Fixes.** Fix the [defects](#defects) one commit each, with the regression test written first. Start with defect 18, so the Windows consumer jobs can pass, then follow the listed order. Update a scenario snapshot only in the commit that fixes its defect. When a fix changes a generated file, as defects 5, 6, 11, 15, 18, 19, and 20 do, regenerate `examples/` and this repository's own Configra files in the same commit, and check that the diff shows only that change. The commit for defect 5 also updates this repository's entry files to import the new names. Skip the file-symlink tests on Windows and use junctions for directories. Update the config schema description, the README, and the `0.1.0` section of `CHANGELOG.md` where behavior changes. Finish with `npm run test:smoke` and `npm run test:consumer`.
4. [ ] **D. Shared definitions.** Add `ids.ts`, `constants.ts`, and `diagnostics.ts` at the `src/` root, and move every literal to them. Move the schemas to `src/schemas/` and derive the contract types from them. Remove the `available` flag and its diagnostic, and the other dead scaffolding. Rename the help `CommandSpec`, and add the `list` flag to the option table. Add typed config and state serializers. Add a diagnostic code reference to the README, and a unit test that it lists every catalog code.
5. [ ] **E. Workflow extraction.** Add the `ProjectReader` interface with its disk and memory sources, and move every project read outside `platform/` behind it. Move `workflow.ts` to `generator/` behind a `WorkflowRequest`, returning a `WorkflowResult`. Add `cli/request.ts`. Split `output.ts` and build the document from the result. Remove the layering exception from milestone B.
6. [ ] **F. Planner split.** Move `plan.ts` into `generator/plan/` one function at a time, starting with selections and removals, which have the fewest shared dependencies. Before each move, add that function's unit tests on the memory source. Have each planner return its results, plan each manifest in one pass, and record dependency changes as their fields are set. Replace the hand-written pointer decoding in the planner and the text preview with `fromPointer`.
7. [ ] **G. Remaining splits.** Split the wizard into its loop, step table, and error mapping, and replace the message rewriting with the catalog's wizard wording. Split `install.ts` into preflight, install, and hook activation. Split the PHP tools and move their assets, then run the smoke and consumer tests.
8. [ ] **H. Tests.** Add unit tests for the resolver, discovery, and each renderer on the memory source. Move shared project builders into `tests/fixtures/` and drop that directory's exclusion from `tsconfig.json`. Add the coverage script and use one report to find untested branches.
9. [ ] **I. Tooling, CI, and docs.** Add `erasableSyntaxOnly`, remove the shell from the build, and add the `exports` map, then run the smoke test. Reuse the CI gates in the release workflow, publish from a job that only publishes, call the consumer workflow before publishing, pin the actions to commits, and widen the consumer path filter. Move the consumer matrix to PHP 8.6, add the root `package.json` to Dependabot, and document the regeneration steps for a dependency-set update in `AGENTS.md`. Add type checking and tests to the README's Development section. Run the test helpers without a shell. Update this plan's target structure and `AGENTS.md`, and keep internal changes out of `CHANGELOG.md`, which ships in the package.
10. [ ] **J. Launch gates.** Rerun the [test and release gates](#test-and-release-gates) on the fixed and restructured code: the CI matrix, `npm run test:consumer`, the packed tarball's file list, and the documented quickstart from the tarball in a real terminal with real commits. The offline tests, the smoke matrix, and the Linux consumer jobs last passed on 2026-11-23, before the fixes and the restructure. The Windows consumer jobs have never passed, so this milestone needs the first run of that workflow with all four cells passing.
11. [ ] **K. First release.** The merge, the steps on npmjs.com, and the GitHub release are the owner's. Rewrite the `0.1.0` section of `CHANGELOG.md` as release notes and date it, and remove the plan links from `README.md`. Protect `main` so that the CI checks are required, and create the `npm` environment with a required reviewer, so the publish job waits for approval. Squash-merge PR #1 into `main` and wait for CI to pass there. Confirm `@cassidydc/configra` is still available on npm. On npmjs.com, add a trusted publisher for this repository with the workflow file `release.yml` and the environment `npm`, no more than 2 days before the release, because an unused configuration expires. npm's [documentation](https://docs.npmjs.com/trusted-publishers) describes adding one in an existing package's settings, so confirm that it can be added before the first publish. If it can't, publish `0.1.0` from the same workflow with a short-lived granular token stored as a secret in the `npm` environment, which keeps the tested tarball and the provenance. Then add the trusted publisher and delete the token. Create a GitHub release tagged `v0.1.0` on `main`, which runs `.github/workflows/release.yml` to test and publish the tarball.
12. [ ] **L. After the release.** Check the package page on npmjs.com, including how the README's logos render, and run `npx @cassidydc/configra@0.1.0 --version` from the registry. With the owner's confirmation, delete the `refactor` and `dev` branches on GitHub, which doesn't delete a merged branch in this repository. Move this plan to `dev/docs/plans/archive/`, point `AGENTS.md` at [next-release-plan.md](next-release-plan.md), and add an Unreleased section to `CHANGELOG.md`. Update the repository's description and topics on GitHub, and add a security policy. Move the stable contract into `docs/`, as [Documentation](#documentation) describes.

## Test and release gates

Carried over from the archived plan. Milestone J runs all of them before the first release.

| When                                    | Required checks                                                                                                                                                                                                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every PR                                | Type checking, linting, formatting, offline planner and CLI tests, and packed smoke tests on Linux, macOS, and Windows. Exercise the real installed `configra` executable or Windows shim from a clean consumer. Cover the minimum supported Node.js version.                    |
| When a preset or dependency set changes | Clean consumer installs using the generated manifests with the minimum and latest supported npm, Composer, and PHP versions. Run each affected check with passing and failing inputs. Verify the actual config the tool loads and exercise hook or build outputs where relevant. |
| Scheduled and before public releases    | Verify supported dependency ranges in a fresh consumer and repeat the documented quickstart. Use a real terminal for the wizard and real commits for hook activation, staged checks, and commit-message rules.                                                                   |

- Run the preset gate with `npm run test:consumer`. The `Consumer installs` workflow runs it on Linux and Windows with Node.js 24.15 and the latest release when a preset, the generator, or a dependency set changes, and weekly. It covers each JavaScript, TypeScript, and React combination, and the Composer and PHP cases.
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
- [ ] **Monthly: TypeScript 7 in the shipped ranges.** Next check on 2026-12-30. Both dependency sets ship `typescript` `~6.0.3`, and 7.0.2 is the latest release. Check whether `typescript-eslint` supports 7, and what Configra reports in a project that already declares 7. When the tools support it, move the shipped range, regenerate the ranges and the examples, update the README, and close this item.
  - 2026-11-29: `npm outdated` reports 7.0.2 as the latest release. Not tested yet.

## Non-goals

- Outside milestone C, changes to the CLI flags, JSON output, saved-config or state schemas, diagnostic codes, exit codes, or generated files. `examples/` must stay byte-identical except in the milestone C commits whose fix changes a generated file. Milestone D makes two exceptions: it removes the unreachable `SELECTION_TOOL_UNAVAILABLE` code and the state schema's `mode` field, which is never written.
- Full `.gitignore` syntax for exclusions. The first release accepts three forms and rejects the rest.
- Escaping glob and shell characters in package paths. The first release rejects those paths.
- Next-release features, including shortening the generated Lefthook exclusions.
- New runtime dependencies. The only new development dependency is `@vitest/coverage-v8`.
- Rewriting the `refactor` branch history. The squash merge keeps the images out of `main` instead.
- Reducing the CI matrix.

## Decisions

Recorded on 2026-11-29, and on 2026-11-30 where a date is given.

- **Timing.** Restructure before `0.1.0` and rerun the launch gates afterwards, so the first published release has the final internal layout.
- **Image history.** Squash-merge `refactor` into `main` so the stray images never reach `main`'s history.
- **Removed files.** Delete old files instead of archiving them in the tree, and record every removal in `removed-files.md`. Keep the previous code recoverable through the `archive/previous-code` tag on `ef6f930`. Changed on 2026-11-30 from a tag on the last commit before the cleanup, which would have put the deleted images in every clone.
- **Untracked files.** Decided on 2026-11-30. Move the earlier toolsets under the archive's `docs/reference/previous/` and its `docs/TODO.md` to `Assets/previous-toolsets/`, beside `Repos/`, before deleting the archive.
- **Logo set.** Keep `electric-iris/` and move the other concepts out of the repository, to `Assets/logos/`.
- **Smoke matrix.** Keep all 9 OS and Node.js cells.
- **Fix scope.** Fix every listed defect before `0.1.0`, in milestone C. Extended on 2026-11-30 to the defects the third review confirmed and added.
- **Release order.** Decided on 2026-11-30. Squash-merge into `main` first and release from `main`, so the `v0.1.0` tag and npm's provenance point at a commit on `main`, and the tag doesn't keep the branch history in every clone.
- **PHP fixes.** Decided on 2026-11-30. `lint:fix` follows each PHP_CodeSniffer version's exit codes. It fails on version 4 while unfixable problems remain, and passes on version 3, which doesn't report them.
- **Package paths.** Accept letters, digits, spaces, `.`, `_`, and `-` in each segment, and reject every other character with an error.
- **First publish.** Use trusted publishing if npm allows it for a package that doesn't exist yet. Otherwise publish `0.1.0` from the release workflow with a short-lived token, then switch.
- **Line endings.** Decided on 2026-11-30. Generate an owned `.gitattributes` line by default in `0.1.0`, moved up from the next release, so a Windows checkout passes the generated checks.
- **Ignored files.** Decided on 2026-11-30. The generated ESLint config honors the project's `.gitignore`, and Stylelint and the PHP tools follow where they support it.
- **Version stamps.** Keep the versioned `$schema` URL and `configraVersion`. A plan whose only differences are those stamps reports no changes.
- **Exclusions.** Accept a directory name, a directory path, and a file-name glob. Reject every other form with an error.
- **Configra's JavaScript files.** Name them `.mjs` in every project. Entry file names still follow the module type.
- **Commit-message default.** Default the mode to `off` when Lefthook isn't selected and nothing sets it.
- **Test order.** Write each planner module's unit tests before its function moves, not after the splits.
- **Shared modules.** Keep `ids.ts`, `constants.ts`, `diagnostics.ts`, and `schemas/` at the `src/` root, so `components/` never has to be imported by the modules it depends on.
