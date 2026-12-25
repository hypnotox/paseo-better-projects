---
type: Project Topic
title: Sidebar project order
description: How the separate sort-projects plugin orders the sidebar, why dragging fails to stick, and which Paseo internals it depends on.
paths:
  - 'index.client.tsx'
  - 'client/**'
  - 'shared/**'
  - 'docs/topics/sidebar-order.md'
---

# Sidebar project order

This reference summarizes the `paseo-sort-projects` README and `index.client.ts` for the separate **`hypnotox-sort-projects`** plugin. For the switchable tree and shared ordering, see [Better Projects](better-projects.md).

## What users see

On desktop, `hypnotox-sort-projects` puts `homelab` first and alphabetizes the remaining projects. It runs on activation and whenever the sidebar order changes. A new project moves into place immediately. **Dragging a project triggers the same sort**, so manual moves cannot stick while the plugin is active.

The sorter takes the final path segment of `remote:<host>/<owner>/<repo>` and `host:<server>:<path>` keys. Changing a display name has no effect. `PINNED` in `index.client.ts` lists exact names in priority order. Other names use English, case- and accent-insensitive comparison with numeric ordering (`app2` before `app10`). Ties and unrecognized keys retain their relative order, with unrecognized keys last.

The original README reports `homelab` first followed by 30 alphabetical projects after a desktop restart on Paseo 0.19.3. On 0.21.1, a web build connected to a disposable daemon sorted three projects registered out of order. Recheck the target Paseo version before relying on these observations.

## Where the order lives

In the tested builds each client persisted its own order. The daemon did not synchronize it. On the phone, the plugin could not inspect the native bundle, so users arranged projects manually and new projects appeared at the bottom.

The plugin had no public ordering API in those builds. On desktop it used the app's private Zustand store:

1. Find `name:"sidebar-project-workspace-order"` in the loaded `index-<hash>.js` bundle. Cache the Metro module ID and bundle URL in localStorage under `sort-projects-plugin:module`.
2. Load the module through `globalThis.__r` and check for `useSidebarOrderStore`, its `getState` and `subscribe` methods, and `setProjectOrder` on the state.
3. Subscribe and apply the sort to `projectOrder`. Write back only if the order differs to avoid a loop. The app persists the order under `sidebar-project-workspace-order`.

Paseo 0.22.4 exposes sidebar views to plugins. Better Projects sorts its own view and leaves the native order alone, so the two plugins can operate independently.

## Operating the original plugin

These are separate operations for the original sorter. Run the install command from its source directory. Removing the plugin leaves the last saved order in place.

```sh
paseo plugin install "$PWD"                 # First install
paseo plugin reload hypnotox-sort-projects  # After editing PINNED
paseo plugin remove hypnotox-sort-projects  # Stop sorting
```

`paseo plugin ls` reports daemon loading. The desktop client is silent on success and logs warnings with the prefix `[sort-projects]` in `~/.config/Paseo/logs/main.log`:

- **Cannot read bundle:** an update may have replaced the running app's bundle. Restart Paseo.
- **Sidebar order store not found:** check the new web bundle for `sidebar-project-workspace-order` and verify the store export and methods.

If the plugin cannot load the store, Paseo's manual order remains in effect.
