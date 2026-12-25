import { expect, test, vi } from "vitest";
import { projectActivity } from "../client/Detail";

// The selector operates on snapshots without a native renderer.
vi.mock("react-native", () => ({}));

const workspace = {
  hostId: "one",
  id: "shared",
  projectId: "app",
  background: false,
  lastPromptAt: null,
  createdAt: "2026-03-01",
  indicator: "needs_input" as const,
};
const agent = {
  id: "agent",
  hostId: "one",
  workspaceId: "shared",
  background: false,
  lastActivityAt: "2026-03-05",
  requiresAttention: true,
  attentionReason: "permission" as const,
};

test("details associate each workspace and agent with the selected host and project", () => {
  const rows = projectActivity(
    "one",
    "app",
    [
      workspace,
      { ...workspace, hostId: "two" },
      { ...workspace, id: "another", projectId: "other" },
      { ...workspace, id: "helper", background: true },
    ],
    [agent, { ...agent, hostId: "two" }, { ...agent, background: true }, { ...agent, workspaceId: "another" }],
  );
  expect(rows.map((row) => row.workspace)).toEqual([workspace]);
  expect(rows[0]?.agents).toEqual([agent]);
});

test("details show recent activity first including new prompts and workspaces without agents", () => {
  const empty = { ...workspace, id: "empty", lastPromptAt: "2026-03-03" };
  const latest = { ...workspace, id: "latest", lastPromptAt: "2026-03-06" };
  const previous = { ...agent, id: "previous", lastActivityAt: "2026-03-02" };
  const rows = projectActivity("one", "app", [empty, workspace, latest], [previous, agent]);
  expect(rows.map((row) => row.workspace.id)).toEqual(["latest", "shared", "empty"]);
  expect(rows[1]?.agents).toEqual([agent, previous]);
  expect(rows[1]?.pending.map((request) => request.agent)).toEqual([agent, previous]);
});

test("details show one row per workspace and agent even if snapshots are repeated", () => {
  const rows = projectActivity("one", "app", [workspace, workspace], [agent, agent]);
  expect(rows.map((row) => row.agents)).toEqual([[agent]]);
  expect(rows[0]?.pending).toEqual([{ hostId: "one", workspace, agent }]);
  expect(projectActivity("one", "app", [workspace], [])[0]?.pending).toEqual([{ hostId: "one", workspace, agent: null }]);
});
