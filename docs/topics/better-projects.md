---
type: Project Topic
title: Better Projects
description: Host ownership, tree ordering, settings revisions, agent hooks and verification of the two Paseo surfaces.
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

Keep the Projects screen and the optional sidebar consistent while leaving Paseo's Default list independent. The [README](../../README.md) covers installation and user controls. The [original sorter](sidebar-order.md) describes a separate plugin.

## Host ownership

The screen uses Paseo's selected installation. The sidebar asks its server for its identity. Group project, workspace and agent snapshots by host before joining local IDs. Collection hooks update membership, while member hooks track renames, activity and pending requests. A pending workspace indicator can arrive before its agent. Prefer direct agent links and count the workspace only when no waiting agent is available.

Each installation owns a versioned organization in host settings. Device settings hold display choices and separate disclosure states by surface and host. Check the revision when saving an edit or Undo. A native rename or deletion and a settings write are separate operations. Report partial success so the user can refresh before acting again.

Connected installations publish their presentation data through a shared, device-local directory. Strip instructions, defaults, templates and profiles at the server subscription boundary. A peer with invalid settings retains its last available tree with a warning. A host without the plugin supplies Paseo's native project data. No organization is written to another daemon.

The Projects screen requests AWF versions separately from the tree when it opens or a host's project roots change. Use that installation's RPC and join by host and project ID. The server resolves roots from its own project list and reads only the version marker through `paseo-plugin-core/awf`. Omit absent markers and return a null version for unreadable ones. Only confirmed versions qualify for the filter, even when a host or folder matches the search. Keep badges, requests and filter state out of the sidebar and settings.

## Tree and titles

Use `p:` and `f:` prefixes to distinguish project and folder references. The empty parent denotes the host root. Order the complete sibling list before hiding rows. Explicit insertion captures the current display order, while a drop into a folder respects its sort. Keep prior manual positions when changing modes. Pinned-first treats favorites and pinned workspaces as pins. Folders aggregate pins and recency from descendants.

Reconcile workspace titles on the server through `paseo-plugin-core` (`WORKSPACE_PREFIX_KEY`) and `paseo-plugin-core/workspaces` (`WorkspaceFeed`, `syncWorkspacePrefix`) instead of rewriting names at client render time. Any project with a non-empty normalized `key` prefixes active, non-background, non-internal titled workspaces in Paseo (`<KEY> - <topic>`) and records the key in workspace metadata so key changes, removals and archive restores survive restarts and other plugins (such as `workspace-titles`) can read and write clean topics. Leave untitled workspaces (`title: null`) untitled so Paseo's first-prompt auto-titling still runs, syncing only their prefix metadata; pause reconciliation whenever host settings are invalid. Write `setTitle` before `setMetadata` so partial failures self-heal on retry. Hidden projects stay in the management screen. The sidebar's attention list runs independently of tree visibility.

## Agent lifecycle

Resolve settings from the nearest inheritance boundary down to the project. Apply each level's profile, template and inline fields in that order. Compare resolved values when moving a subtree so changing only the source of a setting does not trigger a warning.

- `agent.create.before` looks up the exact workspace on the installation host and skips internal agents. Paseo 0.22.4 supplies a provider even for an automatic selection. Keep the current provider when mode, feature or provider options make a switch unsafe. A switch clears old model and reasoning IDs. Apply supported defaults only after discovery, with a bounded wait for a loading provider.
- `agent.open.before` appends to existing instructions on interactive, foreground sessions that advertise `appendSystemPrompt`. A project lookup failure leaves the launch unchanged. The preview shows resolved settings before provider checks.

## Integration checks

Use a disposable home and projects. In 0.22.4 the public SDK lists projects. Native mutations run the CLI against the verified local worker endpoint. Recheck the worker metadata format and process ownership when upgrading. Validate rename and delete against the registered name and path. Deletion requires explicit confirmation and never requests force.

Check the actual Paseo UI at desktop and compact widths. Compact modals render in a separate portal, so provide the plugin theme inside the modal. Switching between dialog and sheet remounts the form. Keep unsaved values above that boundary and verify a resize while editing a template.

Test a real save with cleared optional fields because the SDK rejects non-JSON values before schema validation. With two connected test hosts, switch the selected installation, verify independent changes and confirm prefixed workspace titles match between Better Projects and the Default sidebar.

To check concurrent edits, open the same host in two browser sessions. Start editing a prompt in one and star a project in the other. The first editor should show a conflict warning, keep the draft available to copy and disable Save.
