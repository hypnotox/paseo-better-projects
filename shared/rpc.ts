import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { sharedTree } from "./model";

const id = z.string().min(1);
const host = z.strictObject({ serverId: id });
const target = host.extend({ projectId: id });
const confirmedTarget = target.extend({ expectedName: z.string(), expectedPath: z.string() });
const name = z.string().trim().min(1);
const result = z.object({ projectId: id });

export const identityRpc = defineRpc({ name: "identity", input: z.strictObject({}), output: host });
export const awfVersionsRpc = defineRpc({
  name: "projects.awf",
  input: host,
  // Missing markers are omitted. A null version means the marker could not be read.
  output: z.array(z.object({ projectId: id, version: id.nullable() })),
});
export const createProjectRpc = defineRpc({
  name: "project.create",
  input: host.extend({ path: z.string().min(1), name: name.optional() }),
  output: result,
});
export const renameProjectRpc = defineRpc({ name: "project.rename", input: confirmedTarget.extend({ name }), output: result });
export const deleteProjectRpc = defineRpc({
  name: "project.delete",
  input: confirmedTarget.extend({ confirm: z.literal(true) }),
  output: result,
});
export const gitStatusRpc = defineRpc({
  name: "project.git",
  input: target,
  output: z.object({ status: z.string(), branches: z.array(z.string()) }),
});
export const watchTree = defineSubscription({
  name: "tree.watch",
  input: z.strictObject({}),
  event: z.object({ serverId: id, tree: sharedTree.nullable() }),
});
