import type { PluginHookContext } from "@getpaseo/plugin/server";
import { createAdapter } from "paseo-plugin-core/runtime";
import { openInstructions, resolveCreationConfig, workspaceDefaults } from "./server/hooks";
import { WorkspacePrefixCoordinator } from "./server/prefix";
import { awfVersions, changeProject, gitStatus, registeredProject } from "./server/projects";
import type { EffectiveDefaults } from "./shared/defaults";
import { organizationSettings, sharedTree } from "./shared/model";
import { awfVersionsRpc, createProjectRpc, deleteProjectRpc, gitStatusRpc, identityRpc, renameProjectRpc, watchTree } from "./shared/rpc";

// A rejected before hook would block the agent. Keep Paseo's choices when
// the settings, workspace or provider lookup is unavailable.
function skipDefaults(): undefined {
  console.warn("Better Projects could not load agent defaults. Keeping the current settings.");
  return undefined;
}

export default createAdapter({ id: "hypnotox-better-projects" }, (server, adapter) => {
  const settings = server.registerSettings(organizationSettings);
  const prefixes = new WorkspacePrefixCoordinator(settings, adapter);
  const startPrefixes = (paseo: PluginHookContext["paseo"]) => {
    void prefixes.start(paseo).catch((error) => console.warn("Better Projects could not start workspace prefix sync.", error));
  };

  server.handle(watchTree, async (_input, { paseo, push }) => {
    startPrefixes(paseo);
    const {
      self: { serverId },
    } = await paseo.hosts.list();
    const emit = (state: Awaited<ReturnType<typeof settings.read>>) =>
      push({ serverId, tree: state.status === "ready" ? sharedTree.parse(state.values) : null });
    let changed = false;
    const stop = settings.subscribe((state) => {
      changed = true;
      return emit(state);
    });
    try {
      const current = await settings.read();
      if (!changed) await emit(current);
      return stop;
    } catch (error) {
      await stop();
      throw error;
    }
  });
  server.handle(identityRpc, async (_input, { paseo }) => {
    startPrefixes(paseo);
    return { serverId: (await paseo.hosts.list()).self.serverId };
  });
  server.handle(awfVersionsRpc, ({ serverId }, { paseo }) => {
    startPrefixes(paseo);
    return awfVersions(paseo, serverId);
  });
  server.handle(createProjectRpc, (input, { paseo }) => {
    startPrefixes(paseo);
    return changeProject(paseo, input);
  });
  server.handle(renameProjectRpc, (input, { paseo }) => {
    startPrefixes(paseo);
    return changeProject(paseo, input);
  });
  server.handle(deleteProjectRpc, (input, { paseo }) => {
    startPrefixes(paseo);
    return changeProject(paseo, input);
  });
  server.handle(gitStatusRpc, async (input, { paseo }) => {
    startPrefixes(paseo);
    return gitStatus(await registeredProject(paseo, input));
  });

  async function defaultsFor(workspaceId: string | null, { paseo }: PluginHookContext): Promise<EffectiveDefaults | undefined> {
    if (!workspaceId) return;
    const state = await settings.read();
    if (state.status !== "ready") return;
    return workspaceDefaults(state.values, workspaceId, (options) => paseo.workspaces.list(options));
  }

  const stopWorkspaceCreateBefore = server.addHook("workspace.create.before", async ({ request }, { paseo }) => {
    startPrefixes(paseo);
    return prefixes.prepareCreate(request, paseo);
  });
  const stopWorkspaceCreateAfter = server.addHook("workspace.create.after", async (_payload, { paseo }) => {
    startPrefixes(paseo);
  });
  const stopWorkspaceArchiveAfter = server.addHook("workspace.archive.after", async ({ workspace }, { paseo }) => {
    startPrefixes(paseo);
    prefixes.onWorkspaceArchived(workspace.id);
  });
  const stopCreate = server.addHook("agent.create.before", async ({ request }, context) => {
    startPrefixes(context.paseo);
    if (request.config.internal) return;
    const defaults = await defaultsFor(request.workspaceId, context).catch(skipDefaults);
    if (!defaults?.provider && !defaults?.model && !defaults?.reasoning) return;
    const config = await resolveCreationConfig(request.config, defaults, context.paseo.providers).catch(skipDefaults);
    if (!config) return;
    return { ...request, config };
  });
  const stopCreateAfter = server.addHook("agent.create.after", async (_payload, { paseo }) => {
    startPrefixes(paseo);
  });
  const stopOpen = server.addHook("agent.open.before", async ({ request }, context) => {
    startPrefixes(context.paseo);
    return openInstructions(request, () => defaultsFor(request.workspaceId, context).catch(skipDefaults));
  });
  const stopTurnBefore = server.addHook("agent.turn.before", async (_payload, { paseo }) => {
    startPrefixes(paseo);
  });
  return () => {
    stopTurnBefore();
    stopOpen();
    stopCreateAfter();
    stopCreate();
    stopWorkspaceArchiveAfter();
    stopWorkspaceCreateAfter();
    stopWorkspaceCreateBefore();
    prefixes.stop();
  };
});
