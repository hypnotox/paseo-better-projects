import { isRecord, planWorkspacePrefixSync, planWorkspaceTopicWrite, WORKSPACE_PREFIX_KEY } from "paseo-plugin-core";
import type { Feature, Json } from "paseo-plugin-core/runtime/modules";

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function validatePrefix(input: Json): asserts input is { title: string | null; prefix: string | null; key: string | null } {
  if (!isRecord(input) || !nullableText(input.title) || !nullableText(input.prefix) || !nullableText(input.key)) {
    throw new Error("Expected workspace title, stored prefix and project key.");
  }
}

export default {
  operations: {
    "workspace.prefix.plan": {
      validate: validatePrefix,
      execute(input) {
        validatePrefix(input);
        const workspace = { title: input.title, metadata: { [WORKSPACE_PREFIX_KEY]: input.prefix } };
        return { ...planWorkspacePrefixSync(workspace, input.key) };
      },
    },
  },
  hooks: {
    "workspace.title.set": {
      guard(input) {
        if (!isRecord(input) || typeof input.topic !== "string" || !nullableText(input.prefix)) return false;
        const workspace = { metadata: { [WORKSPACE_PREFIX_KEY]: input.prefix } };
        return planWorkspaceTopicWrite(workspace, input.topic) !== null || "The topic is empty after removing the project prefix.";
      },
    },
  },
} satisfies Feature;
