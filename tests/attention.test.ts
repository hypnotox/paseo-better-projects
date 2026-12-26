import { expect, test } from "vitest";
import { groupActivity, headerCount, sidebarActivity } from "../client/attention";

const workspace = { id: "shared", hostId: "one", indicator: "needs_input", background: false } as const;
const agent = {
  id: "agent",
  hostId: "one",
  workspaceId: "shared",
  background: false,
  requiresAttention: true,
  attentionReason: "permission" as const,
};

const session = {
  ...workspace,
  indicator: "done" as const,
  projectId: null,
  pinnedAt: null,
  archivingAt: null,
  lastPromptAt: null,
  createdAt: "2026-03-01",
};

test("the sidebar keeps idle and projectless sessions once across hosts, independent of the project tree", () => {
  const remote = { ...session, hostId: "two", projectId: "hidden", lastPromptAt: "2026-03-02" };
  const localAgent = { ...agent, lastActivityAt: "2026-03-03" };
  const { sessions, pending } = sidebarActivity(
    [remote, session, remote, { ...session, id: "helper", background: true }, { ...session, id: "archiving", archivingAt: "2026-03-04" }],
    [localAgent, localAgent, { ...localAgent, id: "background", background: true }],
  );
  expect(sessions.map(({ workspace, agents }) => [workspace, agents])).toEqual([
    [session, [localAgent]],
    [remote, []],
  ]);
  expect(pending).toEqual([{ hostId: "one", workspace: session, agent: localAgent }]);
});

test("the sidebar lists newest pins first, then recent prompts and new workspaces", () => {
  const first = { ...session, id: "first", pinnedAt: "2026-03-04" };
  const second = { ...session, id: "second", pinnedAt: "2026-03-02", lastPromptAt: "2026-03-10" };
  const recent = { ...session, id: "recent", lastPromptAt: "2026-03-08" };
  const fresh = { ...session, id: "fresh", createdAt: "2026-03-06" };
  expect(sidebarActivity([session, fresh, second, recent, first], []).sessions.map(({ workspace }) => workspace)).toEqual([
    first,
    second,
    recent,
    fresh,
    session,
  ]);
});

test("pending requests link each waiting agent once, with a fallback on the other host", () => {
  const otherHost = { ...workspace, hostId: "two" };
  const another = { ...agent, id: "another" };
  const requests = groupActivity([workspace, otherHost, otherHost], [agent, agent, another]).pending;
  expect(requests).toHaveLength(3);
  expect(requests).toEqual(
    expect.arrayContaining([
      { hostId: "one", workspace, agent },
      { hostId: "one", workspace, agent: another },
      { hostId: "two", workspace: otherHost, agent: null },
    ]),
  );
});

test("agents on different hosts retain their links while workspace snapshots are loading", () => {
  const remote = { ...agent, hostId: "two" };
  expect(groupActivity([], [agent, remote]).pending).toEqual([
    { hostId: "one", workspace: undefined, agent },
    { hostId: "two", workspace: undefined, agent: remote },
  ]);
});

test("background work and completion notifications do not create or mask requests", () => {
  const helper = { ...workspace, id: "helper", background: true };
  const requests = groupActivity(
    [workspace, helper],
    [
      { ...agent, background: true },
      { ...agent, id: "hidden", workspaceId: helper.id },
      { ...agent, id: "finished", attentionReason: "finished" },
      { ...agent, id: "handled", requiresAttention: false },
    ],
  ).pending;
  expect(requests).toEqual([{ hostId: "one", workspace, agent: null }]);
});

test("the header excludes background workspace agents and counts a waiting workspace once", () => {
  const requests = [
    { key: "team", items: [agent, agent] },
    { key: "helper", items: [agent] },
  ];
  expect(headerCount(requests, [{ key: "other" }, { key: "team" }], [{ key: "helper" }])).toBe(3);
});
