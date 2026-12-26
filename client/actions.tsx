import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { View } from "react-native";
import { changedDefaults } from "../shared/defaults";
import type { Organization, ProjectOptions, SortMode } from "../shared/model";
import { createProjectRpc, deleteProjectRpc, renameProjectRpc } from "../shared/rpc";
import { addFolder, move, ordering, parentOf, removeFolder, removeProject, setSort } from "../shared/tree";
import { commitChange, PartialChange } from "./changes";
import type { DataState } from "./data";
import { Editor, type EditorState } from "./Editor";
import type { Library } from "./library";
import { Button, Field, Hit, Label, Notice, row, Tool, UIContext, useUI, wrap } from "./ui";

const sorts: Record<SortMode, string> = { name: "Alphabetical", recent: "Recent activity", manual: "Manual order", pinned: "Pinned first" };
type Dialog =
  | { kind: "add" | "folder" | "edit" | "delete" | "menu" | "sort"; item: string }
  | { kind: "move"; items: string[] }
  | { kind: "warning"; updated: Organization; changed: string[]; parent: string };
// Paseo replaces the modal subtree on a transition between a sheet and a dialog.
// Own unsaved values above that boundary for the lifetime of the action.
type CreateInput = { name: string; path: string };
type Draft = { lib: Library; revision: string; dialog: Dialog; renamed?: boolean; editor?: EditorState; input?: CreateInput };
type Undo = { before: Organization; after: Organization; message: string };

