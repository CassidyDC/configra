import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  beforePendingRuns,
  pendingRun,
  readPendingRuns,
  serializePendingRuns,
  withPendingRuns,
  type PendingRun,
} from "../../../src/generator/pending.js";
import { textHash } from "../../../src/platform/filesystem.js";
import type { OwnershipState, StateEntry } from "../../../src/schemas/state.js";
import { memorySnapshot } from "../../fixtures/memory.js";

const stateOf = (files: Record<string, StateEntry>): OwnershipState => ({
  version: 1,
  configraVersion: "0.1.0",
  files,
});

/**
 * Returns a run that was going to write one file, with what Configra would own in it.
 */
function runOf(path: string, content: string | null, entry?: StateEntry): PendingRun {
  return pendingRun([{ path, content }], stateOf(entry ? { [path]: entry } : {}), memorySnapshot({}));
}

/**
 * Returns what Configra owns after unfinished runs, for the files on disk and the state recorded before them.
 */
function ownedAfter(
  runs: PendingRun[],
  disk: Record<string, string>,
  before: Record<string, StateEntry> = {},
): Record<string, StateEntry> {
  return withPendingRuns(stateOf(before), runs, memorySnapshot(disk))?.files ?? {};
}

describe("ownership after an unfinished run", () => {
  const file = (content: string): StateEntry => ({ kind: "file", hash: textHash(content) });

  it("owns a file the run wrote, in either line ending", () => {
    const run = runOf("a.mjs", "new\n", file("new\n"));

    expect(ownedAfter([run], { "a.mjs": "new\n" })).toEqual({ "a.mjs": file("new\n") });
    expect(ownedAfter([run], { "a.mjs": "new\r\n" })).toEqual({ "a.mjs": file("new\n") });
  });

  it("keeps the earlier ownership of a file the run hadn't written or that was edited since", () => {
    const run = runOf("a.mjs", "new\n", file("new\n"));
    const before = { "a.mjs": file("old\n") };

    expect(ownedAfter([run], { "a.mjs": "old\n" }, before)).toEqual(before);
    expect(ownedAfter([run], { "a.mjs": "edited\n" })).toEqual({});
    expect(ownedAfter([run], {})).toEqual({});
  });

  it("claims an entry file only when it holds what the run wrote", () => {
    const run = runOf("prettier.config.js", "import x;\n", { kind: "entry" });

    expect(ownedAfter([run], { "prettier.config.js": "import x;\n" })).toEqual({
      "prettier.config.js": { kind: "entry" },
    });
    expect(ownedAfter([run], { "prettier.config.js": "export default {};\n" })).toEqual({});
  });

  it("drops a file the run deleted and keeps one it hadn't deleted yet", () => {
    const before = { "a.mjs": file("old\n") };

    expect(ownedAfter([runOf("a.mjs", null)], {}, before)).toEqual({});
    expect(ownedAfter([runOf("a.mjs", null)], { "a.mjs": "old\n" }, before)).toEqual(before);
  });

  it("sorts out the lines of a file edited since", () => {
    const lines = (...owned: string[]): StateEntry => ({ kind: "lines", lines: owned });
    const run = runOf(".gitignore", "mine\nkept\nadded\ngone\n", lines("kept", "added", "gone"));
    const before = { ".gitignore": lines("kept", "removed", "deleted", "gone") };

    // The run added `added` and dropped `removed`. The project then dropped `gone` and wrote `more`.
    expect(ownedAfter([run], { ".gitignore": "mine\nkept\nadded\nmore\n" }, before)).toEqual({
      ".gitignore": lines("kept", "gone", "added"),
    });

    // Nothing the run planned is there, so nothing new is owned.
    expect(ownedAfter([run], { ".gitignore": "mine\n" })).toEqual({});
  });

  it("sorts out the fields of a manifest edited since", () => {
    const fields = (owned: Record<string, string>): StateEntry => ({ kind: "fields", fields: owned });
    const run = runOf("package.json", "{}", fields({ "/scripts/lint": "new", "/scripts/test": "t" }));
    const before = { "package.json": fields({ "/scripts/lint": "old", "/scripts/old": "o", "/scripts/stay": "s" }) };
    const disk = { "package.json": JSON.stringify({ scripts: { lint: "new", test: "mine", stay: "s", build: "b" } }) };

    expect(ownedAfter([run], disk, before)).toEqual({
      "package.json": fields({ "/scripts/lint": "new", "/scripts/stay": "s" }),
    });

    // A manifest that can't be parsed keeps what was recorded, and the plan reports it.
    expect(ownedAfter([run], { "package.json": "{" }, before)).toEqual(before);
  });

  it("sorts out the settings of a file edited since", () => {
    const path = ".vscode/settings.json";
    const settings = (keys: Record<string, string>, items: Record<string, string[]>): StateEntry => ({
      kind: "settings",
      keys,
      items,
    });
    const run = runOf(path, "{}", settings({ "/a": "1", "/b": "2" }, { "/list": ["x", "y"] }));

    expect(ownedAfter([run], { [path]: '{ "a": "1", "b": "mine", "list": ["y", "z"] } // note\n' })).toEqual({
      [path]: settings({ "/a": "1" }, { "/list": ["y"] }),
    });
    expect(ownedAfter([run], { [path]: "{" })).toEqual({});
  });

  it("follows several unfinished runs in order", () => {
    const first = runOf("a.mjs", "one\n", file("one\n"));
    const second = runOf("a.mjs", "two\n", file("two\n"));

    expect(ownedAfter([first, second], { "a.mjs": "one\n" })).toEqual({ "a.mjs": file("one\n") });
    expect(ownedAfter([first, second], { "a.mjs": "two\n" })).toEqual({ "a.mjs": file("two\n") });
    expect(ownedAfter([first, runOf("a.mjs", null)], {})).toEqual({});
  });

  it("keeps the Composer packages of a run whose composer.json changes are there", () => {
    const fields: StateEntry = { kind: "fields", fields: { "/require-dev/a~1b": "^1" } };
    const manifest = '{ "require-dev": { "a/b": "^1" } }';
    const planned: OwnershipState = {
      ...stateOf({ "composer.json": fields, "app/composer.json": fields, "app/a.mjs": { kind: "entry" } }),
      pendingComposer: ["a/b"],
      packages: { app: { pendingComposer: ["a/b"] }, other: { pendingComposer: ["a/b"] } },
    };

    const run = pendingRun(
      ["composer.json", "app/composer.json", "app/a.mjs", "other/composer.json"].map((path) => ({
        path,
        content: manifest,
      })),
      planned,
      memorySnapshot({}),
    );

    const after = (disk: Record<string, string>) => {
      const state = withPendingRuns({ ...stateOf({}), pendingComposer: ["c/d"] }, [run], memorySnapshot(disk));

      return { pendingComposer: state?.pendingComposer, packages: state?.packages };
    };

    expect(after({ "composer.json": manifest, "app/composer.json": manifest })).toEqual({
      pendingComposer: ["c/d", "a/b"],
      packages: { app: { pendingComposer: ["a/b"] } },
    });

    // An edit since the run stopped doesn't hide that its packages were declared.
    expect(after({ "composer.json": '{ "name": "x", "require-dev": { "a/b": "^1" } }' }).pendingComposer).toEqual([
      "c/d",
      "a/b",
    ]);
    expect(after({ "composer.json": "{}", "app/a.mjs": manifest })).toEqual({
      pendingComposer: ["c/d"],
      packages: { app: {} },
    });
  });

  it("records no state when nothing was recorded and nothing was written", () => {
    expect(withPendingRuns(undefined, [runOf("a.mjs", "new\n", file("new\n"))], memorySnapshot({}))).toBeUndefined();
    expect(withPendingRuns(undefined, [], memorySnapshot({}))).toBeUndefined();
  });
});

