import { build } from "esbuild";
import { bundle } from "harness-tooling/bundle";

const [mode, ...extra] = process.argv.slice(2);
if ((mode !== "write" && mode !== "check") || extra.length) throw new Error("Use npm run bundle or npm run bundle:check.");
await bundle(build, new URL("../", import.meta.url), [{ entry: "server/feature.ts", output: "server/core.mjs" }], mode);
