import type { PluginClientContribution } from "@getpaseo/plugin/client";

// Keep activation inert until the first client contribution is ready.
const contribute: PluginClientContribution = () => () => {};

export default contribute;
