import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { PaseoProviderSnapshotResult } from "@getpaseo/client";
import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { expect, type TestContext, test, vi } from "vitest";
import { creationConfig, openInstructions, workspaceDefaults } from "../server/hooks";
import { awfVersions, changeProject, gitStatus, ownerEndpoint, registeredProject } from "../server/projects";
import { organizationSettings } from "../shared/model";
import { awfVersionsRpc, createProjectRpc, deleteProjectRpc, gitStatusRpc, renameProjectRpc } from "../shared/rpc";

const local = { serverId: "local", projectId: "abc" };
const project = { projectId: "abc", projectDisplayName: "app", projectRootPath: "/example", projectKind: "git" as const };
const expected = { ...local, expectedName: project.projectDisplayName, expectedPath: project.projectRootPath };
const api = {
  hosts: { list: async () => ({ self: { serverId: "local", label: "test" }, hosts: [] }) },
  projects: { list: async () => ({ requestId: "req", projects: [project] }) },
};
test("a project is resolved by exact ID on this host only", async () => {
  expect(await registeredProject(api, local)).toEqual(project);
  await expect(registeredProject(api, { ...local, serverId: "remote" })).rejects.toThrow(/host/i);
  await expect(registeredProject(api, { ...local, projectId: "ab" })).rejects.toThrow(/project/i);
  expect(gitStatusRpc.input.safeParse({ ...local, path: "/other" }).success).toBe(false);
  expect(deleteProjectRpc.input.safeParse(expected).success).toBe(false);
  expect(deleteProjectRpc.input.safeParse({ ...expected, confirm: true, force: true }).success).toBe(false);
  expect(createProjectRpc.input.safeParse({ serverId: "local", path: "" }).success).toBe(false);
  await expect(changeProject(api, { serverId: "local", path: "relative" })).rejects.toThrow(/absolute/);
  await expect(changeProject(api, { ...expected, serverId: "remote", confirm: true })).rejects.toThrow(/host/i);
  await expect(changeProject(api, { ...expected, projectId: "ab", name: "new" })).rejects.toThrow(/project/i);
});

test("AWF versions come only from registered roots on this host and isolate unreadable markers", async ({ onTestFinished }) => {
  const root = await mkdtemp(join(tmpdir(), "bp awf "));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, ".awf"));
  await writeFile(join(root, ".awf", "VERSION"), "0.70.0\n");
  await mkdir(join(root, "nested"));
  await mkdir(join(root, "invalid", ".awf"), { recursive: true });
  await writeFile(join(root, "invalid", ".awf", "VERSION"), "invalid content");
  const projects = [
    { ...project, projectId: "invalid", projectRootPath: join(root, "invalid") },
    { ...project, projectId: "nested", projectRootPath: join(root, "nested") },
    { ...project, projectRootPath: root },
  ];
  const directory = { ...api, projects: { list: async () => ({ requestId: "req", projects }) } };
  expect(awfVersionsRpc.input.safeParse({ serverId: "local", path: root }).success).toBe(false);
  await expect(awfVersions(directory, "remote")).rejects.toThrow(/host/i);
  const versions = awfVersionsRpc.output.parse(await awfVersions(directory, "local"));
  expect(versions).toEqual([
    { projectId: "invalid", version: null },
    { projectId: "abc", version: "0.70.0" },
  ]);
});

test("rename and delete require both the name and path shown at confirmation", () => {
  for (const [rpc, change] of [
    [renameProjectRpc, { name: "new" }],
    [deleteProjectRpc, { confirm: true }],
  ] as const) {
    expect(rpc.input.safeParse({ ...local, ...change }).success).toBe(false);
    expect(rpc.input.safeParse({ ...expected, ...change }).success).toBe(true);
    expect(rpc.input.safeParse({ ...local, ...change, expectedName: expected.expectedName }).success).toBe(false);
    expect(rpc.input.safeParse({ ...local, ...change, expectedPath: expected.expectedPath }).success).toBe(false);
  }
});

test("project mutations require the plugin's own worker and a private owner socket", () => {
  const valid = { serverId: "local", pid: process.ppid, ownerEndpoint: "/tmp/paseo/owner-a123456789012345.sock" };
  expect(ownerEndpoint(valid, local.serverId)).toBe(valid.ownerEndpoint);
  for (const invalid of [
    {},
    { ...valid, pid: 0 },
    { ...valid, serverId: "other" },
    { ...valid, ownerEndpoint: "localhost:5050" },
    { ...valid, ownerEndpoint: "/tmp/unrelated.sock" },
  ]) {
    expect(() => ownerEndpoint(invalid, local.serverId)).toThrow();
  }
});

async function temporaryWorker({ onTestFinished }: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "bp worker "));
  onTestFinished(() => rm(home, { recursive: true, force: true }));
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  vi.stubEnv("PASEO_HOME", home);
  vi.stubEnv("PASEO_CLI", join(home, "missing"));
  return home;
}

