# Removed files

Files removed from the repository before the first release, and how to bring each one back. The `refactor` branch is squash-merged into `main`, so `main`'s history never holds these files. Their commits stay reachable through the `archive/previous-code` tag and through GitHub's copy of pull request #1, which `git fetch origin pull/1/head` downloads even after the branch is deleted.

Paths outside the repository are relative to the folder that holds `Repos/`, such as `Assets/previous-toolsets/`.

## `dev/docs/references/previous-code/`

- **What it held:** The previous implementation of Configra: 727 files of source, tests, fixtures, samples, and design notes, including `docs/issues.md`.
- **Last contained in:** The tag `archive/previous-code` on `ef6f930`, and every later commit through `831f0a6`. The files didn't change between those commits.
- **Removed in:** `8a71c48`.
- **Worth recovering:** The fixtures and samples under `tests/` and the design notes under `docs/`. Of the 23 findings in `docs/issues.md`, only ISS-013 and ISS-017 still applied, and they became defects 14 and 15 in [defects.md](../plans/generated/defects.md).
- **Bring it back:**

  ```sh
  git fetch origin tag archive/previous-code
  git restore --source=archive/previous-code -- dev/docs/references/previous-code
  ```

## Untracked files in the archive

- **What they held:** `docs/reference/previous/` held 84 files from three earlier toolsets, `cassidydc-toolset-dev-wp`, `cassidydc-toolset-dev-wp-theme-standalone`, and `cli-cassidydc-toolset-dev-wp`. `docs/TODO.md` held the previous implementation's task list. The archive's `.gitignore` hid them, so no commit holds them.
- **Removed in:** Moved out before `8a71c48` deleted the archive.
- **Worth recovering:** Reference material only.
- **Bring them back:** Copy them from `Assets/previous-toolsets/`, which holds the three toolset folders and `TODO.md`.

## `test-project/` and `.build/`

- **What they held:** `test-project/` was an empty directory at the root. `.build/` was a Swift Package Manager cache that nothing in this repository creates. Neither was ever committed.
- **Removed in:** Deleted from the working tree with `8a71c48`, which also removed the `/.build` line from `.gitignore` and the `.build/` exclusion from `.configra/config.json`.
- **Worth recovering:** Nothing.
