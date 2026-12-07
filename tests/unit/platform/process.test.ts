import { describe, expect, it } from "vitest";
import { childEnvironment } from "../../../src/platform/process.js";

describe("child process environment", () => {
  it("drops the package npx was told to run, so a nested npx doesn't try to install it", () => {
    const environment = childEnvironment({
      PATH: "/usr/bin",
      npm_config_package: "/tmp/cassidydc-configra-0.1.0.tgz",
      NPM_CONFIG_PACKAGE: "@cassidydc/configra",
      npm_config_cache: "/tmp/cache",
    });

    expect(environment).toEqual({ PATH: "/usr/bin", npm_config_cache: "/tmp/cache" });
  });
});
