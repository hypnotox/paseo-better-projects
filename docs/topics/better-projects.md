---
type: Project Topic
title: Better Projects
description: Host ownership, tree ordering, settings revisions, agent hooks and verification of the Paseo surfaces.
paths:
  - 'index.client.tsx'
  - 'index.server.ts'
  - 'client/**'
  - 'shared/**'
  - 'server/**'
  - 'tests/**'
  - 'docs/topics/better-projects.md'
---

# Better Projects

Keep the Projects screen, New workspace picker and optional sidebar consistent while leaving Paseo's Default list independent. The [README](../../README.md) covers installation and user controls.

## Host ownership

The screen and header picker use Paseo's selected installation. The sidebar view asks its server for its identity. Group project, workspace and agent snapshots by host before joining local IDs. Collection hooks update membership, while member hooks track renames, activity and pending requests. A pending workspace indicator can arrive before its agent. Prefer direct agent links and count the workspace only when no waiting agent is available.

Each installation owns a versioned organization in host settings. Device settings hold display choices and separate disclosure states by surface and host. Check the revision when saving an edit or Undo. A native rename or deletion and a settings write are separate operations. Report partial success so the user can refresh before acting again.

Connected installations publish their presentation data through a shared, device-local directory. Strip instructions, defaults, templates and profiles at the server subscription boundary. A peer with invalid settings retains its last available tree with a warning. A host without the plugin supplies Paseo's native project data. No organization is written to another daemon.

The Projects screen subscribes to the AWF versions directory independently of the tree. Query each online host through its own AWF provider, even if it lacks Better Projects. Match results to the host, provider and project roots. Ignore late responses after replacement or removal. Keep AWF requests and controls out of the sidebar.

Only confirmed versions qualify for the filter. A missing provider contributes no badges or warnings. A failed request or a null marker version makes the filtered results incomplete. Clear and hide the filter when the last provider disappears.

## Tree and titles

Projects (`p:`) and folders (`f:`) can both be parents. An empty parent denotes the host root. Keep the tree acyclic and create a settings entry when a project first becomes a parent, even if it has no other options. The project and folder namespaces are distinct. A move carries the whole branch, including selected descendants. Remove only empty parents.

Order the complete sibling list before hiding rows. Explicit insertion captures the current display order, while a drop inside a row respects its sort. Keep prior manual positions when changing modes. Pinned-first treats favorites and pinned workspaces as pins. Both kinds of parent aggregate pins and recency from descendants. A project's own workspace list and title prefix stay local to it.

If a parent project is missing from the host snapshot or hidden in the sidebar, show its visible children in its place. Keep their saved ancestry for defaults and cycle checks. Avoid edge drops that would silently target an invisible parent. Search and AWF filters keep ancestors of matching projects without counting those ancestors as matches.

Better Projects owns the prefix planner. The coordinator passes only the workspace title, stored prefix and desired project key to its bundled `workspace.prefix.plan` operation through `invokeOperation`. Its `workspace.title.set` guard rejects topics that would be empty after stripping the active project prefix. Workspace Titles owns that operation.

Keep Paseo writes in the coordinator. Track active, foreground, non-internal workspaces with `WorkspaceFeed` and pause when host settings are invalid. Discard plans when the workspace or settings change while awaiting a response. Use `applyWorkspacePrefixPlan` to write the title before `WORKSPACE_PREFIX_KEY` metadata so retries can recover from partial failure.

Paseo 0.22.4 applies a generated title only if the workspace is still untitled or exactly matches its prompt excerpt. At creation, tag untitled workspaces and matching excerpts with metadata only. Prefix custom titles immediately. The feed cannot identify an excerpt, so defer reconciliation of a fresh, initially unprefixed title until it changes or the workspace is one minute old. Use `createdAt` for snapshots and live updates alike. Missing or invalid timestamps skip the wait. Recheck the excerpt rule against Paseo's `resolveFirstAgentPromptTitle` on upgrade.

Hidden projects stay in the management screen. The sidebar derives active sessions and pending requests from host-qualified snapshots independently of tree visibility. The sessions pane scrolls separately, so clip tree drops to the project pane's viewport.

Sidebar project clicks open the installation's Projects screen with the target server and project IDs in its params. Preserve the installation's edit scope when viewing a peer. Paseo's sidebar `openProject` opens the new workspace form. Keep it on the **+** button. Within the Projects page, keep detail selection local so going back preserves search and filters.

The **New workspace** header picker shows the sidebar tree fully expanded for online hosts, omitting empty folders. Open the native form with `paseo.projects.ref(project.ref).open()` so the target includes the host. Paseo owns header order on each device.

## Agent lifecycle

The project, folder and profile editors use the installation's provider snapshot. Scope discovery to the project root when available. Resolve selectable models, aliases and thinking options the same way as the creation hook. Preserve saved IDs across loading, failed discovery and unrelated edits.

Paseo 0.22.4's app can return an empty `entries` array alongside a populated `compactSnapshot`. Check both forms. Compact models refer to reasoning options by a zero-based `thinkingSet` index. The SDK's `waitForReady` checks only expanded entries, so the editor rechecks snapshots while providers load.

Resolve settings from the nearest inheritance boundary down to the project. Apply each level's profile, template and inline fields in that order. Compare resolved values when moving a subtree so changing only the source of a setting does not trigger a warning.

- `agent.create.before` looks up the exact workspace on the installation host and skips internal agents. Paseo 0.22.4 supplies a provider even for an automatic selection. Keep the current provider when mode, feature or provider options make a switch unsafe. A switch clears old model and reasoning IDs. Apply supported defaults only after discovery, with a bounded wait for a loading provider.
- `agent.open.before` appends to existing instructions on interactive, foreground sessions that advertise `appendSystemPrompt`. A project lookup failure leaves the launch unchanged. The preview shows resolved settings before provider checks.

Multi Account optionally publishes enabled account numbers and names per provider and host through the device-local `paseo.better-projects.accounts.v1` directory. Keep this separate from the public tree. Resolve the closest account for the effective provider. Paseo 0.22.4 runs creation hooks in plugin ID order, so Better Projects can pass a matching `{ provider, id }` in `paseo-better-projects.account` metadata. Multi Account consumes the hint and owns precedence and session metadata. Recheck hook ordering on SDK upgrades.

On New workspace, the setup item reads the selected project and publishes its resolved provider and account number in the same directory. Each mounted form owns its entry until cleanup. Multi Account previews a choice only for a single ready form on the host. The preview never writes draft metadata.

## Integration checks

Use a disposable home and projects. In 0.22.4 the public SDK lists projects. Native mutations run the CLI against the verified local worker endpoint. Recheck the worker metadata format and process ownership when upgrading. Validate rename and delete against the registered name and path. Deletion requires explicit confirmation and never requests force.

Check the actual Paseo UI at desktop and compact widths. Compact modals render in a separate portal, so provide the plugin theme inside the modal. Switching between dialog and sheet remounts the form. Keep unsaved values above that boundary and verify a resize while editing a template.

Test a real save with cleared optional fields because the SDK rejects non-JSON values before schema validation. With two connected test hosts, switch the selected installation, verify independent changes and confirm prefixed workspace titles match between Better Projects and the Default sidebar.

To check concurrent edits, open the same host in two browser sessions. Start editing a prompt in one and star a project in the other. The first editor should show a conflict warning, keep the draft available to copy and disable Save.
