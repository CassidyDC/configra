import { describe, expect, it } from "vitest";
import { composerPhpVersion } from "../../../src/generator/wordpress.js";
import { memorySnapshot } from "../../fixtures/memory.js";

describe("composerPhpVersion", () => {
  const read = (php: string) =>
    composerPhpVersion(memorySnapshot({ "composer.json": JSON.stringify({ require: { php } }) }));

  it.each([
    ["8.1", "8.1"],
    ["8", "8.0"],
    ["^8.2", "8.2"],
    ["~8.1.3", "8.1"],
    ["8.1.*", "8.1"],
    [">= 7.4", "7.4"],
    [">7.4", "7.4"],
    ["7.4 - 8.2", "7.4"],
    ["^8.0|^7.4", "7.4"],
    ["^8.0 || ^7.4", "7.4"],
    ["<9,>=8.1", "8.1"],
    [">=7.4 !=8.0.1", "7.4"],
    ["^8.1@dev", "8.1"],
  ])("reads the lowest version %s allows", (constraint, expected) => {
    expect(read(constraint)).toBe(expected);
  });

  it.each(["*", "", "<9", "<=8.4", "!=8.0", ">=0", "^8.1 || *", "dev-main"])(
    "finds no version when %j sets no lower limit",
    (constraint) => {
      expect(read(constraint)).toBeUndefined();
    },
  );
});
