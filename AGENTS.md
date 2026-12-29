# Agent Instructions

## Project context

- Configra is being rebuilt from scratch as a TypeScript CLI published to npm as `@cassidydc/configra`.
- [launch-plan.md](dev/docs/plans/generated/launch-plan.md) is the working plan for publishing the first release. It holds the defects to fix before `0.1.0`, the launch gates, and the steps to merge and publish, which are the owner's. Its recurring checks can still change what `0.1.0` ships. Keep the plan current when a decision changes. The archived [release-plan.md](dev/docs/plans/archive/release-plan.md) records the presets, layouts, and integrations added to `0.1.0` and their decisions, the archived [rebuild-plan.md](dev/docs/plans/archive/rebuild-plan.md) records the fixes and restructure before them, and the archived [refactor-plan.md](dev/docs/plans/archive/refactor-plan.md) describes the first release's product behavior. Read them for reference, but don't update them.
- [next-release-plan.md](dev/docs/plans/generated/next-release-plan.md) holds the work that waits for `0.1.0` to be published, for another project's release, or for real use, and any feature step cut from `0.1.0`. Don't start it before the first release unless the plan changes.
- [removed-files.md](dev/docs/references/removed-files.md) records each file removed before the first release, including the previous implementation, and how to bring it back. Restore one only to read it, and don't commit it again.

## Continuing the plan

When asked to "continue the plan", resume [launch-plan.md](dev/docs/plans/generated/launch-plan.md) from where the work stopped, without asking what to do next:

1. Read the plan's "Current state", "Progress", and "How to work through the steps". The first unchecked box under "Progress" is the step to work on.
2. Run `git status` and compare the branch with its upstream. Uncommitted or unpushed changes are that step in progress, so finish them instead of starting the step again. If you keep notes between sessions, read the handoff note for the step before changing anything, and check what it says against the working tree.
3. Finish the step as the plan describes, then go on to the next one. A step whose commits have landed but whose box is unchecked is waiting for `npm run test:vm` to pass, so run it before checking the box.
4. Stop before step 8. Merging, publishing, and the GitHub release are the owner's steps. Before that, stop only for a decision that is the owner's and would be costly to undo. Otherwise decide, record the decision in the plan, and continue.

When work stops in the middle of a step, save a handoff note that lists what's done, what's left, and any test run to repeat. Delete the note once the step is committed.

## Commands

```sh
npm ci                # Install dependencies
npm run check         # Type-check, lint, check formatting, and run the offline tests
npm run lint          # ESLint and markdownlint
npm run lint:fix      # Apply ESLint and markdownlint fixes
npm run format:check  # Check formatting with Prettier
npm run format        # Apply Prettier formatting
npm run hooks:install # Activate the Lefthook Git hooks
npm run typecheck     # Type-check source, tests, and scripts with tsc
npm test              # Run the offline unit and integration tests with Vitest
npm run test:coverage # Run the offline tests and report coverage in coverage/
npm run test:smoke    # Build, pack, install into a clean consumer, and run the installed CLI
npm run test:consumer # Install generated setups with npm, Composer, uv, and pip and run their checks
npm run test:vm       # Run test:smoke and test:consumer in fresh macOS and Ubuntu Tart VMs
npm run test:vm -- ubuntu-minimum  # Run them on Ubuntu with the lowest supported PHP, Composer, Python, and uv
npm run test:vm -- macos-quickstart  # Run the README quickstart from the tarball in a macOS VM terminal
npm run build         # Compile src/ to dist/ and copy runtime assets
```

Run `npm run check` before committing. It runs `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`. Run `npm run test:smoke` when a change affects the build, the packed files, or the CLI entry point. Run `npm run test:consumer` when a preset, tool renderer, or dependency set changes. Both install npm, Composer, and Python packages and run their code, so never run them on the development Mac: run them through `npm run test:vm`, which runs them in fresh macOS and Ubuntu Tart VMs and deletes the VMs afterwards. The script creates only VMs named `configra-test-*` and never starts, changes, or deletes any other VM.

## Code conventions

- Write source in strict TypeScript as ECMAScript modules (ESM). Use `.ts` for source and tests. Use `.js` for JavaScript configuration files, `.mjs` when a file must declare ESM explicitly, and `.cjs` only for tools that require CommonJS.
- Follow the stack in the plan: Node's `parseArgs`, `@clack/prompts`, TypeBox, Vitest, `tsc`, and `cross-spawn`. Add a runtime dependency only when the code that needs it lands.

## Repository tooling

- Configra manages this repository's EditorConfig, Prettier, markdownlint, ESLint, and Lefthook setup. Don't edit `.configra/`, `.editorconfig`, or `lefthook.yml` by hand.
- Change shared settings, such as the line width and exclusions, in `.configra/config.json`, then run `npm run build` and `node dist/cli/index.js update`. Put repository-specific rules in `eslint.config.js`, `prettier.config.js`, `.markdownlint-cli2.mjs`, and `lefthook-project.yml`.
- `dev/dependency-sets/` holds the npm, Composer, and Python packages each standard installs and the Go programs, SQLFluff, and the Hadolint image the generated workflow installs, and Dependabot proposes updates to them. The generated workflow pins its actions to the commits `.github/workflows/` uses, which Dependabot updates too. On an update's branch, run `npm run generate:ranges` to regenerate `src/components/dependency-ranges.ts` and `npm run examples:update` to regenerate `examples/` and `tests/scenarios/`, then run `npm run check` and `npm run test:vm`, and commit the results. Until both run, the tests fail.

## Commits

- Finish each task or feature by committing its completed changes. Stage only the files that belong to the task.
- Write a plain, sentence-case imperative subject without a prefix, such as `Add the command option table`. Keep the subject within 72 characters.
- When relevant, document completed tasks or features in `CHANGELOG.md` and `README.md`.

## Code spacing rules

- Put a blank line before each JSDoc block, except at the start of a file.
- Separate a control-flow statement from the preceding statement at the same level with a blank line. This includes `if`, loops, `switch`, `try`, `return`, `throw`, `break`, and `continue`. Do not pad the start of a block or detach `else`, `catch`, `finally`, or `do...while` continuations.
- Put a blank line after a completed block, control-flow statement, or multiline expression statement when another statement follows at the same level. Keep function-call arguments and chained expressions together.
- Put a blank line after a standalone `let`, `const`, or `var` when the next statement is not another variable declaration. Keep consecutive variable declarations together; do not pad before closing syntax or inside loop headers.
- Put a blank line after every export declaration, including `export const`, before any following code or comment.
- Separate a `const` declaration spanning more than three source lines from neighboring statements with blank lines, including adjacent variable declarations.

Exceptions to these spacing rules:

- Keep a `const` and the single-line statement that immediately precedes its block's closing syntax together, even when the `const` spans multiple lines. Retain any required blank line before the `const`.
- If every statement directly inside a code block fits on one source line, omit blank lines between them. Apply this separately to nested blocks. Keep comments attached to their code and preserve spacing before JSDoc blocks.
