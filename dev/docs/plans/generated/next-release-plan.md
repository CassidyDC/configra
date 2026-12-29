# Configra next-release plan

This plan holds the work that has to wait until Configra `0.1.0` is published. On 2026-12-08 its presets, layouts, and integrations moved into [release-plan.md](../archive/release-plan.md#features-before-the-release) to ship in `0.1.0`, as its "Features in 0.1.0" decision records. What stays here needs the published package, another project's release, or real use. A feature step that the owner cuts from `0.1.0` moves to [Feature steps cut from 0.1.0](#feature-steps-cut-from-010), and step 10 of [launch-plan.md](launch-plan.md) moves its open recurring checks, defects, and owner decisions here.

## After 0.1.0 is published

- Step 9 of the launch plan stages `0.1.0` with a stage-only token and revokes it afterwards. Add the npm trusted publisher, limited to staged publishing, for this repository with the workflow file `release.yml` and the environment `npm`. Add it no more than 2 days before the next release, because a configuration that hasn't published within 2 days [expires](https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire). Then stage through it, approve with 2FA, and confirm that no npm token remains on npmjs.com or as a secret in the `npm` environment.
- Record each change under the Unreleased section of `CHANGELOG.md` that step 10 of the launch plan adds, and release it as a patch or minor version under the contract's rules.

## Feature steps cut from 0.1.0

None so far. A step that the owner cuts from `0.1.0` moves here with its section, its Verify list, and its progress line, as the release plan's [How to work through the steps](../archive/release-plan.md#how-to-work-through-the-steps) describes. Its requirements stay as they were, and the release plan's rules for consumer fixtures, dependency sets, examples, prerequisites, provisioning, and the step 4 integrations still apply to it. Work on it differs from the release plan in three ways:

- It branches from `main`, because `refactor` is deleted after the release.
- Its changes go under the Unreleased section of `CHANGELOG.md`.
- It follows the published contract. During `0.x`, any change to the flags, the JSON output, the config schema, the diagnostic codes, or the exit codes waits for a minor release, as the README promises. A change that makes a schema's documents incompatible also bumps that schema's `version`, and Configra reads the previous config version or rejects it with a migration message. The release plan could still change version 1 freely.

## Waiting on other projects

- Make `@wordpress/build` the default WordPress builder once it reaches 1.0. The release plan's step 7 offers it as an opt-in, because it was at 0.29.0 on 2026-12-08. If step 7 is cut from `0.1.0`, this waits for the release that ships the opt-in.
- Show the dark README logo in the Orca app's Markdown preview. Orca doesn't resolve a relative path in `<source srcset>`, so the dark logo is a broken image there, while GitHub shows it correctly. [Orca pull request 74031](https://github.com/stablyai/orca/pull/74031) fixes this and was still open on 2026-12-28, when the installed version was 1.4.324. On that date the owner decided to leave the README as it is until Orca ships the fix. Then open the README in Orca's dark theme, and remove this item if the logo shows. Don't replace the two files with one SVG that switches its own colors, because Safari's engine keeps the light colors and the letters disappear on a dark background.

## Add only when needed

Add these when real use shows the need, not as a scheduled step.

- Give a diagnostic a structured field for the command that retries a failed phase, if callers need to show their own instruction. `INSTALL_FAILED` holds a retry command that Devella plans to replace with its own instruction, and `INIT_CONFIG_EXISTS` and `UPDATE_CONFIG_MISSING` name Configra commands too.
- Add a standalone, read-only `configra discover` command if the report in `--dry-run` output proves too limited for scripts and editors.
- Add resume and rollback through a recovery journal if the pending-run marker leaves too many interrupted runs to resolve by hand.
- Accept full `.gitignore` syntax in exclusions if the three forms the first release accepts prove too limited.
- Keep PHPStan's exclusions working in a checkout whose path contains `[`, `]`, `*`, or `?`. PHPStan reads each exclusion as an absolute path, so such a character in a directory above the project turns even a plain path into a pattern that doesn't match, and it then checks excluded directories such as `vendor`. The check fails with errors there instead of passing without checking.
- Escape glob and shell characters in package paths if users need paths that the first release rejects.
- Support selecting a plugin or theme directory that is a symbolic link, which the first release reports and leaves out.
- Add a configurable PHP command, such as `ddev php`, for the generated PHP checks and helper scripts if projects that run PHP only in a container need it. Devella's sites run PHP in DDEV, but Devella itself already needs PHP and Composer on the host. The command would have to map file paths into the container, and the Git hooks would fail while the container is stopped.
