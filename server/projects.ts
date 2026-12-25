import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { readAwfVersion } from "paseo-plugin-core/awf";
import { z } from "zod";
import type { awfVersionsRpc, createProjectRpc, deleteProjectRpc, gitStatusRpc, renameProjectRpc } from "../shared/rpc";

const execute = promisify(execFile);

type PaseoApi = PluginHandlerContext["paseo"];
type PaseoProject = Awaited<ReturnType<PaseoApi["projects"]["list"]>>["projects"][number];
type Directory = {
  hosts: Pick<PaseoApi["hosts"], "list">;
  projects: Pick<PaseoApi["projects"], "list">;
};

async function localProjects(paseo: Directory, serverId: string): Promise<PaseoProject[]> {
  const { self } = await paseo.hosts.list();
  if (self.serverId !== serverId) throw new Error("Open Better Projects on the project's host.");
  return (await paseo.projects.list()).projects;
}

export async function awfVersions(paseo: Directory, serverId: string): Promise<RpcOutput<typeof awfVersionsRpc>> {
  const versions: RpcOutput<typeof awfVersionsRpc> = [];
  for (const { projectId, projectRootPath } of await localProjects(paseo, serverId)) {
    try {
      const version = await readAwfVersion(projectRootPath);
      if (version !== null) versions.push({ projectId, version });
    } catch {
      versions.push({ projectId, version: null });
    }
  }
  return versions;
}

export async function registeredProject(paseo: Directory, { serverId, projectId }: RpcInput<typeof gitStatusRpc>): Promise<PaseoProject> {
  const project = (await localProjects(paseo, serverId)).find((entry) => entry.projectId === projectId);
  if (!project) throw new Error("Project not found on this host. Refresh the list.");
  return project;
}

// In 0.22.4 the daemon worker forks plugin processes directly. A CLI launched
// without an explicit endpoint could follow a different home or remote host.
const owner = z.object({ pid: z.number(), serverId: z.string(), ownerEndpoint: z.string() });
const workerError = "Cannot verify the local Paseo worker. Project changes are disabled.";
export function ownerEndpoint(metadata: unknown, serverId: string): string {
  const parsed = owner.safeParse(metadata);
  if (parsed.success) {
    const { pid, serverId: workerId, ownerEndpoint: endpoint } = parsed.data;
    const socket = isAbsolute(endpoint) && /\/owner-[a-f0-9]{16}\.sock$/.test(endpoint);
    const pipe = /^\\\\\.\\pipe\\paseo-owner-[a-f0-9]{32}$/.test(endpoint);
    if (pid === process.ppid && workerId === serverId && (socket || pipe)) return endpoint;
  }
  throw new Error(workerError);
}

const success = z.object({ projectId: z.string().min(1) });
const failure = z.object({ error: z.object({ message: z.string() }) });
const commandError = z.object({ stdout: z.string(), stderr: z.string() });

async function command(serverId: string, action: "create" | "rename" | "delete", ...args: string[]): Promise<{ projectId: string }> {
  const home = process.env.PASEO_HOME || join(homedir(), ".paseo");
  let metadata: unknown;
  try {
    metadata = JSON.parse(await readFile(join(home, "worker-owner-endpoint.json"), "utf8"));
  } catch (cause) {
    throw new Error(workerError, { cause });
  }
  const endpoint = ownerEndpoint(metadata, serverId);
  const env: NodeJS.ProcessEnv = { ...process.env, PASEO_HOME: home };
  delete env.PASEO_HOST;
  delete env.PASEO_PASSWORD;
  try {
    const { stdout } = await execute(process.env.PASEO_CLI || "paseo", ["project", action, "--host", endpoint, "--json", "--", ...args], {
      env,
      timeout: 30000,
    });
    return success.parse(JSON.parse(stdout));
  } catch (cause) {
    const output = commandError.safeParse(cause);
    if (output.success) {
      for (const stream of [output.data.stdout, output.data.stderr]) {
        if (!stream.trim().startsWith("{")) continue;
        const error = failure.safeParse(JSON.parse(stream));
        if (error.success) throw new Error(error.data.error.message, { cause });
      }
    }
    throw new Error("Paseo CLI could not confirm the project change. Check the project list and CLI installation.", { cause });
  }
}

type Change = RpcInput<typeof createProjectRpc | typeof renameProjectRpc | typeof deleteProjectRpc>;

export async function changeProject(paseo: Directory, input: Change): Promise<{ projectId: string }> {
  const { serverId } = input;
  if ("path" in input) {
    if (!isAbsolute(input.path)) throw new Error("Provide an absolute directory path on this host.");
    const projects = await localProjects(paseo, serverId);
    const created = await command(serverId, "create", input.path);
    // Paseo returns the existing ID if the directory was already registered.
    if (projects.some((p) => p.projectId === created.projectId))
      throw new Error("This project is already registered. Rename it in project details.");
    if (!input.name) return created;
    try {
      return await command(serverId, "rename", created.projectId, input.name);
    } catch (cause) {
      throw new Error("Project registered, but naming failed. Refresh the list and rename it.", { cause });
    }
  }
  const project = await registeredProject(paseo, input);
  const currentName = project.projectCustomName ?? project.projectDisplayName;
  if (currentName !== input.expectedName || project.projectRootPath !== input.expectedPath) {
    throw new Error("The project name or path changed. Refresh the list and try again.");
  }
  if ("confirm" in input) return command(serverId, "delete", project.projectId);
  return command(serverId, "rename", project.projectId, input.name);
}

export async function gitStatus(project: PaseoProject): Promise<RpcOutput<typeof gitStatusRpc>> {
  if (project.projectKind !== "git") throw new Error("This project is not a Git checkout.");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const git = async (...args: string[]) => {
    const { stdout } = await execute("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", project.projectRootPath, ...args], {
      env,
      timeout: 10000,
    });
    return stdout.trimEnd();
  };
  const [status, branches] = await Promise.all([
    git("status", "--porcelain=v1", "--branch", "--ignore-submodules=all"),
    git("for-each-ref", "--sort=refname", "--format=%(refname:strip=2)", "refs/heads/"),
  ]);
  return { status, branches: branches.split("\n").filter(Boolean) };
}
