# Configra next-release plan

This plan holds the work that has to wait until Configra `0.1.0` is published. On 2026-12-08 its presets, layouts, and integrations moved into [release-plan.md](release-plan.md#features-before-the-release) to ship in `0.1.0`, as its "Features in 0.1.0" decision records. What stays here needs the published package, another project's release, or real use. A feature step that the owner cuts from `0.1.0` moves here with its text unchanged, and milestone N of the release plan moves its open recurring checks here.

## After 0.1.0 is published

- Milestone M of the release plan stages `0.1.0` with a stage-only token and revokes it afterwards. Add the npm trusted publisher, limited to staged publishing, for this repository with the workflow file `release.yml` and the environment `npm`. Add it no more than 2 days before the next release, because a configuration that hasn't published within 2 days [expires](https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire). Then stage through it, approve with 2FA, and confirm that no npm token remains on npmjs.com or as a secret in the `npm` environment.
- Record each change under the Unreleased section of `CHANGELOG.md` that milestone N adds, and release it as a patch or minor version under the contract's rules.

## Waiting on other projects

- Make `@wordpress/build` the default WordPress builder once it reaches 1.0. The release plan's step 7 offers it as an opt-in, because it was at 0.29.0 on 2026-12-08. If step 7 is cut from `0.1.0`, this waits for the release that ships the opt-in.

## Add only when needed

Add these when real use shows the need, not as a scheduled step.

- Add a standalone, read-only `configra discover` command if the report in `--dry-run` output proves too limited for scripts and editors.
- Add resume and rollback through a recovery journal if the pending-run marker leaves too many interrupted runs to resolve by hand.
- Accept full `.gitignore` syntax in exclusions if the three forms the first release accepts prove too limited.
- Escape glob and shell characters in package paths if users need paths that the first release rejects.
- Support selecting a plugin or theme directory that is a symbolic link, which the first release reports and leaves out.
- Add a configurable PHP command, such as `ddev php`, for the generated PHP checks and helper scripts if projects that run PHP only in a container need it. Devella's sites run PHP in DDEV, but Devella itself already needs PHP and Composer on the host. The command would have to map file paths into the container, and the Git hooks would fail while the container is stopped.
