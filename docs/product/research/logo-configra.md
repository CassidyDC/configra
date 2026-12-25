# Configra logo research

## Question

What should developers recognize about Configra when they see the symbol or the name on its own?

## Method

On 2026-12-25, I compared the CLI's documented behavior and branding history at `da8d15d` with public descriptions of adjacent tools. The comparison uses text. No third-party artwork, fonts or screenshots enter the design.

## Evidence

- **A.** Configra writes settings for several tools. A developer can edit the project's entry files and keep running checks after removing Configra. The package uses the display name **Configra**.
- **B.** The README selects light and dark Electric Iris artwork. The project removed earlier color studies and a standalone wordmark during cleanup. No approved design brief or editable master accompanied the current set in this checkout.
- **C.** Ultracite emphasizes shared rules and defaults. That promise overlaps with Configra's presets.
- **D.** Biome presents formatting and linting together and emphasizes speed.
- **E.** ESLint describes a hexagonal opening and measures clear space from it. Configra can generate ESLint settings, so the marks may appear near each other.

## Findings

**Recommendation.** Show how one setup gives a project several pieces it can keep and change independently (A, C, D). Repetition can suggest a shared structure. A single deliberate break in that repetition can make the symbol recognizable at a glance. A gear could read as a settings button and a tick could suggest a passed check. Avoid both readings. Use a feature of the finished drawing to measure spacing, while steering clear of ESLint's nested hexagons (E).

**What remains untested.** Electric Iris may help existing readers recognize Configra (B). Compare shapes in one color first. No user study establishes recognition or confusion, and this research does not establish trademark clearance.

## Sources

All entries refer to text reviewed on 2026-12-25. The web pages' implementation stacks are unknown. Image permissions are unknown and images are excluded from reuse.

| Key | Author and medium                                                                                                                   | Platform and implementation | Purpose                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------- |
| A   | CassidyDC [README](../../../README.md) and [package metadata](../../../package.json)                                                | Node.js CLI, TypeScript     | Verify spelling, audience and what developers keep.      |
| B   | CassidyDC [cleanup record](../../../dev/docs/references/removed-files.md#logo-concepts-under-devassetslogos) and README image paths | Repository, Markdown        | Identify current uses and preserve archived work.        |
| C   | [Ultracite product page](https://www.ultracite.ai/)                                                                                 | Web                         | Check which promises other preset tools make.            |
| D   | [Biome product page](https://biomejs.dev/)                                                                                          | Web                         | Compare a tool that runs checks itself.                  |
| E   | [ESLint branding guide](https://eslint.org/branding/)                                                                               | Web                         | Identify geometric overlap and a way to specify spacing. |
