import { build } from "esbuild";
import { bundleHooks } from "paseo-plugin-core/bundle";

const [mode, ...extra] = process.argv.slice(2);
if ((mode !== "write" && mode !== "check") || extra.length) throw new Error("Use npm run bundle or npm run bundle:check.");
await bundleHooks(build, new URL("../", import.meta.url), [{ entry: "server/feature.ts", output: "server/core.mjs" }], mode);
