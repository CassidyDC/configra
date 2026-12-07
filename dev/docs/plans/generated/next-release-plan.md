# Configra next-release plan

This plan holds the work that has to wait until Configra `0.1.0` is published. On 2026-12-08 its presets, layouts, and integrations moved into [release-plan.md](release-plan.md#features-before-the-release) to ship in `0.1.0`, as its "Features in 0.1.0" decision records. What stays here needs the published package, Devella, or real use. Milestone N of the release plan moves its open recurring checks here.

## After 0.1.0 is published

- `0.1.0` was staged with a stage-only token. Add the npm trusted publisher, limited to staged publishing, no more than 2 days before the next release, because an unused configuration expires after 2 days. Then stage through it, approve with 2FA, and confirm that no npm token remains on npmjs.com or as a secret in the `npm` environment.
- Record each change under the Unreleased section of `CHANGELOG.md` that milestone N adds, and release it as a patch or minor version under the contract's rules.

## When Devella can test against Configra

Devella's VM script doesn't take a Configra tarball yet, so the release plan's launch gates run without Devella's tarball tests. When it does, before or after the release, verify the WordPress plugin and theme presets from the release plan's step 1 in a Devella-created site, with the WordPress core directory installed by Composer in `wordpress/` and `wp-content` at the root, and a standalone plugin and a standalone theme that each have their own Git repository and hooks. Record the result here, and fix any problem in Configra through a pull request.

## Add only when needed

Add these when real use shows the need, not as a scheduled step.

- Add a standalone, read-only `configra discover` command if the report in `--dry-run` output proves too limited for scripts and editors.
- Add resume and rollback through a recovery journal if the pending-run marker leaves too many interrupted runs to resolve by hand.
- Accept full `.gitignore` syntax in exclusions if the three forms the first release accepts prove too limited.
- Escape glob and shell characters in package paths if users need paths that the first release rejects.
- Support selecting a plugin or theme directory that is a symbolic link, which the first release reports and leaves out.
- Add a configurable PHP command, such as `ddev php`, for the generated PHP checks and helper scripts if projects that run PHP only in a container need it. Devella's sites run PHP in DDEV, but Devella itself already needs PHP and Composer on the host. The command would have to map file paths into the container, and the Git hooks would fail while the container is stopped.