describe("the project before an unfinished run", () => {
  it("leaves out the files the run created, unless they've been edited since", () => {
    const start = memorySnapshot({ "app/go.mod": "module app\n", "app/own.json": "{}\n" });
    const writes = ["app/package.json", "app/own.json", "app/edited.json"].map((path) => ({ path, content: "new\n" }));
    const run = pendingRun(writes, stateOf({}), start);
    const before = beforePendingRuns(
      [run],
      memorySnapshot({
        "app/go.mod": "module app\n",
        "app/package.json": "new\n",
        "app/own.json": "new\n",
        "app/edited.json": "mine\n",
      }),
    );

    expect(before.list("app").map(({ name }) => name)).toEqual(["edited.json", "go.mod", "own.json"]);
    expect(before.exists("app/package.json")).toBe(false);
    expect(before.within("app").read("edited.json")).toBe("mine\n");
  });
});

describe("reading the marker", () => {
  let directory: string;
  let marker: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "configra-pending-"));
    marker = join(directory, "pending.json");
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it("returns the runs it was written with, and undefined without a marker", () => {
    const run = runOf("a.mjs", "new\n", { kind: "entry" });

    expect(readPendingRuns(marker)).toBeUndefined();
    writeFileSync(marker, serializePendingRuns([run]));
    expect(readPendingRuns(marker)).toEqual([run]);
  });

  it("takes nothing from a marker it can't trust", () => {
    const outside = serializePendingRuns([runOf("../outside.txt", "x", { kind: "entry" })]);

    for (const text of ["{", "[]", '{ "version": 1, "paths": ["a"] }', '{ "version": 2, "runs": [] }', outside]) {
      writeFileSync(marker, text);
      expect(readPendingRuns(marker), text).toEqual([]);
    }
  });
});
