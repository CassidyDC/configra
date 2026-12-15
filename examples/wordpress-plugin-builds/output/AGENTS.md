# Agent instructions

<!-- Managed by Configra. To take this file over, edit it and keep your
     version when Configra asks. -->

## Project layout

- The project root uses the WordPress plugin preset, with JavaScript, CSS, and
  PHP.
- `.js` files are ES modules, so use `import` and `export`.

## Commands

Run these from the project root:

- `npm install --ignore-scripts`: install the npm packages.
- `composer install --no-scripts`: install the Composer packages.
- `npm run lint`: run every lint check without changing files.
- `npm run lint:fix`: apply the fixes the linters can make.
- `npm run format:check`: check the formatting without changing files.
- `npm run format`: format the files.
- `npm run start`: rebuild the project whenever a file changes.
- `npm run build`: build the project.
- `npm run vite:watch`: rebuild the Vite assets whenever a file changes.
- `npm run vite:build`: build the Vite assets.

## Generated files

- Configra generates `.editorconfig`, `.github/workflows/quality.yml`, and
  everything in `.configra/` except `config.json`. Don't edit those files by
  hand.
- To change them, edit the selections in `.configra/config.json` and run
  `npx @cassidydc/configra update`.
- Put rules and settings of the project's own in `eslint.config.js`,
  `phpcs.xml.dist`, `prettier.config.js`, `stylelint.config.js`,
  `vite-assets.php`, `vite.config.js`, and `webpack.config.js`.

## Commits

- Commit only when you're asked to.
- Stage only the files that belong to the task.
