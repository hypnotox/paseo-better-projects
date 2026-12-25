# Agent guide

`paseo-better-projects` is an early-stage TypeScript plugin for managing Paseo projects. See [README.md](README.md) for scope and status. Paseo loads the client from `index.client.tsx` at the repository root.

## Working with Paseo

- Use disposable projects, prompts and a throwaway Paseo home for probes. Get the user's approval before changing live projects, plugin installations or daemon settings.
- Tell the user before creating visible test agents and archive them when the probe ends.
- Keep credentials, private prompts, session data and machine-specific paths out of commits.

## Workflow

At the start of work, run `./awf resolve` for the paths you work on and read every returned topic; load applicable `awf-*` skills (or `./awf docs <page>` when unavailable), including `awf-completion` for every change to tracked files, even small fixes. When authoring under `docs/`, follow `./awf docs knowledge`.

- Run `npm ci` with Node.js 22.18 or newer. Commit the lockfile with dependency changes so Git installations can install the pinned core package. `npm run format` applies formatting and import order.
- Before committing, review the full diff, stage the intended files and run `npm run check` and `./awf check`. Both check the working tree. Use Conventional Commits, one concern per commit.
- Use `./awf render` to refresh generated files after an AWF upgrade. Edit `AGENTS.md`, `CLAUDE.md` and `docs/topics/` directly.
