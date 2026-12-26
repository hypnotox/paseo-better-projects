import type { DataState } from "./data";

export function disclosure(device: DataState["device"], sidebar: boolean, hostId: string, key: string, fallback: boolean) {
  const id = JSON.stringify([sidebar ? "tree" : "page", hostId, key]);
  const settings = device.status === "ready" ? device : null;
  const expanded = settings?.values.expanded[id] ?? fallback;
  return {
    expanded,
    toggle: () => {
      if (settings)
        void settings.save({ ...settings.values, expanded: { ...settings.values.expanded, [id]: !expanded } }, settings.revision);
    },
  };
}