test("rename and delete reject stale confirmations before invoking the CLI", async (context) => {
  await temporaryWorker(context);
  const renamed = {
    ...api,
    projects: { list: async () => ({ requestId: "req", projects: [{ ...project, projectCustomName: "Renamed" }] }) },
  };
  for (const change of [{ name: "new" }, { confirm: true }] as const) {
    await expect(changeProject(renamed, { ...expected, ...change })).rejects.toThrow(/changed/i);
    await expect(changeProject(api, { ...expected, ...change, expectedPath: "/old" })).rejects.toThrow(/changed/i);
  }
  await expect(changeProject(renamed, { ...expected, expectedName: "Renamed", confirm: true })).rejects.toThrow(
    /verify the local Paseo worker/,
  );
});

test("refuse project changes when worker metadata is unavailable or malformed", async (context) => {
  const home = await temporaryWorker(context);
  const change = () => changeProject(api, { ...expected, name: "Example" });
  await expect(change()).rejects.toThrow(/verify the local Paseo worker/);
  await writeFile(join(home, "worker-owner-endpoint.json"), "{");
  await expect(change()).rejects.toThrow(/verify the local Paseo worker/);
});

test("Git reports dirty files and local branches from the registered checkout", async ({ onTestFinished }) => {
  const cwd = await mkdtemp(join(tmpdir(), "bp git "));
  onTestFinished(() => rm(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    promisify(execFile)("git", ["-C", cwd, ...args], { env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" } });
  await git("init", "-q", "-b", "main");
  await git(
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "init",
  );
  await git("branch", "topic");
  await git("config", "color.status", "always");
  await writeFile(join(cwd, "new.txt"), "test");
  const result = await gitStatus({ ...project, projectRootPath: cwd });
  expect(result.status).toContain("?? new.txt");
  expect(result.status).toContain("main");
  expect(result.status).not.toContain("\x1b[");
  expect(result.branches).toEqual(["main", "topic"]);
  await expect(gitStatus({ ...project, projectKind: "non_git" })).rejects.toThrow(/git/i);
});

const models: PaseoProviderSnapshotResult["entries"] = [
  {
    provider: "target",
    status: "ready",
    enabled: true,
    models: [
      { provider: "target", id: "m", label: "model", isDefault: true, thinkingOptions: [{ id: "high", label: "High" }] },
      { provider: "target", id: "other", label: "other" },
    ],
  },
];
const defaults = { provider: "target", model: "m", reasoning: "high" };
test("use supported defaults without overwriting choices for the selected provider", () => {
  const config = { provider: "target", cwd: "/example", systemPrompt: "prior" };
  expect(creationConfig(config, defaults, models)).toEqual({ ...config, model: "m", thinkingOptionId: "high" });
  expect(creationConfig(config, { model: "unknown", reasoning: "invalid" }, models)).toEqual(config);
  const chosen = { ...config, model: "other", thinkingOptionId: "low" };
  expect(creationConfig(chosen, defaults, models)).toEqual(chosen);
  expect(creationConfig(config, defaults, [])).toEqual(config);
});
test("switch providers without carrying stale model IDs or dropping provider options", () => {
  const config = { provider: "old", model: "old-model", thinkingOptionId: "old-option", cwd: "/example" };
  expect(creationConfig(config, defaults, models)).toEqual({ provider: "target", model: "m", thinkingOptionId: "high", cwd: "/example" });
  const configured = { ...config, providerOptions: { feature: true } };
  expect(creationConfig(configured, defaults, models)).toEqual(configured);
  expect(creationConfig(config, defaults, [])).toEqual(config);
});

test("resolve the workspace's project, including worktrees, without matching by path or prefix", async () => {
  const org = organizationSettings.schema.parse({ projects: { abc: { defaults: { model: "m" } } } });
  const list = async () => ({
    entries: [
      { id: "work-extra", projectId: "other" },
      { id: "work", projectId: "abc" },
    ],
  });
  expect((await workspaceDefaults(org, "work", list))?.model).toBe("m");
  expect(await workspaceDefaults(org, "wor", list)).toBeUndefined();
});

test("append instructions to supported interactive opens only, retaining earlier contributions", async () => {
  const request: PluginSessionOpenRequest = {
    agentId: "agent",
    workspaceId: "work",
    provider: "target",
    cwd: "/example",
    reason: "resume",
    purpose: "interactive",
    title: null,
    background: false,
    labels: {},
    metadata: {},
    capabilities: { tools: false, disabledTools: [], appendSystemPrompt: true, mcpServers: false },
    appendSystemPrompt: ["earlier"],
    tools: [],
    env: { flag: "on" },
    mcpServers: {},
  };
  const read = vi.fn(async () => ({ prompt: "project" }));
  expect(await openInstructions(request, read)).toEqual({ ...request, appendSystemPrompt: ["earlier", "project"] });
  expect(await openInstructions({ ...request, purpose: "history" }, read)).toBeUndefined();
  expect(await openInstructions({ ...request, background: true }, read)).toBeUndefined();
  expect(
    await openInstructions({ ...request, capabilities: { ...request.capabilities, appendSystemPrompt: false } }, read),
  ).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
  expect(await openInstructions(request, async () => ({ prompt: "" }))).toBeUndefined();
});
