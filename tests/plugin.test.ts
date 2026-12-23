import { satisfies } from "semver";
import { expect, test } from "vitest";
import { devDependencies } from "../package.json";
import manifest from "../paseo-plugin.json";

test("the Paseo release used for type checking meets the manifest requirement", () => {
  expect(satisfies(devDependencies["@getpaseo/plugin"], manifest.requirements.paseo)).toBe(true);
});
