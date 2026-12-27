import type { PluginClientContribution, PluginSidebarItemProps, PluginSidebarViewController } from "@getpaseo/plugin/client";
import { useAgents, useNewWorkspace, useSettings, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, SidebarRow, useToast } from "@getpaseo/plugin/client/ui";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { headerCount, needsInput } from "./client/attention";
import { publishPreview } from "./client/editor/accounts";
import { publishTree } from "./client/hosts";
import { Projects, Sidebar, viewId, WorkspacePicker } from "./client/Projects";
import { Tool, UIContext } from "./client/ui";
import { organizationSettings } from "./shared/model";

function AccountPreview() {
  const { host, project } = useNewWorkspace();
  const settings = useSettings(organizationSettings);
  const org = settings.status === "ready" ? settings.values : undefined;
  useLayoutEffect(() => publishPreview(host.id, org, project?.id), [host.id, org, project?.id]);
  return null;
}

function Header({
  controller,
  theme,
  layout,
  currentScreen,
  openScreen,
}: PluginSidebarItemProps & { controller: PluginSidebarViewController }) {
  const active = useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.isActive(viewId),
  );
  const requests = useAgents({ where: needsInput, groupBy: (a) => a.workspace.key });
  const waiting = useWorkspaces({ where: (ws) => !ws.background && ws.indicator === "needs_input" });
  const background = useWorkspaces({ where: (ws) => ws.background });
  const count = headerCount(requests, waiting, background);
  const toast = useToast();
  return (
    <SidebarRow
      icon="PanelsTopLeft"
      label="Projects"
      active={currentScreen?.screenId === viewId}
      onPress={() => openScreen({ screenId: viewId })}
      trailing={
        <UIContext.Provider value={{ colors: theme.colors, compact: layout.compact, dense: false, showKeys: true }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {count > 0 && (
              <Text
                accessibilityLabel={`${count} need input`}
                style={{ color: theme.colors.statusWarning, fontSize: 13, fontWeight: "600" }}
              >
                {count}
              </Text>
            )}
            <Tool
              icon={active ? "List" : "FolderTree"}
              active={active}
              label={active ? "Use Default sidebar" : "Use Better Projects sidebar"}
              onPress={() => void controller.toggle(viewId).catch((error) => toast.error(String(error)))}
            />
          </View>
        </UIContext.Provider>
      }
    />
  );
}

function NewWorkspace({ openPopover, theme }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="SquarePlus"
      onPress={() => openPopover(WorkspacePicker)}
      trailing={<Icon name="ChevronDown" size={15} color={theme.colors.foregroundMuted} />}
    />
  );
}

const contribute: PluginClientContribution = (client) => {
  const screen = client.addScreen({ id: viewId, title: "Better Projects", Component: Projects });
  const sidebar = client.addSidebarView({
    id: viewId,
    title: "Better Projects",
    // biome-ignore lint/correctness/noComponentHookFactories: navigation is scoped to the installation.
    Component: (props) => <Sidebar {...props} openScreen={(input) => client.openScreen(input)} />,
  });
  const button = client.addSidebarHeaderItem({
    id: viewId,
    title: "Projects",
    // biome-ignore lint/correctness/noComponentHookFactories: created once at installation, scoped to this host’s controller.
    Component: (props) => <Header {...props} controller={client.sidebarView} />,
  });
  const workspace = client.addSidebarHeaderItem({ id: "new-workspace", title: "New workspace", Component: NewWorkspace });
  const unpublish = publishTree(client);
  const preview = client.addNewWorkspaceItem({ id: "account-preview", Component: AccountPreview });
  return async () => {
    unpublish();
    await preview();
    await workspace();
    await button();
    await sidebar();
    await screen();
  };
};

export default contribute;
