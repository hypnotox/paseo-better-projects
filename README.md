# Better Projects for Paseo

Better Projects adds a searchable **Projects** page and an optional folder tree to Paseo. Use the tree button beside **Projects** to switch between Better Projects and the Default sidebar on this device. Both views keep your connected hosts accessible.

Part of [paseo-plugins](https://github.com/hypnotox/paseo-plugins), a catalog of published Paseo plugins.

## Install from source

**Switching from `better-projects`?** Disable the old installation first. Back up `~/.paseo/plugin-settings/better-projects/` if present and copy its contents to `~/.paseo/plugin-settings/hypnotox-better-projects/` before installing. Check your device preferences after the switch.

Use Paseo 0.22.4 or later. Both Git and local installs need npm and access to GitHub for the pinned `paseo-plugin-core` package. For Git installs, Paseo runs `npm ci --omit=dev --ignore-scripts`. For a local checkout, run these commands from the repository directory on the host you want to manage.

```sh
npm ci
paseo plugin install "$PWD"
```

Allow the plugin in Paseo. Open **Projects** at the top of the sidebar and search by name, key, path or host. After editing the source, run `paseo plugin reload hypnotox-better-projects`.

For project creation, renaming and deletion, the daemon needs the matching `paseo` CLI on its path or in `PASEO_CLI`. These actions require a verifiable local worker and were tested with 0.22.4. Git status and local branches require Git on the host. The status panel reads the project root and excludes submodule changes.

## Organize projects

- Choose **New workspace** at the top of either sidebar. Search or browse visible projects in their saved folder and sort order, then choose a project to open Paseo’s workspace form. To put the button below **Tasks**, open **Settings → Sidebar → Header** and use the down arrow beside **New workspace**.
- Install [AWF](https://github.com/hypnotox/paseo-awf) 0.3.0 or later on each host you want to check and allow it in the app. **Projects** shows version badges and an **AWF adopters** filter. Only projects with a confirmed version match. **AWF ?** marks an invalid or unreadable version. Hosts without AWF supply no badges and are skipped by the filter. Reopen the page to refresh versions after an upgrade.
- Choose **Add project** to register an existing directory by absolute path. Open a project to see recent activity, workspaces, worktrees, agents and requests. Start an agent or worktree from there, or open a terminal in a workspace.
- Under **Edit → General**, set an icon, color and project key. With key `PBP`, active titled workspaces are prefixed in Paseo as `PBP - Design sidebar`, so both Better Projects and the Default sidebar show the same name. Changing or clearing the key updates existing active titles automatically.
  - Untitled workspaces stay untitled. Better Projects leaves a new workspace’s initial prompt excerpt alone so Paseo can replace it. It adds the prefix when it sees the title change or, if it sees no change, one minute after creation.
- In the sidebar, **Active sessions** lists unarchived foreground workspaces across hosts, including idle workspaces and those without a project. Pins come first, then recent activity. Open a workspace or use its chevron to choose an agent. Collapse the section for more room in the project list.
- Press a project’s name to open its details or its chevron to show child projects and folders. In the sidebar, **+** on the project opens **New workspace**.
- To nest a project or folder, drag its row onto the middle of another row. On touchscreens, hold the row before dragging. The Projects page has drag handles. You can also choose **Move to…** and select **All projects** to return to the top level. Moving a parent takes its whole branch with it. **Undo** restores the previous organization.
- Use **Sort children** on a project or **Sort folder** on a folder to order its contents by name, recent activity, pins or manual position. Dropping onto a row keeps its sort. Dropping at the top or bottom edge inserts a sibling and switches just that destination to manual order.
- Star favorites for access inside collapsed branches. **Select projects** lets you move, hide, show or favorite several at once. Hiding a project removes its row from the sidebar tree. Its visible children, active sessions and **Needs input** shortcuts remain available. The Default sidebar keeps its own list.

The tree is virtual. Rearranging it never moves files or changes which project owns a workspace. Move children elsewhere before deleting a parent. **Deleting a project also deletes its Paseo workspaces and can discard work.** Use **Hide from sidebar** if you only want to reduce clutter.

## Hosts and devices

Use the host picker at the top of the page to manage a different installation. The selected host comes first. You can browse and open workspaces and agents on other connected hosts even if they lack the plugin. Install Better Projects on each host that needs its own organization, project management and automatic agent settings.

Devices on a host share its organization, favorites, visibility, metadata and agent configuration. Each host keeps its own tree. Sidebar choice, expansion, compact rows and key visibility stay local to the device.

## Agent defaults

Open **Edit → Agent defaults** on a project or folder. Choose a provider from the host, then pick a model and a reasoning level when supported. The lists follow inherited settings too. Choose **Inherit / default** to clear a local choice. A saved ID stays visible if the host no longer offers it.

Profiles can supply defaults and instructions. Templates supply reusable prompts. Check **Effective defaults** to see where each value comes from. Editing a shared profile or template affects every item using it on that host.

Instructions combine from the outermost parent down through projects and folders. The closest explicit setting wins for each other field. Turn off **Inherit from parent projects and folders** to start a new chain. A move that changes effective settings asks for confirmation. Each project keeps its own key, icon and color.

Automatic settings depend on [Paseo's hook and provider capabilities](docs/topics/better-projects.md#agent-lifecycle). A configured provider can replace the launch selection. With the same provider, explicit model and reasoning choices take priority. Prompts apply on supported interactive opens and resumes.

With [Multi Account](https://github.com/hypnotox/paseo-multi-account#project-defaults-and-handoffs) on the same host, choose **Account** for Claude, Codex or Antigravity. A project, folder or profile stores the provider and account number. Reusing that number for a different login changes future launches. **Automatic** in the composer uses a handoff's account first, then the project choice, then the provider default. An explicit pick for the final provider takes priority. Only enabled accounts qualify.

On **New workspace**, the account chip previews the automatic choice as you switch projects, including inherited defaults. It stays **Automatic** when the provider may change at launch.

## Development

Use Node.js 22.18+ on a supported LTS line, npm and Bash. The manifest and development SDK target Paseo 0.22.4.

The shared server runtime loads the committed `server/core.mjs` for prefix planning and the Workspace Titles guard. After editing `server/feature.ts`, changing `shared/prefix.ts` or updating core, run `npm run bundle` and commit the regenerated file.

```sh
npm ci
npm run check
./awf check
```

`npm run check` verifies the bundle and runs Biome, TypeScript, Knip and Vitest. `./awf check` validates the documentation and generated workflow files. The first AWF run downloads and verifies the pinned release if it isn't cached.

## Releases

Better Projects has its own version. Before 1.0, bump the minor version for features and the patch version for fixes. Use `npm version minor --no-git-tag-version --ignore-scripts` or the corresponding `patch` command, run both checks above, and commit just the version changes.

Push an annotated `vX.Y.Z` tag on that commit with the release notes in its message. After CI passes, the [shared release workflow](https://github.com/hypnotox/paseo-plugin-core#publishing-a-plugin) checks the tag against the package and lockfile versions and publishes the notes on GitHub.

## License

[GNU Affero General Public License v3.0 only](LICENSE) © Josua Müller.