function patchProjects(org: Organization, items: string[], patch: ProjectOptions) {
  const projects = { ...org.projects };
  for (const id of items) projects[id.slice(2)] = { ...projects[id.slice(2)], ...patch };
  return { ...org, projects };
}
export function useActions(data: DataState, afterChange: () => void) {
  const theme = useUI();
  const paseo = usePaseo();
  const { settings, local } = data;
  const identity = data.identity === local ? local : "";
  const owner = data.libraries.find((x) => x.host.serverId === local);
  const lib = owner?.lib;
  const revision = settings.status === "ready" ? settings.revision : null;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const create = useRpc(createProjectRpc);
  const rename = useRpc(renameProjectRpc);
  const destroy = useRpc(deleteProjectRpc);
  const enabled = !!lib && revision !== null && owner?.host.status === "online";
  function close() {
    setDraft(null);
    setIssue(null);
  }
  function open(dialog: Dialog) {
    if (!lib || revision === null || busy) return;
    setIssue(null);
    setDraft({ lib, revision, dialog });
  }
  function run(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setIssue(null);
    void task()
      .then(
        () => {
          close();
          afterChange();
        },
        (error) => {
          if (error instanceof PartialChange) {
            setDraft((current) => (current?.dialog.kind === "edit" ? { ...current, renamed: true } : null));
            setUndo(null);
          }
          setIssue(error instanceof Error ? error.message : String(error));
        },
      )
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  }
  async function save(next: Organization, source: Pick<Draft, "lib" | "revision">, message?: string, native?: "deleted" | "renamed") {
    if (source.revision !== revision || source.lib.hostId !== local)
      throw new Error("Projects changed. Reopen this action to use the latest settings.");
    const after = await commitChange(next, (value) => settings.save(value, source.revision), native);
    setUndo(message ? { before: source.lib.org, after, message } : null);
  }
  function change(next: Organization, message: string) {
    if (!lib || revision === null) return;
    const source = { lib, revision };
    run(() => save(next, source, message));
  }
  function relocate(items: string[], parent: string, before?: string) {
    if (!lib || revision === null) return;
    const updated = move(lib.org, lib.projects, items, parent, before);
    if (updated === lib.org) {
      close();
      return;
    }
    const changed = changedDefaults(lib.org, updated);
    if (changed.length) {
      open({ kind: "warning", updated, changed, parent });
      return;
    }
    change(updated, before === undefined ? "Moved" : "Manual order saved");
  }
  function drop(item: string, target: string, placement: "before" | "after" | "inside") {
    if (!lib || item === target) return;
    if (placement === "inside") {
      relocate([item], target);
      return;
    }
    const parent = parentOf(lib.org, target);
    const before = placement === "before" ? target : lib.nextSibling(target);
    if (item !== before) relocate([item], parent, before);
  }
  function patch(items: string[], values: ProjectOptions) {
    if (lib) change(patchProjects(lib.org, items, values), "Projects updated");
  }
  const error = !draft && issue ? issue : (settings.saveError ?? issue);
  function renderDialog(source: Draft) {
    const { lib: base, dialog: d } = source;
    const { org } = base;
    const item = "item" in d ? d.item : "";
    const id = item.slice(2);
    const project = item.startsWith("p:");
    const host = owner?.host.label ?? "";
    const name = base.name(item);
    const input = source.input ?? { name: "", path: "" };
    const updateInput = (input: CreateInput) => setDraft({ ...source, input });
    const submit = (next: Organization, message?: string) => run(() => save(next, source, message));
    const snapshot = base.lookup.get(item);
    const currentProject = lib?.lookup.get(item);
    const changedProject =
      project && (!snapshot || snapshot.displayName !== currentProject?.displayName || snapshot.rootPath !== currentProject.rootPath);
    const stale = !!source.renamed || (d.kind !== "add" && source.revision !== revision) || source.lib.hostId !== local || changedProject;
    if (stale && d.kind !== "edit" && d.kind !== "folder" && d.kind !== "add")
      return {
        title: "Projects changed",
        body: <Notice text="Another update was saved. Close this action and reopen it to use the latest version." />,
      };
    switch (d.kind) {
      case "add":
        return {
          title: "Add project",
          stale,
          body: (
            <CreateForm
              host={host}
              input={input}
              onChange={updateInput}
              busy={busy || stale || !identity}
              onSubmit={(path, name) =>
                run(async () => {
                  await create({ serverId: base.hostId, path, ...(name ? { name } : {}) });
                })
              }
            />
          ),
        };
      case "folder":
        return {
          title: "New folder",
          stale,
          body: (
            <CreateForm
              host={host}
              input={input}
              onChange={updateInput}
              parent={name}
              busy={busy || stale}
              onSubmit={(_, name) => {
                const key = Date.now().toString(36);
                submit(addFolder(org, item, key, name), "Folder created");
              }}
            />
          ),
        };
      case "edit":
        return {
          title: project ? "Edit project" : "Edit folder",
          stale,
          body: (
            <Editor
              key={item}
              host={base.hostId}
              cwd={snapshot?.rootPath}
              state={source.editor}
              onChange={(editor) => setDraft({ ...source, editor })}
              name={name}
              nameOf={base.name}
              org={org}
              item={item}
              canRename={!!identity}
              onCancel={close}
              busy={busy}
              stale={stale}
              onSave={(next, newName) =>
                run(async () => {
                  const renaming = project && newName !== name;
                  if (renaming && snapshot)
                    await rename({
                      serverId: base.hostId,
                      projectId: id,
                      expectedName: name,
                      expectedPath: snapshot.rootPath,
                      name: newName,
                    });
                  await save(next, source, undefined, renaming ? "renamed" : undefined);
                })
              }
            />
          ),
        };
      case "delete":
        if (base.members(item).length)
          return {
            title: "Move children first",
            body: <Label>Move the projects and folders inside {name} elsewhere before deleting it.</Label>,
          };
        return {
          title: "Delete project?",
          body: (
            <>
              <Label>
                Delete {name} and its workspaces on {host}? This can discard work. This action cannot be undone.
              </Label>
              <Label muted>{base.lookup.get(item)?.rootPath}</Label>
              <View style={wrap}>
                <Button label="Cancel" onPress={close} />
                <Button
                  label="Delete project and workspaces"
                  variant="danger"
                  disabled={busy || !identity}
                  onPress={() =>
                    run(async () => {
                      if (!snapshot) throw new Error("Project not found. Refresh the list.");
                      let next = removeProject(org, item);
                      if (next === org) {
                        const { projects } = await paseo.projects.list();
                        next = removeProject(org, item, new Set(projects.map((p) => p.projectId)));
                      }
                      if (next === org) throw new Error("This project still has children. Reload the list and move them first.");
                      await destroy({
                        serverId: base.hostId,
                        projectId: id,
                        expectedName: name,
                        expectedPath: snapshot.rootPath,
                        confirm: true,
                      });
                      await save(next, source, undefined, "deleted");
                    })
                  }
                />
              </View>
            </>
          ),
        };
      case "sort": {
        const current = ordering(org, item)?.sort ?? "name";
        return {
          title: `Sort · ${name}`,
          body: (
            <View>
              {(Object.keys(sorts) as SortMode[]).map((mode) => (
                <Action
                  key={mode}
                  icon={current === mode ? "Check" : "ArrowDownUp"}
                  label={sorts[mode]}
                  onPress={() => submit(setSort(org, base.projects, item, mode), "Sort updated")}
                />
              ))}
            </View>
          ),
        };
      }
      case "menu": {
        const opt = org.projects[id];
        return {
          title: name,
          body: (
            <View>
              <Action icon="Pencil" label={project ? "Edit project" : "Edit folder"} onPress={() => open({ kind: "edit", item })} />
              {project ? (
                <>
                  <Action
                    icon="Star"
                    label={opt?.favorite ? "Remove from favorites" : "Add to favorites"}
                    onPress={() => patch([item], { favorite: !opt?.favorite })}
                  />
                  <Action
                    icon={opt?.hidden ? "Eye" : "EyeOff"}
                    label={opt?.hidden ? "Show in sidebar" : "Hide from sidebar"}
                    onPress={() => patch([item], { hidden: !opt?.hidden })}
                  />
                </>
              ) : null}
              <Action icon="ArrowDownUp" label={project ? "Sort children" : "Sort folder"} onPress={() => open({ kind: "sort", item })} />
              <Action icon="FolderPlus" label="New subfolder" onPress={() => open({ kind: "folder", item })} />
              <Action icon="FolderInput" label="Move to…" onPress={() => open({ kind: "move", items: [item] })} />
              {project ? (
                <Action danger icon="Trash2" label="Delete project…" onPress={() => open({ kind: "delete", item })} />
              ) : (
                !base.members(item).length && (
                  <Action
                    danger
                    icon="Trash2"
                    label="Remove empty folder"
                    onPress={() =>
                      run(async () => {
                        let next = removeFolder(org, item);
                        if (next === org && identity) {
                          const { projects } = await paseo.projects.list();
                          next = removeFolder(org, item, new Set(projects.map((p) => p.projectId)));
                        }
                        if (next === org) throw new Error("This folder still has projects. Reload the list and move them first.");
                        await save(next, source, "Folder removed");
                      })
                    }
                  />
                )
              )}
            </View>
          ),
        };
      }
      case "move": {
        const destinations = base.destinations(d.items);
        return {
          title: "Move to",
          body: (
            <View>
              {destinations.map((parent) => (
                <Action
                  key={parent}
                  label={base.path(parent)}
                  icon={parent.startsWith("f:") ? "Folder" : "Layers"}
                  onPress={() => relocate(d.items, parent)}
                />
              ))}
            </View>
          ),
        };
      }
      case "warning":
        return {
          title: "Inherited settings will change",
          body: (
            <>
              <Label>
                Moving to {base.path(d.parent)} changes the effective prompt or agent defaults for {d.changed.map(base.name).join(", ")}.
              </Label>
              <View style={wrap}>
                <Button label="Cancel" onPress={close} />
                <Button label="Move anyway" variant="primary" onPress={() => submit(d.updated, "Moved")} />
              </View>
            </>
          ),
        };
    }
  }
  const modal = draft && renderDialog(draft);
  const editing = draft?.dialog.kind === "edit";
  const canUndo = undo && lib && revision !== null && JSON.stringify(lib.org) === JSON.stringify(undo.after);
  return {
    enabled: enabled && !busy,
    open,
    patch,
    drop,
    busy,
    message:
      !modal &&
      (error ? (
        <View style={wrap}>
          <Notice danger text={error} />
          <Button
            label="Reload"
            onPress={() => {
              close();
              void settings.reload();
            }}
          />
        </View>
      ) : canUndo ? (
        <View style={{ ...row, justifyContent: "center" }}>
          <Label size={13}>{undo.message}</Label>
          <Button label="Undo" variant="quiet" icon="Undo2" onPress={() => run(() => save(undo.before, { lib, revision }))} />
          <Tool icon="X" label="Dismiss" onPress={() => setUndo(null)} />
        </View>
      ) : null),
    modal: modal && (
      <Modal
        title={modal.title}
        open
        onOpenChange={(value) => {
          if (!value && !busy) close();
        }}
      >
        <Modal.Content
          scrollable={!editing || !theme.compact}
          contentContainerStyle={editing && theme.compact ? { paddingVertical: 16 } : {}}
        >
          <UIContext.Provider value={theme}>
            {"stale" in modal && modal.stale && !busy ? (
              <Notice
                danger
                text={
                  draft?.renamed
                    ? "Project renamed. Other edits were not saved. Copy any unsaved text before reopening the editor."
                    : "Projects changed elsewhere. Copy any unsaved text, then reopen this editor to use the latest settings."
                }
              />
            ) : (
              error && <Notice danger text={error} />
            )}
            <View style={{ gap: 14, flexShrink: 1 }} pointerEvents={busy ? "none" : "auto"}>
              {modal.body}
            </View>
          </UIContext.Provider>
        </Modal.Content>
      </Modal>
    ),
  };
}
export type Actions = ReturnType<typeof useActions>;

