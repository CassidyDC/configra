#!/usr/bin/env bash
# Quickstart Check
# Runs the README's quickstart from the packed tarball in a real terminal, then makes real commits through
# the generated hooks. It installs packages and runs their code, so run it only in a disposable VM through
# `npm run test:vm -- macos-quickstart`, from the root of an unpacked working tree with Node.js on PATH.

set -euo pipefail

repo="$PWD"
work="$(mktemp -d)"

export GIT_AUTHOR_NAME="Quickstart" GIT_AUTHOR_EMAIL="quickstart@example.com"
export GIT_COMMITTER_NAME="Quickstart" GIT_COMMITTER_EMAIL="quickstart@example.com"

# Stops the check with a message.
fail() {
  echo "Quickstart check failed: $*" >&2
  exit 1
}

# Commits and expects a hook to reject the commit.
rejected() {
  if git commit -q "$@"; then
    fail "the hooks accepted git commit $*"
  fi
}

# Runs a package script and expects it to pass.
passes() {
  npm run --silent "$1" || fail "npm run $1 failed in $PWD"
}

npm run build
tarball="$repo/$(npm pack --ignore-scripts | tail -n 1)"

echo "== The setup wizard in a terminal"
mkdir "$work/wizard"
cd "$work/wizard"
git init -q
printf '{\n  "name": "wizard-app",\n  "private": true,\n  "type": "module"\n}\n' > package.json
printf 'export const greeting = "Hello";\n' > index.js
expect "$repo/dev/scripts/quickstart-wizard.exp" "$tarball" || fail "the wizard run failed"

[ -f .configra/config.json ] || fail "the wizard didn't save .configra/config.json"
[ -x node_modules/.bin/eslint ] || fail "the wizard didn't install ESLint"
[ -f .git/hooks/pre-commit ] || fail "the wizard didn't activate the Git hooks"

passes lint
passes format:check
git add -A
git commit -q -m "Set up Configra" || fail "the first commit failed its hooks"

# The plain commit-message mode rejects a subject that starts with a lowercase letter.
rejected --allow-empty -m "add more"
git commit -q --allow-empty -m "Add more" || fail "the hooks rejected a plain subject"

# The pre-commit hook checks the staged file.
printf 'const unused = 1;\n' > bad.js
git add bad.js
rejected -m "Add a file with an unused variable"
git rm -q --cached bad.js
rm bad.js

echo "== The flag run in a terminal"
mkdir "$work/flags"
cd "$work/flags"
git init -q
printf '{\n  "name": "flags-app",\n  "private": true,\n  "type": "module"\n}\n' > package.json
mkdir src
printf 'export const answer: number = 42;\n' > src/index.ts

# `script` gives the run a pseudo-terminal, as a person typing the README's command would have. The VM's
# command runner has no terminal, so the run sets a usual size first.
script -q /dev/null bash -c 'stty rows 40 columns 120 && npx --yes --package "$1" -- configra init --project node \
  --languages javascript,typescript --install --install-hooks --yes' quickstart "$tarball" || fail "the flag run failed"

[ -f .git/hooks/pre-commit ] || fail "the flag run didn't activate the Git hooks"

passes lint
passes format:check
git add -A
git commit -q -m "Set up Configra" || fail "the first commit failed its hooks"

printf 'let  spaced = 1\n' > src/spaced.ts
git add src/spaced.ts
rejected -m "Add a badly formatted file"

echo "Quickstart check passed."
