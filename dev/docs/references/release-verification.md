# Coordinated Configra and Devella release verification

Review date: 2026-12-29. This is a read-only evidence reconciliation, not a new test result or approval to run a release. The [launch plan](../plans/generated/launch-plan.md) owns Configra's gates, the [Devella v3 release plan](https://github.com/CassidyDC/devella/blob/v3.0-refactor/docs/plans/generated/v3-release-plan.md) owns Devella's stages, and [PR #1](https://github.com/CassidyDC/configra/pull/1) remains a draft. Keep the existing release plans as the authoritative checklists.

The gates that this review lists as open passed later on 2026-12-29. The launch plan's [decisions](../plans/generated/launch-plan.md#decisions) record the results and the candidate's SHA-256.

## Candidate references

- Configra candidate: `32c0dcad51585ca1efa36fb1bdea26c29d57c277` (stacked README logo, 2026-12-28).
- Configra head at review: `ec582bf605c659d04f7e64887eb78daed41fc601` (`refactor`).
- Previous candidate: `d2339fbadb193c0f5ad8b2b0c4b01ab499492d3b` (2026-12-27).
- Last fully verified candidate: `4938d18c35586e90b8a23f5e155b421b70538f5f` (2026-12-26).
- Devella head at review: `831efa0ba2c5e170e86252c6cd77a461f146a21c` (`v3.0-refactor`).
- Devella verified on the previous candidate: `46f7557d5f0060e23c68a1afd18b6b704fbcc4db` (2026-12-27).
- Devella verified on the last fully verified candidate: `66b0d54df185124eea96d8ebb97359c7fab98014` (2026-12-26).

Two successive rewrites on 2026-12-29 explain why historical workflow run SHAs differ from the current plan:

- Configra 2026-12-26 candidate: `ee7083e` -> `4dc2975` -> `4938d18`.
- Configra 2026-12-27 candidate: `49a6acf` -> `51ff53c` -> `d2339fb`.
- Configra 2026-12-28 candidate: `a13355f` -> `baaa884` -> `32c0dca`.
- Configra 2026-12-28 CI commit: `0704ce2` -> `d56f887` -> `e2bed52`.
- Devella 2026-12-26 tested commit: `1939ed9` -> `1677248` -> `66b0d54`.
- Devella 2026-12-27 tested commit: `ad05c3a` -> `c97a935` -> `46f7557`.

## Evidence reconciliation

Read the historical plans and compared Git trees and files. The original Configra candidate `a13355fc527654b27d3328a50033af2bc3613463` and rewritten `32c0dca` have identical application source, package manifest, lockfile, README, changelog and examples. Under `tests/`, only the Devella commit reference in a comment in `tests/fixtures/wordpress.ts` changed. Under `dev/`, only documentation changed. The rewrite removed other non-shipped records.

Devella's original tested commit `ad05c3a03f510bcf770bbfa396a38ad6448fdcef` and rewritten `46f7557` have identical application source, executable files, test runner scripts and package manifests. In its test tree, only the Configra commit field in `tests/fixtures/configra/source.json` changed. README image links also changed to rewritten references. The subsequent Devella changes through `831efa0` are branding and documentation, not implementation, tests, scripts or lockfiles.

The [candidate comparison](https://github.com/CassidyDC/configra/compare/d2339fb...32c0dca) shows that only the README changed among shipped files; source, package inputs and tests are unchanged. The [following Configra commits](https://github.com/CassidyDC/configra/compare/32c0dca...ec582bf) changed only the launch plan. The [Devella comparison](https://github.com/CassidyDC/devella/compare/cd4942f...831efa0) shows no changes under `src/` or `bin/`, so the Configra site fixture is expected to match. Confirm it against the newly verified Devella commit before marking the gate complete.

A rewritten ID alone does not invalidate historical results where the relevant inputs are equivalent. The README change is different: it changes the shipped package, so the current launch plan requires a new candidate integration run. Do not treat prior evidence or the new Git IDs as a new run.

### Recorded gate results

- 2026-12-26, `4938d18`: all Configra gates passed, Devella stage 6b passed on `66b0d54`, and packed Configra passed Devella's two VM suites. The previously recorded artifact SHA-256 is `4a1485137c4b70f1d3270a6fc048ee197cd2a3b730202ddd60e2a57a9d186403`. It belongs only to that historical tarball. Configra's Ubuntu-minimum result was completed on the non-shipped VM-runner fix `cafb49f`.
- 2026-12-27, `d2339fb`: Configra gates and Devella stage 6b passed on `46f7557`. The captured contract and schema documents were identical to those from the preceding candidate except for the source metadata. Devella's packed-artifact gate passed on macOS but stopped partway through Ubuntu when the new candidate superseded it.
- 2026-12-28, `32c0dca`: Configra's own checks, 931 offline tests, Ubuntu and macOS VM runs, Ubuntu-minimum and macOS quickstart passed as recorded in the launch plan. Devella's stage 6b, final site fixture confirmation, and packed-artifact gate remain open. No checksum for this candidate was verified during this review.

Devella's recorded passing stage 6b included unit and package checks and 24 contract cases in each VM, the Ubuntu full installs (including seven with tooling), normal and forced-failure Mac full-install checks, and GitHub CI on Node 24.15.0 and latest. The `source.json` at `831efa0` still names `d2339fbadb193c0f5ad8b2b0c4b01ab499492d3b`. The VM runner rejects a source checkout whose selected commit differs from the captured metadata. Capture again rather than editing the metadata to pretend a run occurred.

### Workflow evidence

- [Configra CI 52256916386](https://github.com/CassidyDC/configra/actions/runs/52256916386) and [Consumer installs 52256916203](https://github.com/CassidyDC/configra/actions/runs/52256916203): success on original `0704ce2`, equivalent to `e2bed52`.
- [Configra CI 52454037151](https://github.com/CassidyDC/configra/actions/runs/52454037151): success on intermediate rewritten head `bcd9b26`.
- [Configra CI 52458149523](https://github.com/CassidyDC/configra/actions/runs/52458149523): on `ec582bf`, static checks and all matrix cells except macOS with Node latest passed. The canceled macOS job had no runner or executed steps. This is consistent with runner exhaustion, not a demonstrated test failure.
- [Configra Consumer installs 52458149525](https://github.com/CassidyDC/configra/actions/runs/52458149525): all 11 jobs passed on `ec582bf`.
- [Devella Check 52073911607](https://github.com/CassidyDC/devella/actions/runs/52073911607): success on original `ad05c3a`, equivalent to `46f7557`.
- [Devella Check 52459643950](https://github.com/CassidyDC/devella/actions/runs/52459643950): both Node versions passed on `831efa0`. This is not a new stage 6b VM result.

The historical Configra candidate gates remain passed. The applicable PR head must still have passing CI before readiness and merge. Documentation commits may cause automatic CI; record their actual run IDs rather than reusing old run IDs for a new SHA. No test workflows were manually dispatched as part of this review.

## Remaining local verification

The following commands are instructions for a later authorized local session, not results. Read both current plans and check upstream HEAD before starting. Never start Configra and Devella VM suites concurrently. Use clean dedicated checkouts and do not install or build in Configra's checkout from Devella's agent.

In Configra, verify the candidate reference and its changes:

```sh
git status --short
git show --no-patch 32c0dcad51585ca1efa36fb1bdea26c29d57c277
git diff --name-status d2339fbadb193c0f5ad8b2b0c4b01ab499492d3b 32c0dcad51585ca1efa36fb1bdea26c29d57c277
```

Once the owner authorizes the new stage 6b run, from Devella:

```sh
CONFIGRA_CHECKOUT="/absolute/path/to/configra"
CANDIDATE="32c0dcad51585ca1efa36fb1bdea26c29d57c277"

npm run test:vm -- ubuntu --configra "$CONFIGRA_CHECKOUT" --configra-commit "$CANDIDATE" --only capture
git diff --stat
git diff -- tests/fixtures/configra/
```

Expect only the candidate reference to change, but investigate every substantive difference. Commit the capture according to Devella's plan, then verify the exact tested commit:

```sh
npm test
npm run check
npm run lint:docs
npm run lint:scripts
npm run test:vm -- --configra "$CONFIGRA_CHECKOUT" --configra-commit "$CANDIDATE"
npm run test:install
npm run test:install -- --force-failure
git rev-parse HEAD
git diff --name-status cd4942f HEAD -- src/ bin/
```

Record and push the verified Devella commit, wait for its CI, and hand its full SHA to Configra. Compare `tests/fixtures/wordpress.ts` against that exact commit; retain the deliberate conventional commit-message setting and nested Site scope. If the site differs, update only the fixture, update examples and rerun affected gates as prescribed in the launch plan. Do not regenerate an unchanged fixture.

From the exact clean Configra candidate in a prepared isolated build environment (not Devella's checkout):

```sh
git rev-parse HEAD
npm run build
npm pack
shasum -a 256 cassidydc-configra-0.1.0.tgz
```

On Linux, use `sha256sum` if needed. Preserve the exact tarball and, from the verified Devella checkout, run both VMs with it:

```sh
npm run test:vm -- --configra "/absolute/path/to/cassidydc-configra-0.1.0.tgz"
```

Record the two full commit IDs, artifact SHA-256, both VM results, workflow runs, date, and any retry classification. Do not reuse the previous checksum. Wait for CI on the applicable current head; if the same old run is still the relevant one, its failed jobs can be retried with `gh run rerun 52458149523 --failed --repo CassidyDC/configra`. Follow the current head rather than rerunning an obsolete run.

## Release sequence and decisions

No merge or publication is authorized here. The Configra owner retains steps 8 and 9: date the changelog, require appropriate CI, mark PR ready, squash-merge, verify main, create the npm environment and short-lived stage token, tag and release, approve the staged artifact, verify the registry and revoke the token. Check `npm view @cassidydc/configra@0.1.0 version` and in a clean VM `npx @cassidydc/configra@0.1.0 --version`.

Devella stage 7 waits for that registry version and explicit authorization. Follow its plan to declare `~0.1.0`, update the lock and dependencies, use installed schemas, add and run the registry smoke command, run full checks with the registry dependency, and prepare release 3.0.0. The owner approved `npm ci` and real Configra on the Mac for Site scope only on 2026-12-29. No other new decision was approved by this review. The `npm run test:registry` command does not exist yet. After implementing stage 7, run `npm ci`, the Mac checks, `npm run test:install` (including permitted Site scope) and `npm run test:vm` without `--configra`. The registry smoke test must pass in CI and both VMs. For the final Devella release, verify `npm exec --package=devella -- devella --version` in a clean Ubuntu VM and complete a full install.

Recommendations for the outstanding owner decisions, not recorded approvals:

- Configra: retain the remove-before-`git init` order for nested packages; retain unedited user-owned entry files; require static, Ubuntu and Windows jobs for main while requiring macOS for the release; do not require path-filtered consumer jobs in branch protection; do not waive the Devella gate.
- Devella: wait for stage 7 before merging; use a merge commit to preserve cited history; release as 3.0.0; publish manually for the first release, then configure trusted publishing.
- Devella: retain child-local tooling, conflict/retry behavior, one-way standalone transition, user-added package protection, and the DDEV-managed `wp-config.php` exclusion. Retain tooling enabled by default with explicit installation/hook disclosure; retain exit 1 on tooling failure after WordPress succeeds, with clear recovery and dashboard-access guidance. Defer behavioral changes that would restart integration verification.

For a later policy exploration, distinguish behavioral compatibility evidence, package integrity evidence and release-presentation evidence. A README-only change may justify a narrower gate in a future adopted policy, but the current 0.1.0 launch rule is unchanged. No exception or waiver is implied.

## Review limitations

This record uses repository files, Git tree comparisons, recorded historical VM results and GitHub Actions job metadata. No local or VM tests, fixture captures, tarball builds, checksum calculations or registry queries were performed for the review. No gate was marked passed solely from an inference. The local agent must verify the current checkout, registry and actual results before release.
