import { describe, expect, it } from "vitest";
import { addTomlItem, parseToml, removeTomlItem, removeTomlKey, setTomlKey } from "../../src/generator/toml.js";

const project = `# The team's own project file.
[project]
name = "billing" # keep
version = "1.0.0"
dependencies = [
    "django>=5.2", # the LTS release
]

[project.optional-dependencies]
docs = ["sphinx"]

# Packages for development only.
[dependency-groups]
dev = [
  "pytest>=8", # tests
  { include-group = "lint" }
]
lint = ["codespell"]
`;

const groups = ["dependency-groups", "dev"];

describe("editing TOML", () => {
  it("parses comments, dates, big integers, a byte-order mark, and a blank file, and rejects the rest", () => {
    expect(parseToml("\uFEFFday = 1979-05-27 # a date\n")).toEqual({ day: "1979-05-27" });
    expect(parseToml("big = 9223372036854775807\nlimit = inf")).toEqual({
      big: "9223372036854775807",
      limit: "Infinity",
    });
    expect(parseToml(" \n# Nothing yet.\n")).toEqual({});
    expect(parseToml("name = ")).toBeUndefined();
    expect(setTomlKey("name = ", ["version"], "1")).toBeUndefined();
  });

  it("adds an item to a list and leaves every other character alone", () => {
    expect(addTomlItem(project, groups, "ruff>=0.17")).toBe(
      project.replace('  { include-group = "lint" }\n', '  { include-group = "lint" },\n  "ruff>=0.17",\n'),
    );
    expect(addTomlItem(project, ["dependency-groups", "lint"], "ruff")).toBe(
      project.replace('["codespell"]', '["codespell", "ruff"]'),
    );
    expect(addTomlItem('dev = ["a",]\n', ["dev"], "b")).toBe('dev = ["a", "b"]\n');
    expect(addTomlItem("dev = []\n", ["dev"], "b")).toBe('dev = [\n    "b",\n]\n');
    expect(addTomlItem("dev = [\n    # none yet\n]\n", ["dev"], "b")).toBe('dev = [\n    # none yet\n    "b",\n]\n');
    expect(addTomlItem('dev = "a"\n', ["dev"], "b")).toBeUndefined();
  });

  it("creates a list, its table, and a file", () => {
    expect(addTomlItem("", groups, "ruff")).toBe('[dependency-groups]\ndev = [\n    "ruff",\n]\n');
    expect(addTomlItem('[project]\nname = "x"', groups, "ruff")).toBe(
      '[project]\nname = "x"\n\n[dependency-groups]\ndev = [\n    "ruff",\n]\n',
    );
    expect(addTomlItem("[dependency-groups]\n\n[tool.x]\na = 1\n", groups, "ruff")).toBe(
      '[dependency-groups]\ndev = [\n    "ruff",\n]\n\n[tool.x]\na = 1\n',
    );
  });

  it("adds a key next to its table's own keys, however the table is written", () => {
    const extend = ["tool", "ruff", "extend"];

    expect(setTomlKey("[tool.ruff]\nline-length = 100 # wide\n\n[tool.ruff.lint]\nselect = []\n", extend, "a")).toBe(
      '[tool.ruff]\nline-length = 100 # wide\nextend = "a"\n\n[tool.ruff.lint]\nselect = []\n',
    );
    expect(setTomlKey("[project]\nname = 'x'\n\n# Lint rules.\n[tool.ruff.lint]\nselect = []\n", extend, "a")).toBe(
      "[project]\nname = 'x'\n\n[tool.ruff]\nextend = \"a\"\n\n# Lint rules.\n[tool.ruff.lint]\nselect = []\n",
    );
    expect(setTomlKey("[tool]\nruff.line-length = 100\nother = 1\n", extend, "a")).toBe(
      '[tool]\nruff.line-length = 100\nruff.extend = "a"\nother = 1\n',
    );
    expect(setTomlKey("[tool]\nruff.lint.select = []\n", extend, "a")).toBe(
      '[tool]\nruff.lint.select = []\nruff.extend = "a"\n',
    );

    // An inline table can't take a key on a line of its own, so the edit isn't made.
    expect(setTomlKey("[tool]\nruff = { line-length = 100 }\n", extend, "a")).toBeUndefined();
  });

  it("puts a document's own key before its first table", () => {
    expect(setTomlKey("# Our rules.\n[lint]\nselect = []\n", ["extend"], "a")).toBe(
      'extend = "a"\n\n# Our rules.\n[lint]\nselect = []\n',
    );
    expect(setTomlKey("line-length = 100\n\n[lint]\nselect = []\n", ["extend"], "a")).toBe(
      'line-length = 100\nextend = "a"\n\n[lint]\nselect = []\n',
    );
  });

  it("replaces a value and keeps the comment after it", () => {
    expect(setTomlKey(project, ["project", "name"], "invoices")).toBe(project.replace('"billing"', '"invoices"'));
    expect(setTomlKey('a = """\nx # "y"\n"""\nb = 1\n', ["a"], "z")).toBe('a = "z"\nb = 1\n');
  });

  it("removes what it added and gets the original back", () => {
    const added = addTomlItem(project, groups, "ruff") as string;
    const keyed = setTomlKey(added, ["tool", "ruff", "extend"], "a") as string;

    expect(removeTomlItem(removeTomlKey(keyed, ["tool", "ruff", "extend"]) as string, groups, "ruff")).toBe(
      project.replace('  { include-group = "lint" }\n', '  { include-group = "lint" },\n'),
    );
    expect(removeTomlItem('dev = ["a", "b"]\n', ["dev"], "b")).toBe('dev = ["a"]\n');
    expect(removeTomlItem('dev = ["a", "b"]\n', ["dev"], "a")).toBe('dev = ["b"]\n');
    expect(removeTomlItem('dev = [\n  "a", # one\n  "b"\n]\n', ["dev"], "a")).toBe('dev = [\n  "b"\n]\n');
  });

  it("drops a list and a table it leaves empty, and keeps the project's comments", () => {
    expect(removeTomlItem('[a]\nb = 1\n\n[c]\nd = ["e"]\n', ["c", "d"], "e")).toBe("[a]\nb = 1\n");
    expect(removeTomlItem('[c]\nd = ["e"]\n\n# Next\n[a]\nb = 1\n', ["c", "d"], "e")).toBe("# Next\n[a]\nb = 1\n");
    expect(removeTomlItem('[c]\n# Ours\nd = ["e"]\n', ["c", "d"], "e")).toBe("[c]\n# Ours\n");
    expect(removeTomlItem('d = [\n  # Ours\n  "e",\n]\n', ["d"], "e")).toBe("d = [\n  # Ours\n]\n");
    expect(removeTomlKey('extend = "a"\n\n[lint]\nselect = []\n', ["extend"])).toBe("[lint]\nselect = []\n");
  });

  it("keeps CRLF line endings and a byte-order mark", () => {
    const crlf = `\uFEFF${project.replaceAll("\n", "\r\n")}`;
    const changed = addTomlItem(crlf, groups, "ruff") as string;

    expect(changed).toBe(`\uFEFF${(addTomlItem(project, groups, "ruff") as string).replaceAll("\n", "\r\n")}`);
  });

  it("leaves arrays of tables and strings that look like syntax alone", () => {
    const text = `[[tool.mypy.overrides]]\nmodule = "a.*" # ] }\n\n[[tool.mypy.overrides]]\nmodule = 'b"['\n`;

    expect(setTomlKey(text, ["tool", "mypy", "strict"], true)).toBe(`[tool.mypy]\nstrict = true\n\n${text}`);
    expect(setTomlKey('"a.b" = 1\n', ["a.b"], 2)).toBe('"a.b" = 2\n');
  });
});
