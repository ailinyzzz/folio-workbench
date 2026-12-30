# Folio Workbench

Folio Workbench brings folder navigation, document previews, and a customizable home to Obsidian. It supports research, education, writing, and general-purpose vaults while using Obsidian's native editor for Markdown.

## Features

- Browse real folders, switch between cards and lists, or expand the directory tree to resume reading, filter and sort entries, and pin frequently used folders.
- Preview Markdown, PDF, images, and supported document formats; open Markdown directly in the native editor using its pencil action or open files through Obsidian's native file menu.
- Customize the home, theme, navigation, and language independently for each vault.
- Edit overview properties with linked notes and actual document-update dates, manage writing collections and ideas, and use lightweight task and planning tools.
- Use explicit actions to create, rename, move, or trash files. Display aliases are stored separately from real file names.

## Getting started

Open the Folio Workbench command or ribbon icon after enabling the plugin. Choose the profile and navigation settings appropriate for your vault. On mobile, the title arrow opens search and quick creation. Release history is available in plugin settings. The workbench does not replace Obsidian's Markdown editor.

## Privacy and permissions

The plugin runs locally and does not transmit your notes or collect telemetry. It reads vault files and metadata to render navigation and previews, saves per-vault settings, and changes files only for explicit operations such as creation, editing, moving, renaming, or deletion. The main plugin uses Obsidian APIs and the browser clipboard. On desktop, the optional Folio Workbench Desktop extension provides direct OS file actions; without it, the main plugin uses the native file menu. The main plugin does not require the extension. It does not require an account or external API.

## Build from source

Install Node.js and run:

```sh
npm ci
npm run build
```

The build produces main.js, manifest.json, and styles.css in dist/.

## Optional desktop extension

[Folio Workbench Desktop](https://github.com/ailinyzzz/folio-workbench-desktop) is an independently installed companion for Obsidian on desktop. It adds direct reveal/open actions, including revealing your vault root. Use **Install desktop extension** in the desktop workbench settings to open Obsidian's own community-plugin page, then install and enable it there when available. This plugin never downloads, installs or enables the companion itself.

The main plugin works on desktop and mobile with no companion installed. The extension uses a versioned vault-local event interface, stores no separate personal settings and adds no commands or views. Its Electron and Node APIs are confined to its desktop-only build. During sync, use Obsidian's normal per-device community-plugin controls; simply storing the extension files on mobile does not load the desktop-only extension.

Supported host: Obsidian 1.16.2 or later. Existing private 1.9.0 users should retain their data.json and plugin ID when moving to this community edition, and update to the community release (1.9.1 or later). Back up the existing plugin folder before updating.
## License

MIT. See [LICENSE](LICENSE).
