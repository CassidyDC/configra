/**
 * commitlint configuration.
 *
 * Configra manages .configra/commitlint.mjs. Add your own rules inside `rules` after the spread; they
 * override Configra's.
 *
 * @see https://commitlint.js.org/reference/rules.html
 */

import configra from "./.configra/commitlint.mjs";

export default {
  ...configra,
  rules: {
    ...configra.rules,
    // "scope-enum": [2, "always", ["api", "web"]],
  },
};