function Action({ label, icon, onPress, danger = false }: { label: string; icon: string; onPress: () => void; danger?: boolean }) {
  const { colors: c } = useUI();
  const tone = danger ? c.statusDanger : c.foreground;
  return (
    <Hit label={label} onPress={onPress} style={{ paddingHorizontal: 10, minHeight: 44, gap: 12 }}>
      <Icon name={icon} size={17} color={tone} />
      <Label color={tone}>{label}</Label>
    </Hit>
  );
}
function CreateForm({
  input,
  onChange,
  host,
  parent,
  busy,
  onSubmit,
}: {
  input: CreateInput;
  onChange: (input: CreateInput) => void;
  host: string;
  parent?: string;
  busy: boolean;
  onSubmit: (path: string, name: string) => void;
}) {
  const { path, name } = input;
  const setPath = (path: string) => onChange({ ...input, path });
  const setName = (name: string) => onChange({ ...input, name });
  return (
    <>
      <Label muted>{parent ? `Inside ${parent}` : `Register an existing directory on ${host}.`}</Label>
      {!parent && <Field label="Directory path" placeholder="/path/to/project" value={path} onChangeText={setPath} />}
      <Field label={parent ? "Folder name" : "Project name (optional)"} value={name} onChangeText={setName} />
      <Button
        variant="primary"
        disabled={busy || !(parent ? name : path).trim()}
        label={parent ? "Create folder" : "Add project"}
        onPress={() => onSubmit(path.trim(), name.trim())}
      />
    </>
  );
}
