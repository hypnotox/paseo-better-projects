import { PLAN_WORKSPACE_PREFIX, readTopicInput, WORKSPACE_PREFIX_KEY } from "paseo-plugin-core/contracts/better-projects";
import { SET_WORKSPACE_TITLE } from "paseo-plugin-core/contracts/workspace-titles";
import type { Feature, Json } from "paseo-plugin-core/runtime/modules";
import { planWorkspacePrefixSync } from "../shared/prefix";

function parsePrefix(input: Json) {
  if (!PLAN_WORKSPACE_PREFIX.isInput(input)) throw new Error("Expected workspace title, stored prefix and project key.");
  return input;
}

export default {
  operations: {
    [PLAN_WORKSPACE_PREFIX.name]: {
      validate(input) {
        parsePrefix(input);
      },
      execute(value) {
        const input = parsePrefix(value);
        const workspace = { title: input.title, metadata: { [WORKSPACE_PREFIX_KEY]: input.prefix } };
        return { ...planWorkspacePrefixSync(workspace, input.key) };
      },
    },
  },
  hooks: {
    [SET_WORKSPACE_TITLE.name]: {
      guard(input) {
        if (!SET_WORKSPACE_TITLE.isInput(input)) return false;
        return readTopicInput(input.topic, input.prefix) !== null || "The topic is empty after removing the project prefix.";
      },
    },
  },
} satisfies Feature;
