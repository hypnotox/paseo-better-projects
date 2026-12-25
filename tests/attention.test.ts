import { expect, test } from "vitest";
import { headerCount, pendingRequests } from "../client/attention";

const workspace = { id: "shared", hostId: "one", indicator: "needs_input", background: false } as const;
const agent = {
  id: "agent",
  hostId: "one",
  workspaceId: "shared",
  background: false,
  requiresAttention: true,
  attentionReason: "permission" as const,
};

test("pending requests link each waiting agent once, with a fallback on the other host", () => {
  const otherHost = { ...workspace, hostId: "two" };
  const another = { ...agent, id: "another" };
  const requests = pendingRequests([workspace, otherHost, otherHost], [agent, agent, another]);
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
  expect(pendingRequests([], [agent, remote])).toEqual([
    { hostId: "one", workspace: undefined, agent },
    { hostId: "two", workspace: undefined, agent: remote },
  ]);
});

test("background work and completion notifications do not create or mask requests", () => {
  const helper = { ...workspace, id: "helper", background: true };
  const requests = pendingRequests(
    [workspace, helper],
    [
      { ...agent, background: true },
      { ...agent, id: "hidden", workspaceId: helper.id },
      { ...agent, id: "finished", attentionReason: "finished" },
      { ...agent, id: "handled", requiresAttention: false },
    ],
  );
  expect(requests).toEqual([{ hostId: "one", workspace, agent: null }]);
});

test("the header excludes background workspace agents and counts a waiting workspace once", () => {
  const requests = [
    { key: "team", items: [agent, agent] },
    { key: "helper", items: [agent] },
  ];
  expect(headerCount(requests, [{ key: "other" }, { key: "team" }], [{ key: "helper" }])).toBe(3);
});
