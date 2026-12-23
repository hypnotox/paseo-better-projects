# Better Projects for Paseo

`paseo-better-projects` is a plugin in development for managing projects in Paseo. The repository has a plugin manifest and an inactive client entry point. Installing it adds no controls and leaves project data, sidebar order and prompts unchanged.

## Ideas to explore

- Open a Projects page from a sidebar button to create, view, edit and delete projects.
- Sort the project list and, if possible, drag projects into a custom order.
- Set a system prompt per project and apply it automatically to agents working there.

The separate [`sort-projects` plugin](docs/topics/sidebar-order.md) already sorts the sidebar on desktop. It undoes every manual move. One design question is what should happen when you drag a project while automatic sorting is on.

## Development

Use Node.js 22.18+ on a supported LTS line, npm and Bash. The manifest and development SDK target Paseo 0.22.4.

```sh
npm install
npm run check
./awf check
```

`npm run check` runs Biome, TypeScript, Knip and Vitest. `./awf check` validates the documentation and generated workflow files. The first AWF run downloads and verifies the pinned release if it isn't cached.

## License

[GNU Affero General Public License v3.0 only](LICENSE) © Josua Müller.
