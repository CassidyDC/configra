# Finish and launch Configra 0.1.0

This plan covers everything left before `refactor` merges into `main` and `0.1.0` is published. It's the working plan. On 2026-12-25 it replaced the archived [release-plan.md](../archive/release-plan.md), combining what was still open there with the defects that a review of the whole branch found that day.

[next-release-plan.md](next-release-plan.md) still holds the work that waits until `0.1.0` is published. The decisions in the release plan and in the archived [rebuild-plan.md](../archive/rebuild-plan.md#decisions) still apply, except where [Decisions](#decisions) below replaces them.

## Current state

Recorded on 2026-12-29.

- **Step 7 passed on the current candidate on 2026-12-29.** The next step is the owner's merge in step 8. The gates ran again because on 2026-12-28 the owner asked for the stacked logo in the README, which is a shipped file.
- Every feature planned for `0.1.0` has landed on `refactor`. Steps 1 to 11 of the release plan are checked, and step 7 of this plan did the work of its step 12, the launch gates.
- Draft PR #1 merges into `main` without conflicts. Nothing is merged, staged, or published, and `@cassidydc/configra` isn't on npm yet.
- `npm run check` passes with 931 tests.
- Defects 1 to 49 are fixed, and WordPress CSS uses Stylelint 18.
- **The release candidate is `32c0dca`.** It replaced `d2339fb`, which replaced `4938d18`, the candidate that passed every gate on 2026-12-26. Only the logo in `README.md` differs between the shipped files of the three.
- The candidate before it, `b53491d`, passed every VM run on 2026-12-25, including `macos-quickstart`, but failed CI on Windows with defect 49. It replaced `143f628`.
- Configra's own gates passed on `32c0dca` on 2026-12-28. On 2026-12-29 Devella's stage 6 passed on it at Devella's commit `f9ad7cb`, the site fixture needed no change, and Devella's VM tests passed on the packed candidate. [Decisions](#decisions) has the full record.
- `d2339fb` passed Configra's own gates and Devella's stage 6, at Devella's commit `46f7557`. Devella's VM tests on its package passed on macOS and were stopped partway through Ubuntu, because `32c0dca` had replaced it.
- **Commit IDs changed on 2026-12-29.** This branch and Devella's `v3.0-refactor` were rebuilt to leave out files that don't belong in a public repository. Configra's commits since 2026-11-23 and Devella's since 2026-12-01 have new IDs, and this plan uses the new ones. The code and the shipped files are the same, so the recorded results still count, although the runs were on the old commits.
- **2026-12-29 verification review.** The [coordinated release verification record](../../references/release-verification.md) maps the original and rewritten commit IDs, confirms the relevant trees and summarizes the recorded results. The exact current candidate is `32c0dcad51585ca1efa36fb1bdea26c29d57c277`. The review came before Devella repeated its stage 6 on this candidate. No fresh tests ran during the review. The latest CI at `ec582bf` had one canceled macOS/Node latest cell with no runner or executed steps ([52458149523](https://github.com/CassidyDC/configra/actions/runs/52458149523)); all 11 [consumer jobs passed](https://github.com/CassidyDC/configra/actions/runs/52458149525). Require passing CI on the applicable PR head before readiness. The review is not an owner approval or a gate waiver.

## Progress

Check a step when its verification passes, and add the date. The first unchecked box is the step to work on.

- [x] 1. Adopt this plan (2026-12-25)
- [x] 2. Protect the project's files
- [x] 3. Stop checks that pass without checking (2026-12-25)
- [x] 4. Fix setups that break (2026-12-25)
- [x] 5. Fix the smaller defects (2026-12-25)
- [x] 6. Move WordPress CSS to Stylelint 18 (2026-12-25)
- [x] 7. Pass the launch gates (2026-12-29 on `32c0dca`; the earlier candidate `4938d18` passed on 2026-12-26)
- [ ] 8. Merge into `main` (owner)
- [ ] 9. Publish `0.1.0` (owner)
- [ ] 10. Follow up after the release

## How to work through the steps

- Work in order. Steps 2 to 6 all change shipped files, so they come before the candidate is named, and the gates then run once.
- Stop before step 8. Before that, stop only for a decision that is the owner's and would be costly to undo. Otherwise decide, record the decision under [Decisions](#decisions) in the same commit, and continue.
- Fix each numbered defect in its own commit. Write the regression test first and see it fail. Check the defect's box in the commit that fixes it.
- Run `npm run check` before each commit. When a fix changes a generated file, also run `npm run examples:update`, then `npm run build` and `node dist/cli/index.js update` for this repository's own setup, and check that the diff shows only that change.
- Update the README and the `0.1.0` section of `CHANGELOG.md` where documented behavior changes. The changelog describes what `0.1.0` does, so a fix to unreleased code needs no entry of its own.
- After each of steps 2 to 6, run `npm run test:vm`, and `npm run test:vm -- ubuntu-minimum` when a PHP tool or a Composer package changed. Check the step's box when they pass, then push.
- Never run `npm run test:smoke`, `npm run test:consumer`, or an install on the development Mac. Don't run Configra's and Devella's VM tests at the same time, because together they need more memory than the Mac has.
- Read the CI and consumer results for each push before checking the next step's box, because they are the only Windows coverage. Don't push while the consumer workflow runs, because a new push cancels it.
- When only macOS cells fail and none of them got a runner, rerun them with `gh run rerun <run-id> --failed`. That is a runner shortage, not a test failure.
- When a fix changes a flag, the JSON output, a schema, a diagnostic code, an exit code, or a generated file that a Devella site uses, tell Devella's agent the commit.
- When work stops in the middle of a step, save a handoff note that lists what's done, what's left, and any test run to repeat. A VM run ends with the session that started it, so record its result as soon as it finishes.

## Steps

### 1. Adopt this plan

The owner approved this step on 2026-12-25.

- [x] Move `release-plan.md` to `dev/docs/plans/archive/` with a note at the top that says it's archived and that this plan replaced it. Fix its relative links, and the links to it in this file and in [next-release-plan.md](next-release-plan.md).
- [x] Leave a short file at its old path that links to the archived copy and keeps a `Recurring checks` heading, because the archived rebuild plan links to both and isn't edited.
- [x] Point the "Project context" and "Continuing the plan" sections of `AGENTS.md` at this file, and name step 8 as the place to stop.
- [x] Record the owner's answers so far under [Decisions for the owner](#decisions-for-the-owner).
- [x] Delete the two stopped VM clones that the cut-off run left behind, `configra-test-b2936cd6-ubuntu` and `configra-test-b4b6ad1f-macos`.

**Verify:** `npm run check` passes, and every relative link in the moved and edited files resolves.

### 2. Protect the project's files

These defects change or lose something the user wrote, or run a program the user didn't choose. Fix [defects 1 to 5](#files-and-programs).

**Verify:** each regression test passes, and `init` on a project with its own `.gitattributes`, `.gitignore`, and requirements file changes nothing in them except the entries it adds.

### 3. Stop checks that pass without checking

A check that skips files and exits with 0 is worse than one that fails. Fix [defects 6, 7, and 26](#checks-that-pass-without-checking).

**Verify:** a consumer case installs the PHP tools in a checkout below a directory named `build`, breaks one file, and expects each PHP check to fail. A staged-file test does the same for a Markdown file below `app/(marketing)/`.

### 4. Fix setups that break

Each of these is an ordinary project where Configra's setup fails or the next command does. Fix [defects 8 to 16 and 25](#setups-that-break).

**Verify:** for each project shape, `init` succeeds, `update --dry-run --exit-code` then exits with 0, and the generated checks pass on clean files and fail on broken ones.

### 5. Fix the smaller defects

Fix [defects 17 to 24](#smaller-defects). They go in now because the gates have to run again anyway. The owner can move any of them to [next-release-plan.md](next-release-plan.md) instead.

**Verify:** each regression test passes, and the scenarios that end successfully still plan no changes on a second run.

### 6. Move WordPress CSS to Stylelint 18

`@wordpress/stylelint-config` 28.0.0 was released on 2026-12-16 and requires Stylelint 18, which settles the release plan's monthly check. The WordPress packages moved together, so move their ranges together in `dev/dependency-sets/npm/wordpress/`:

| Package                       | Shipped    | Move to   |
| ----------------------------- | ---------- | --------- |
| `stylelint`                   | `^17.16.0` | `^18.1.0` |
| `@wordpress/stylelint-config` | `^27.2.0`  | `^28.0.1` |
| `@wordpress/scripts`          | `^37.3.0`  | `^38.0.1` |
| `@wordpress/eslint-plugin`    | `^28.2.0`  | `^30.0.1` |

- [x] Read the release notes of `@wordpress/scripts` 38 and `@wordpress/eslint-plugin` 29 and 30 for breaking changes that affect the generated configs. `@wordpress/scripts` 37 depends on Stylelint 17 and 38 on Stylelint 18, so the two can't be split.
  - 2026-12-25: nothing in the generated configs has to change. They don't use the stylistic presets, whose rules were renamed. `@wordpress/stylelint-config`'s own rules are the same, and the five new ones come from `stylelint-config-recommended` 19. ESLint gains `i18n-plural-placeholder` as an error and two warnings, and `valid-sprintf` reports more. The Webpack config of `@wordpress/scripts` changed only for a custom blocks manifest path.
- [x] Run `npm run generate:ranges` and `npm run examples:update`, and update the tests that name the old ranges, in `tests/integration/launch-additions.test.ts` and `tests/integration/updates.test.ts`.
- [x] Remove the README's "Stylelint 17 for WordPress CSS" section, and correct any other text that says the two standards use different versions.
- [x] Update the README's ESLint 10 known issue if the install changes. `@wordpress/eslint-plugin` 30.0.1 still depends on the same three plugins, so the expected `npm ls` report should stay as it is.
  - 2026-12-25: the report is the same in the VMs, so the README didn't change.

**Verify:** in the VMs, a clean WordPress install passes npm's normal peer checks for Stylelint, the default config reports the same problems as before apart from the rules that version 28 added, and the `scss` config loads and reports a broken `.scss` file. The `wp-scripts` build cases pass.

These passed in the VMs on 2026-12-25, with one difference: the reported problems were compared by reading the source of both published configs, not by linting the same files with both versions.

### 7. Pass the launch gates

Do these in order, from a clean checkout, so every result belongs to one candidate commit. Use the [verification record](../../references/release-verification.md#remaining-local-verification) for the precise candidate, commands and recorded evidence. Keep the four outstanding integration checkboxes open until the new results are recorded; a history rewrite alone does not restart Configra's already-passed candidate gates.

- [x] **Run the recurring checks that are due**, so a range change lands before the candidate is named. Done on 2026-12-25, and no range changed.
- [x] **Bring the quickstart up to date.** If the wizard's questions changed, update the README quickstart, `dev/scripts/quickstart.sh`, and `dev/scripts/quickstart-wizard.exp` to match. Checked on 2026-12-25: the questions haven't changed since `143f628`.
- [x] **Name the candidate** under [Current state](#current-state), push it, and tell Devella's agent the commit. `4938d18` was named on 2026-12-25, `d2339fb` on 2026-12-27, and `32c0dca` on 2026-12-28.
- [x] **Run Configra's gates on the candidate:** the archived plan's [test and release gates](../archive/rebuild-plan.md#test-and-release-gates), which are `npm run check`, `npm run test:vm`, `npm run test:vm -- ubuntu-minimum`, `npm run test:vm -- macos-quickstart`, and the CI and consumer workflows on PR #1 with every cell passing. Passed on `4938d18` by 2026-12-26, on `d2339fb` on 2026-12-27, and on `32c0dca` on 2026-12-28. The workflows ran on `e2bed52`, which has the same shipped files: CI run 52256916386, on its third attempt because GitHub had no free macOS runner, and consumer run 52256916203.
- [x] **Get Devella's stage 6 result.** Devella captures its fixtures from the candidate, runs stage 6 with `--configra-commit <candidate>`, and names the Devella commit where it passed. Passed on `4938d18` on 2026-12-26 at `66b0d54`, on `d2339fb` on 2026-12-27 at `46f7557`, and on `32c0dca` on 2026-12-29 at `f9ad7cb`.
- [x] **Check the Devella site fixture.** Compare `tests/fixtures/wordpress.ts` with the site that Devella creates at that commit. If they differ, update the fixture, run `npm run examples:update`, commit that alone, and run the gates that read it again. The fixture isn't shipped, so the candidate stays. Two differences are deliberate: the fixture answers the commit-message question with `conventional`, and its `tooling` section holds the Site scope in the nested scenario too. Checked on 2026-12-26: Devella's source is the same at `66b0d54` as at `cd4942f`, which the fixture follows. Checked again on 2026-12-28: it's also the same at `46f7557`, and of Devella's captured files only `source.json` differs, by the candidate's commit. Checked on 2026-12-29 with the same result at `f9ad7cb`, so the fixture stays as it is.
- [x] **Run Devella's tests on the packed candidate.** Run `npm run build` and `npm pack` in a clean checkout of the candidate, and record the tarball's SHA-256. Then run `npm run test:vm -- --configra <tarball>` in a clean checkout of Devella at the commit it named, with no Configra VM running. Passed on `4938d18` on 2026-12-26 and on `32c0dca` on 2026-12-29.
- [x] **Record the result** as a dated decision with the candidate's commit, Devella's commit, the SHA-256, and the workflow runs. Recorded on 2026-12-26 for `4938d18` and on 2026-12-29 for `32c0dca`.

These rules hold for the whole step:

- A change to a shipped file makes a new candidate, and the step starts again at "Name the candidate". Shipped files are `dist/`, `package.json`, `README.md`, `LICENSE`, and `CHANGELOG.md`. The release date in step 8 is the only exception.
- A change only in Devella that touches what its gate runs needs only the last three gates again: the fixture, the packed candidate, and the record.
- The Devella gate is required, and only the owner can waive it. If it fails for a reason on Devella's side, finish the other gates, leave this step unchecked, and record what blocks it.

### 8. Merge into `main` (owner)

- [ ] Set the release date in the `0.1.0` section of `CHANGELOG.md`, push it, and wait for CI to pass on the new head.
- [ ] Confirm PR #1's description reflects the final evidence and remaining owner actions. The 2026-12-29 review provides an updated description; do not mark the PR ready before step 7 passes.
- [ ] Protect `main` and require the CI jobs chosen under [Decisions for the owner](#decisions-for-the-owner). Don't require the `Consumer installs` jobs, because their path filter skips most pull requests, which would then wait forever.
- [ ] Mark the PR ready and squash-merge it. Write the squash commit's message by hand, because GitHub fills it with the messages of all the branch's commits.
- [ ] Wait for CI to pass on `main`, and note the squash commit.

### 9. Publish `0.1.0` (owner)

- [ ] Create the `npm` environment on GitHub with a required reviewer.
- [ ] Confirm that `@cassidydc/configra` is still available on npm.
- [ ] Create a short-lived, stage-only granular token on npmjs.com for the `@cassidydc` scope, and store it as the `NPM_STAGE_TOKEN` secret in the `npm` environment.
- [ ] Check that `CHANGELOG.md` has the release date, because the workflow checks only that the section exists. Then create a GitHub release tagged `v0.1.0` on the squash commit, which runs `.github/workflows/release.yml`.
- [ ] Approve the `npm` environment's deployment once the pack job has passed. If a macOS job never got a runner, rerun the failed jobs first.
- [ ] Check the staged package on npmjs.com, including its provenance.
  - If only the provenance is missing, approve the package anyway and say so in the release notes. Trusted publishing adds it from the next release.
  - If anything else is wrong, run `npm stage reject <stage-id>`, delete the release and its tag, fix the problem through a pull request to `main`, run step 7's gates on it when it changes a shipped file, and release again.
  - If the workflow fails before it stages anything, check on npmjs.com that nothing was staged. Then rerun the failed jobs, or delete the release and its tag and release again from the fix.
- [ ] Approve `0.1.0` with 2FA, and run `npm view @cassidydc/configra@0.1.0`.
- [ ] Revoke the token and remove the `NPM_STAGE_TOKEN` secret, also when the release is put off.

### 10. Follow up after the release

- [ ] Check the package page on npmjs.com, with the system in light and in dark mode, because npm may treat the README's `<picture>` logo differently from GitHub. Then run `npx @cassidydc/configra@0.1.0 --version` in a Tart VM.
- [ ] Tell Devella's agent that `0.1.0` is on the registry, so its stage 7 can start.
- [ ] With the owner's approval, delete the `refactor` and `dev` branches on GitHub.
- [ ] Move the open recurring checks, defects, and decisions to [next-release-plan.md](next-release-plan.md), which becomes the working plan. Give it a current state and rules for working through it, archive this plan, and update `AGENTS.md`.
- [ ] Add an Unreleased section to `CHANGELOG.md`.
- [ ] Update the repository's description and topics on GitHub, and add a security policy.
- [ ] Move the stable contract into `docs/`: the JSON output, diagnostic codes, saved-config fields, and exit codes.

## Defects

Found on 2026-12-25 by three independent reviews and a second check. Each one was reproduced twice against throwaway projects, by a reviewer and again while this plan was written, unless its entry says otherwise. A suggested fix is a starting point, and the regression test decides.

### Files and programs

- [x] **1. The `.gitattributes` rule overrides the project's own rules.** Fixed on 2026-12-25. `editLines` in `src/generator/edits.ts` appends `* text=auto eol=lf`, and Git uses the last match for each attribute. An earlier `*.bat text eol=crlf`, `*.pdf binary`, or `/fixtures/** -text` stops applying, and the `git add --renormalize .` that Configra recommends then rewrites those files. `init` exits with 0 and reports no conflict.
  - **Fix:** put Configra's rule at the top of `.gitattributes`, so the project's rules win. Leave `.gitignore` and `.prettierignore` as they are. The lines Configra adds to `.gitignore` left a project's negated patterns working.
- [x] **2. Files that aren't UTF-8 are corrupted.** Fixed on 2026-12-25. `src/platform/project.ts` decodes every file as UTF-8 and writes the result back. A UTF-16 `requirements-dev.txt`, which Windows PowerShell 5.1 creates, becomes unreadable, and a Latin-1 `.gitignore` loses its accented characters. `init` exits with 0.
  - **Fix:** decode strictly, and stop before any write with `PLAN_PATH_UNREADABLE` and a message that names the encoding problem. Keep the byte-order mark, which the edits preserve today. A file that Configra only looks at shouldn't stop the run.
- [x] **3. A rerun after an interrupted run claims the user's own entries.** Fixed on 2026-12-25. The pending-run marker in `src/generator/apply.ts` lists every planned path, and `isPending` then lets the next run claim any matching line, manifest field, or setting in those files. In a test that failed before its first write, a later `update` deleted the user's own `.gitignore` lines, `prettier` dependency, and VS Code recommendations.
  - **Fix:** record in the marker which entries the run adds to each shared file, and claim only those. An entry that was there before the run is never one of them. When a marker is already pending, keep its entries.
- [x] **4. The generated file helpers follow symbolic links out of the project.** Fixed on 2026-12-25. `src/components/tools/assets/files.mjs` and `src/components/tools/php/assets/php-lint.mjs` walk directories with `statSync`. With a link to a directory outside the project, `npm run format` rewrote a Go file there. The reviewer also saw a link to a parent directory stop the shell check with `ELOOP`, and two such links hang the PHP syntax check.
  - **Fix:** skip symbolic links to directories while walking.
- [x] **5. On Windows, Configra may run a program from the project directory.** Fixed on 2026-12-25. `src/platform/process.ts` starts programs in the project's directory through `cross-spawn` 7, whose `which` 2.0.2 searches the current directory before `PATH`. A `git.exe` or `npm.cmd` in a checkout would then run, even in a dry run. This comes from reading the code and simulating the lookup, so confirm it in CI's Windows cells first.
  - **Fix:** resolve each program from `PATH` alone. `cross-spawn` 8 no longer depends on `which`, so check whether it already does that. Also decide whether a dry run should start the project's own `.venv` interpreter to read its version, and document the answer.

### Checks that pass without checking

- [x] **6. The PHP tools skip every file when a parent directory matches an exclusion.** Fixed on 2026-12-25. `phpPatterns` in `src/components/exclusions.ts` writes patterns such as `*/build/*`, which PHP_CodeSniffer and PHPStan match against absolute paths. In a checkout below a directory named `build`, `lint:phpcs` and `lint:phpstan` find no files and exit with 0. The PHP compatibility check uses the same patterns. Some CI services check projects out below such a directory, though that wasn't checked.
  - **Fix:** a directory above the project must never count, for every exclusion form. For a directory name, PHP_CodeSniffer accepted `<exclude-pattern type="relative">^(*/)?build/*</exclude-pattern>`, and PHPStan accepted `../build/*` with `../*/build/*` in the reviewer's whole-project run.
  - **Limit found:** PHP_CodeSniffer 3.13.5 matches a relative pattern from each directory it's given. The pattern for a path such as `/docs/api/` therefore works when the ruleset names the whole project, and misses when it names `docs` itself, as a site's ruleset names each plugin. Cover the whole project, a site's selected directories, a nested package, and staged files with both PHP_CodeSniffer versions.
  - **Also:** `src/components/tools/php/assets/php-tool.mjs` turns PHPStan's "No files found to analyse" into a pass. Let it pass only when the project has no PHP files to check.
- [x] **7. The staged Markdown check skips some file names.** Fixed on 2026-12-25. `markdownlint-cli2` reads its arguments as globs, so a staged `app/(marketing)/NOTES.md` is reported as `Linting: 0 files` and passes. The reviewer saw the same for names that start with `#` or `!`. CSpell appears to have the same problem, from reading its source.
  - **Fix:** pass each staged file as a literal path. `markdownlint-cli2` reads an argument that starts with `:` as one, which Lefthook can't add to `{staged_files}`, so the command probably needs a generated helper.
- [x] **26. The staged TOML checks skip some file names.** Fixed on 2026-12-25. Found by the consumer test for defect 7, on macOS. Tombi reads a path that has `*`, `?`, `[`, or `]` as a glob, so a staged `config/[id].toml` is reported as `No files linted` and passes.
  - **Fix:** run Tombi through the helper from defect 7. Tombi has no form for an exact path, so the helper escapes the characters its globs use.

### Setups that break

- [x] **8. An npm workspace pattern that covers a PHP-only package breaks every `update`.** Fixed on 2026-12-25. `init --layout nested --package packages/api` saves the path and creates `packages/api/package.json`, which makes the directory a registered workspace. `update` then stops with `SELECTION_WORKSPACE_BY_PATH` from `resolveWorkspaces` in `src/generator/workflow.ts`. Following its advice drops the package's saved overrides, turns it into a `node` package, and deletes its PHP configuration.
  - **Fix:** have `init` save the name that the directory gets as a workspace, and keep a package's overrides when its selection changes from the path to the name.
- [x] **9. PHPStan always fails with `phpstan/extension-installer`.** Fixed on 2026-12-25. `src/components/tools/php/phpstan.ts` includes the WordPress extension that the installer already loads, so its services are registered twice. WordPress projects often use the installer. Larastan is included the same way, which only the reviewer read.
  - **Fix:** include the extension from a generated PHP config, as `.configra/phpstan-scan.php` is, and only when the installer's `GeneratedConfig` doesn't cover it. The committed files then stay the same on every machine.
- [x] **10. The commit-message hook blocks commits when the path has a space.** Fixed on 2026-12-25. In a linked worktree or a submodule, Git passes an absolute message path, and `src/components/tools/lefthook.ts` writes `{1}` without quotes. Every commit there fails with `ENOENT`. `src/components/tools/commitlint.ts` passes `{1}` the same way, which wasn't run.
  - **Fix:** quote `{1}` in both commands, and test them on Windows too.
- [x] **11. A pnpm project fails its first check.** Fixed on 2026-12-25. `src/components/tools/prettier.ts` ignores only `package-lock.json` and `composer.lock`, so `format:check` fails on `pnpm-lock.yaml` right after `init`. The generated workflow also runs `npm ci`, which needs a `package-lock.json`.
  - **Fix:** add `pnpm-lock.yaml` and `npm-shrinkwrap.json` to `.prettierignore`. Prettier doesn't format `yarn.lock` or `bun.lock`. Warn when `github-actions` is selected in a project that uses another package manager.
- [x] **12. The generated workflow can't install Go tools for an older Go.** Fixed on 2026-12-25. `actions/setup-go` sets `GOTOOLCHAIN=local`. With `go 1.24` in `go.mod`, `go install` then refuses shfmt 3.15.0, which needs Go 1.26, and actionlint 1.7.12, which needs 1.25. The version check was reproduced locally and the action's source was read, but no workflow ran.
  - **Fix:** run both commands with `GOTOOLCHAIN=auto`. The consumer workflow uses the stable Go, so add a case with an older `go.mod`.
- [x] **13. The wizard replaces saved selections with defaults.** Fixed on 2026-12-25. When the first plan has a `SELECTION_*` error, `src/cli/prompts/wizard.ts` starts from the preset's defaults and says nothing. After a selected plugin was deleted, accepting the prompts of `update --interactive` replaced the saved languages, standards, tools, packages, and commit mode. A misspelled `--tools` value drops every flag the same way.
  - **Fix:** keep every valid selection and name what was dropped. Stop on an invalid flag value, as a run without the wizard does.
- [x] **14. The advice after a failed `update` doesn't work.** Fixed on 2026-12-25. `applyPhases` in `src/generator/workflow.ts` says to run `configra update` whenever a saved config exists, even when this run hadn't written its new selections yet. That command then stops on conflicts with files that Configra itself wrote. Repeating the original command works. The reviewer also found that "Save config only" in the wizard deletes the pending marker, so Configra loses track of what the interrupted run wrote.
  - **Fix:** advise the same command until this run has written the config, and keep the marker when only the config is saved.
- [x] **15. An interrupted run loses the pending Composer packages.** Fixed on 2026-12-25. `src/generator/plan/index.ts` takes `pendingComposer` from the current run's changes, and the state is written last. If the run stops after it writes `composer.json`, the retry sees no change, and `update --install` plans `composer install` against a lockfile that lacks the new packages. No Composer command was run.
  - **Fix:** keep the pending packages in the marker, with defect 3.
- [x] **16. Go can't pass its format check with the `crlf` setting.** Fixed on 2026-12-25. The `.gitattributes` rule checks `.go` files out with CRLF, and gofmt accepts only LF. Only the reviewer reproduced this.
  - **Fix:** add `*.go text eol=lf` when Go is selected, and check whether shfmt needs the same for shell scripts.
- [x] **25. PHPStan fails after a scanned plugin or theme is deleted.** Fixed on 2026-12-25. Found while fixing defect 9. PHPStan caches the resolved configuration by the content of the config files, and `.configra/phpstan-scan.php` lists whichever directories exist. After a run, a deleted directory stops the next one with `Path … does not exist`, and an added one isn't scanned. It was reproduced with PHPStan 2.1.42, and only a changed environment or a cleared cache helps.
  - **Fix:** have the scan file set PHPStan's `tmpDir` too, with a directory for each set of scanned paths.

### Smaller defects

- [x] **17. Removing `github-actions` but keeping `actionlint` takes two updates.** Fixed on 2026-12-25. `hasWorkflows` in `src/generator/resolve.ts` counts the workflow file that the same run deletes, so `lint:actions` stays and the next dry run reports drift.
- [x] **18. An open PHP requirement is saved as version `0.0`.** Fixed on 2026-12-25. `majorMinor` in `src/generator/wordpress.ts` turns `"*"` or `"<9"` in `composer.json` into `0.0`. Use the default target, as for a missing requirement. The reviewer also saw `^8.0|^7.4` read as 8.0 instead of 7.4.
- [x] **19. Deselecting a nested plugin in the wizard leaves drift.** Fixed on 2026-12-25. Its entry stays under `wordpress.packages`, and the next dry run exits with 3. The same code ignored a text domain or prefix typed in the wizard for a plugin that is an npm workspace.
- [x] **20. A tool that is removed and added back loses track of its entry file.** Fixed on 2026-12-25. `src/generator/plan/entries.ts` doesn't record an existing entry file that already loads Configra's file. When the module type changes later, the user's edited `eslint.config.mjs` raises a `competing-config` conflict, and `replace` deletes it.
- [x] **21. A dry run accepts a package that the real run refuses.** Fixed on 2026-12-25. `validatePackages` in `src/generator/workflow.ts` checks only the selected directory. A package below a symbolic link or below another Git repository passes the preview, and the run then stops with `APPLY_UNSAFE_PATH`. Report it while planning, with the existing `SELECTION_PACKAGE_*` codes.
- [x] **22. Two runs can take the same stale lock.** Fixed on 2026-12-25. `createLock` in `src/generator/apply.ts` checks for a stale lock and deletes it in separate steps, so one run can delete the lock that another has just created. It needs a crash followed by runs that start together. With eight processes started at once on a stale lock, more than one took it in 36 of 40 rounds before the fix, and in none after it.
- [x] **23. A new language adds no tools and says nothing.** Fixed on 2026-12-25. `update --languages javascript,css,php` in a Node.js project saves the languages and leaves CSS and PHP unchecked, because the saved tool list wins. Keep that rule, warn, and name the default tools to add.
- [x] **24. Some messages and docs are wrong.** Fixed on 2026-12-25.
  - `init --help` names only some of the presets that stop with `INIT_PRESET_DETECTED`.
  - The output schema's `discovery.packages` description leaves out `go.mod`, `Cargo.toml`, and Xcode projects.
  - The `STATE_INVALID` message says that deleting `state.json` lets Configra rebuild it, but the rebuilt state owns only `lefthook-project.yml`.
  - The README says Configra creates `vite-assets.php` once, but a deleted one is created again.

### Found by the review of the fixes

An independent review of the fixes for defects 6 to 26, on 2026-12-25, found these. Defects 27 to 36 came in with the fixes, and 37 is partly older. Fix them before step 7.

- [x] **27. Selecting `api` and `packages/api` together drops one of them.** Fixed on 2026-12-25. With the workspace pattern `packages/*`, `packages/api` gets the name `api`, and the directory `api` then resolves to it. `init` sets up one of the two and says nothing, and a later `update` deletes the other's tooling.
- [x] **28. A site that goes back to the single layout can't update.** Fixed on 2026-12-25. The nested layout saves a plugin that becomes a workspace under its name. After `update --layout single`, the user deletes the plugin's leftover `package.json`, as the note says, and `update` then stops with `SELECTION_PACKAGE_NOT_FOUND`.
- [x] **29. A site whose `wp-content` is its own repository is refused.** Fixed on 2026-12-25. The check from defect 21 also covers the single layout, which writes nothing in the selected directories and worked before.
- [x] **30. An exclusion without a wildcard stops PHPStan.** Fixed on 2026-12-25. A saved `_ide_helper.php` becomes the pattern `../_ide_helper.php`, which PHPStan reads as a path that must exist.
- [x] **31. The LF rules don't apply when the CRLF rule is already in `.gitattributes`.** Fixed on 2026-12-25. New lines go to the top of the file, and Git uses the last match, so `* text=auto eol=crlf` below them wins.
- [x] **32. The wizard stops before it asks which plugins to check.** Fixed on 2026-12-25. `init --interactive --project wordpress-site --add-tools phpstan` exits with `SELECTION_TOOL_NOTHING_TO_CHECK`.
- [x] **33. With the `crlf` setting, PHP_CodeSniffer and Pint ask for opposite line endings.** Fixed on 2026-12-25. `.configra/phpcs.xml` still requires CRLF for the files that defect 16 keeps at LF for Pint.
- [x] **34. PHPStan fails when the only PHP files are dot files.** Fixed on 2026-12-25. `php-tool.mjs` counts `.php-cs-fixer.dist.php` as a file to check, and PHPStan skips it.
- [x] **35. The staged Markdown check covers files that `lint:md` ignores.** Fixed on 2026-12-25. A path that starts with `:` skips `markdownlint-cli2`'s `.gitignore` filter, so a file added with `git add --force` can block a commit.
- [x] **36. A comment can make Configra adopt a file that doesn't load its rules.** Fixed on 2026-12-25. Any mention of `./.configra/eslint.mjs` counts as loading it.
- [x] **37. Repeating an interrupted run can fail or change a package's preset.** Fixed on 2026-12-25. The `package.json` that the first run wrote makes the directory a workspace, so its path is refused, and makes a PHP package look like a Node.js one.

### Found by the second review of the fixes

Another independent review, of the fixes for defects 27 to 37, found these on 2026-12-25. Defects 38 to 41 came in with the fixes, or were only partly fixed, and 42 is older. Fixing 42 turned up 43.

- [x] **38. The saved name of a workspace can come to mean another directory.** Fixed on 2026-12-25. Since defect 8, a directory that becomes a workspace is saved under its folder name. After its `package.json` is deleted, or a run stops before it writes the state, that name can match a directory or another plugin or theme, and `update` moves the tooling there without a warning.
  - **Fix:** save the path when the name is only the folder's, and let a path always mean its directory.
- [x] **39. The LF rules land in the wrong place in `.gitattributes`.** Fixed on 2026-12-25. With defect 31's fix, an added LF rule can go below the project's own `fixtures/*.sh -text` and override it. It still goes above a CRLF rule that is spelled differently, such as `* eol=crlf`, which then wins.
- [x] **40. Text that looks like a comment hides Configra's file.** Fixed on 2026-12-25. With defect 36's fix, `<exclude-pattern>/*/legacy/*</exclude-pattern>` before the reference in `phpcs.xml.dist` reads as the start of a comment, so Configra reports a conflict.
- [x] **41. The staged Markdown check skips files that `lint:md` checks.** Fixed on 2026-12-25. With defect 35's fix, it also skips what `.git/info/exclude` matches, and what `.gitignore` matches when the project turns that option off.
- [x] **42. PHP_CodeSniffer asks for CRLF in a nested package when the root uses Pint.** Fixed on 2026-12-25. With the `crlf` setting, the root's `*.php text eol=lf` also covers the package, whose ruleset and `.editorconfig` still say CRLF.
- [x] **43. A nested package with a line ending of its own can't pass its checks.** Fixed on 2026-12-25. A package's `formatting` can set `endOfLine`, but `.gitattributes` has only the root's rule for every file, so Git checks the package's files out with the line ending its checks refuse.
  - **Fix:** add a rule for the package's directory when its line ending differs from that of the directory around it.

### Found by the third review of the fixes

An independent review of the fixes for defects 38 to 43 found these on 2026-12-25. Defects 45 to 47 came in with the fixes. The fix for 38 caused most of 44.

- [x] **44. A directory or file with a workspace's own name stops every run.** Fixed on 2026-12-25. With `packages/docs-site` named `docs` and selected as `docs`, adding `docs/` at the root stops `update`, and following the error's advice drops the package's settings. On macOS, adding `Docs/` moves the tooling there without a warning. A deleted `api/` still hands its tooling to an unselected `packages/api`.
  - **Fix:** read a saved entry as the directory that the state records for it, and accept the workspace's path where its name is unclear.
- [x] **45. The staged Markdown check skips some accented names on macOS.** Fixed on 2026-12-25. Git lists `café (draft).md` composed, and the file system may store it decomposed, so the escaped glob matches nothing and the hook passes.
  - **Fix:** pass each file's name as the file system spells it.
- [x] **46. A YAML `.stylelintrc` is read with JavaScript comment rules.** Fixed on 2026-12-25. A commented-out `extends` counts as loading Configra's file, so its settings never apply and nothing says so.
- [x] **47. An added LF rule can still override the project's `-text` rule.** Fixed on 2026-12-25. When `fixtures/*.sh -text` sits above the project's own `* eol=crlf`, the LF rule has to go below both, and its `text` turns the conversion back on.
  - **Fix:** set only `eol`, which leaves `-text` in charge.
- [x] **48. The wizard can't give a site's npm workspace its own setup.** Fixed on 2026-12-25. Found while fixing 44, and older than the fixes. For a site, the wizard lists `wp-content/plugins/shop` by its path, and the nested layout then refuses the path because the workspace is named `@acme/shop`. No answer offers the name.
  - **Fix:** offer a site's workspaces the way other projects' are offered, and read the plugin's headers from its directory.

### Found by CI on Windows

- [x] **49. The commit-message hook still fails on Windows when the path has a space.** Fixed on 2026-12-25. The fix for 10 quotes `{1}` with double quotes. On Windows, Lefthook 2.2.2 puts the whole command between double quotes without escaping it, so the path is cut off at the first space, and every commit in such a linked worktree or submodule fails. The same goes for any other quoted argument of a hook command. CI found it at `b53491d`.
  - **Fix:** use single quotes in hook commands. Package scripts keep double quotes, because `cmd.exe` runs them on Windows.

## Recurring checks

Run these on schedule and at the start of step 7. A check reads registry metadata and release notes, and anything it has to install runs through `npm run test:vm`. Before step 8, land a range change on `refactor` in a commit of its own and restart step 7 if a candidate was already named. After the merge, leave it for the next release unless `0.1.0` can't ship without it.

- [ ] **Monthly: ESLint 10 support in the plugins that `@wordpress/eslint-plugin` and `eslint-config-next` bundle.** Next check on 2027-01-25. When one of them supports ESLint 10, check what a clean install resolves, and update the README's known issue and the expected `npm ls` report in `tests/consumer/combinations.test.ts` and `tests/consumer/nextjs.test.ts` together.
  - 2026-12-25: `eslint-plugin-react` 7.37.5, `eslint-plugin-import` 2.32.0, and `eslint-plugin-jsx-a11y` 6.10.2 still stop at ESLint 9.
- [ ] **Monthly: stable PHPCompatibility releases.** Next check on 2027-01-25. When PHPCompatibility 10 is stable, or a PHPCompatibilityWP 3 works with the WordPress standard's PHP_CodeSniffer version, move the range, regenerate, run the consumer cases, and update the README.
  - 2026-12-25: 10.0.0-alpha3 and 3.0.0-alpha3 are still the latest versions.
- [ ] **Monthly: TypeScript 7 in the shipped ranges.** Next check on 2027-01-25. When `typescript-eslint` supports it, move the range, regenerate, and update the README.
  - 2026-12-25: TypeScript 7.1.2 is the latest version, and `typescript-eslint` 8.77.0 still requires a version below 6.1.

## Decisions for the owner

Record each answer here with its date. Until the owner answers, work continues on the recommendation.

- [x] **Adopt this plan**, archive `release-plan.md`, and delete the two leftover test VMs. Approved on 2026-12-25.
- [ ] **A nested package that becomes its own repository.** Today the caller has to run the `update` that drops the directory before `git init`, or the run stops with `APPLY_UNSAFE_PATH`. Recommendation: keep it. Devella already uses that order, and the README documents it.
- [ ] **Entry files that were never edited.** When a directory stops being a nested package, Configra leaves its entry files and says to delete them. Recommendation: keep that for `0.1.0`, because entry files belong to the project.
- [ ] **Which CI jobs `main` requires.** GitHub had no runner for at least one macOS cell in five of the eight CI runs that finished since 2026-12-15, and a required job that never starts blocks the merge. Recommendation: require the static, Ubuntu, and Windows jobs. `npm run test:vm` covers macOS, and the release workflow still runs the macOS jobs.

## Decisions

- **New plan.** Decided on 2026-12-25, at the owner's request. This plan replaces the release plan's step 12 and its milestones M and N, and adds the review's defects.
- **Fixes before the candidate.** Decided on 2026-12-25. All 24 defects, and the ones found while fixing them, are planned for `0.1.0`, because the gates have to run again either way and a fix after the release would need another one.
- **Exclusions in the PHP tools.** Decided on 2026-12-25. This replaces the part of the rebuild plan's "Exclusion forms" decision that says PHP_CodeSniffer and PHPStan can't anchor a pattern to the root. Both accept patterns that leave out the directories above the project, within the limit that defect 6 records.
- **WordPress package versions.** Decided on 2026-12-25. Only the four packages in step 6 move before `0.1.0`. Newer releases of the other shipped packages, such as `markdownlint-cli2` 0.25 and `@wordpress/build` 0.30, wait for Dependabot's first run after the merge.
- **Programs in a dry run.** Decided on 2026-12-25. A dry run starts only programs on `PATH`. The versions in a virtual environment come from its `pyvenv.cfg` and its packages, because its interpreter sits in the project.
- **Packages outside the project.** Decided on 2026-12-25. In the nested layout, a package below a symbolic link or another Git repository is refused while planning. The single layout writes nothing in the selected directories, so there it refuses only a package that is itself a link or a repository, as before.
- **Files that keep LF.** Decided on 2026-12-25. With the `crlf` setting, `.gitattributes` and `.editorconfig` keep LF for the file types whose selected tool accepts nothing else: Go, PHP with Pint, shell scripts, and Swift.
- **Added languages.** Decided on 2026-12-25. The saved tool list still wins when `--languages` adds a language, because the project may have left a tool out on purpose. `SELECTION_LANGUAGE_WITHOUT_TOOLS` names the default tools that are missing.
- **Workspaces selected by path.** Decided on 2026-12-25. A workspace whose name is only its folder's can be selected by its path and is saved by it. Only a workspace with a name of its own has to be selected by that name in the nested layout. A saved entry keeps meaning the directory that `.configra/state.json` records for it, so a directory or workspace that gets the same name later changes nothing. Without that record, a name that a workspace gave itself and that is also a path stops the run. A path that was saved because the name wasn't clear keeps working in a checkout where the name is clear.
- **Quotes in hook commands.** Decided on 2026-12-25. Hook commands use single quotes, the only kind that Lefthook keeps on every platform. Lefthook inserts the message file's path as it is, so the hook still fails in a linked worktree or submodule whose path has an apostrophe. Double quotes would allow that path on macOS and Linux, but would block a path with a space on Windows, which is far more common.
- **VM tests one at a time.** Decided on 2026-12-25. `npm run test:vm` runs its VMs one after the other. With two at once on this Mac, the tests took up to four times as long, and two runs in a row lost the Ubuntu VM.
- **No automatic updates in the Ubuntu VMs.** Decided on 2026-12-26. The base image installs updates at a random time after it boots, and the update restarts Tart's guest agent, which ends the test run with `Transport became inactive`. `dev/scripts/test-vm.ts` turns the updates off first. The script isn't shipped, so the candidate stays.
- **npm setup after the merge.** Decided on 2026-12-25. The `npm` environment moves from the merge steps to the publishing steps, because only the release workflow uses it.
- **Launch gates passed.** Recorded on 2026-12-26 for the candidate `4938d18c35586e90b8a23f5e155b421b70538f5f` and Devella's commit `66b0d54df185124eea96d8ebb97359c7fab98014`.
  - **Packed candidate:** the SHA-256 of `cassidydc-configra-0.1.0.tgz` is `4a1485137c4b70f1d3270a6fc048ee197cd2a3b730202ddd60e2a57a9d186403`. Two clean clones, built and packed separately, gave the same file.
  - **Workflows on the candidate:** CI run 51816809952 passed in every cell on its second attempt, because `npm ci` failed on one Windows runner and one macOS cell was canceled. Consumer run 51816809953 passed in every job.
  - **VM runs on the candidate:** `ubuntu`, `macos`, and `macos-quickstart` passed. `ubuntu-minimum` lost its VM connection three times and passed on `cafb49f`, which has the same shipped files and turns off the updates that broke the connection.
  - **After the fixture changed:** on `cafb49f`, CI run 51832655932 passed on its second attempt, because no macOS runner was free for one cell. Consumer run 51832655904 and the `ubuntu` and `macos` VM runs passed too.
  - **Devella:** its agent reported that stage 6 passed in both VMs with `--configra-commit 4938d18`. Its VM tests then passed on the packed candidate, with 141 unit tests and 24 contract cases in each VM and the full installs in Ubuntu.
- **New logo before the release.** Decided on 2026-12-27 by the owner. The README shows the new logo in `0.1.0`, although the change makes a new candidate and repeats the gates, because npm keeps showing the README a version was published with.
- **Logo redrawn after the candidate.** Decided on 2026-12-27 by the owner. The symbol is now square with a thinner bracket, and the name matches it. The two SVGs in `dev/assets/logos/iris-diamonds/` keep their names. The package doesn't include them, and `README.md` doesn't change, so the candidate stays `d2339fb` and its gates still count.
- **Stacked logo in the README.** Decided on 2026-12-28 by the owner. The README shows the symbol centered above the name, 280 px wide, in place of the logo with the two side by side. The change makes a new candidate and repeats the gates.
- **Logo markup in the README.** Decided on 2026-12-27. A `<picture>` replaces the two images with `#gh-light-mode-only` and `#gh-dark-mode-only`. A page that ignores those fragments shows both logos, while a page that ignores `<picture>` shows only the light one. How npmjs.com treats it isn't confirmed, because the site refuses automated requests, so step 10 checks it. The repository's Markdown rules allow the four tags it needs.
- **Launch gates passed on the candidate with the stacked logo.** Recorded on 2026-12-29 for the candidate `32c0dcad51585ca1efa36fb1bdea26c29d57c277` and Devella's commit `f9ad7cb94313d44b5562a0ab87af7f93690f5d23`.
  - **Packed candidate:** the SHA-256 of `cassidydc-configra-0.1.0.tgz` is `cbb20d9e5429866d8b0c44fcd8ed5c9cd257a5abea7e6b8169c2c89fb36a7d59`. Two clean clones, built and packed separately, gave the same file. It's also the same file that the candidate gave on 2026-12-28 under its earlier commit ID, `a13355f`.
  - **Configra:** `npm run check` and the `ubuntu`, `macos`, `ubuntu-minimum`, and `macos-quickstart` VM runs passed on 2026-12-28. CI run 52256916386 passed on its third attempt, and consumer run 52256916203 passed in every job. These ran before the commit IDs changed.
  - **Devella's stage 6:** its agent reported that it passed with `--configra-commit`, and all 33 captured documents are the same as on `d2339fb`. Devella's CI run 52519534107 passed on `f9ad7cb`.
  - **Devella's VM tests on the packed candidate:** passed in both VMs, with 141 unit tests and 24 contract cases in each. All nine full installs passed in Ubuntu, including the seven with tooling. The two VMs ran as separate commands, `macos` and then `ubuntu`, from one clean checkout.
