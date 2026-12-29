# Agent instructions

<!-- Managed by Configra. To take this file over, edit it and keep your
     version when Configra asks. -->

## Project layout

- The project root uses the Wails preset, with Go.

Each directory below has its own configuration, scripts, and dependencies. Run
its commands in that directory.

- `frontend`: the Web frontend preset, with JavaScript, TypeScript, and CSS.
  `.js` files are ES modules, so use `import` and `export`.

## Commands

In the project root, where the check scripts cover every directory:

- `npm install --ignore-scripts`: install the npm packages.
- `npx lefthook install`: activate the Git hooks.
- `npm run lint`: run every lint check without changing files.
- `npm run lint:fix`: apply the fixes the linters can make.
- `npm run format:check`: check the formatting without changing files.
- `npm run format`: format the files.

In `frontend`:

- `npm install --ignore-scripts`: install the npm packages.
- `npm run lint`: run every lint check without changing files.
- `npm run lint:fix`: apply the fixes the linters can make.
- `npm run format:check`: check the formatting without changing files.
- `npm run format`: format the files.

## Generated files

- Configra generates `.editorconfig`, `lefthook.yml`,
  `.github/workflows/quality.yml`, and everything in `.configra/` except
  `config.json`. Don't edit those files by hand.
- To change them, edit the selections in `.configra/config.json` and run
  `npx @cassidydc/configra update`.
- Put rules and settings of the project's own in `.markdownlint-cli2.mjs`,
  `lefthook-project.yml`, and `prettier.config.js`.
- The directories above have generated files and entry files of their own.

## Commits

- Commit only when you're asked to.
- Stage only the files that belong to the task.
- Write the subject as a sentence-case imperative without a prefix, such as
  `Add the contributor guide`.
- The Git hooks check each commit. Fix what they report instead of skipping
  them.
