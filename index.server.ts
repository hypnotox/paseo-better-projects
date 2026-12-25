import type { PluginHookContext, PluginServerContribution } from "@getpaseo/plugin/server";
import { openInstructions, resolveCreationConfig, workspaceDefaults } from "./server/hooks";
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

const contribute: PluginServerContribution = (server) => {
  const settings = server.registerSettings(organizationSettings);
  server.handle(watchTree, async (_input, { paseo, push }) => {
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
  server.handle(identityRpc, async (_input, { paseo }) => ({ serverId: (await paseo.hosts.list()).self.serverId }));
  server.handle(awfVersionsRpc, ({ serverId }, { paseo }) => awfVersions(paseo, serverId));
  server.handle(createProjectRpc, (input, { paseo }) => changeProject(paseo, input));
  server.handle(renameProjectRpc, (input, { paseo }) => changeProject(paseo, input));
  server.handle(deleteProjectRpc, (input, { paseo }) => changeProject(paseo, input));
  server.handle(gitStatusRpc, async (input, { paseo }) => gitStatus(await registeredProject(paseo, input)));

  async function defaultsFor(workspaceId: string | null, { paseo }: PluginHookContext): Promise<EffectiveDefaults | undefined> {
    if (!workspaceId) return;
    const state = await settings.read();
    if (state.status !== "ready") return;
    return workspaceDefaults(state.values, workspaceId, (options) => paseo.workspaces.list(options));
  }

  const stopCreate = server.addHook("agent.create.before", async ({ request }, context) => {
    if (request.config.internal) return;
    const defaults = await defaultsFor(request.workspaceId, context).catch(skipDefaults);
    if (!defaults?.provider && !defaults?.model && !defaults?.reasoning) return;
    const config = await resolveCreationConfig(request.config, defaults, context.paseo.providers).catch(skipDefaults);
    if (!config) return;
    return { ...request, config };
  });
  const stopOpen = server.addHook("agent.open.before", async ({ request }, context) => {
    return openInstructions(request, () => defaultsFor(request.workspaceId, context).catch(skipDefaults));
  });
  return () => {
    stopCreate();
    stopOpen();
  };
};

export default contribute;
