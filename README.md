<p align="center">
  <img src="assets/icon.png" width="112" height="112" alt="Conversation Hub icon">
</p>

# Conversation Hub for Paseo

**English** · [Русский](README.ru.md)

Organize Paseo conversations with folders, independent tabs, pinned and recent chats, workspace directory rules, and a sidebar you can customize.

Conversation Hub is based on **[Conversation folders Plus by xiaobaifly7](https://paseo.sh/plugins/xiaobaifly7/conversation-folders-plus)** ([source](https://github.com/xiaobaifly7/paseo-conversation-folders)), which builds on [Conversation folders by Cocean001](https://github.com/Cocean001/paseo-conversation-folders). Original MIT copyright notices and human authorship are preserved.

![Conversation Hub: folders, activity, and projects](assets/screenshots/features-en.png)

## Features

| Area | What you can do |
| --- | --- |
| Folders | Create folders and subfolders; edit names, icons, emojis, colors, and pins; move chats with drag and drop. |
| Tabs | Create independent views of selected conversations with their own folder structures. Close and reopen tabs without losing their contents. |
| Shortcuts | Keep chats and folders pinned while retaining their original placement. Revisit recent chats with a configurable limit. |
| Activity | See running tasks, approval requests, errors, unread updates, and folded subtasks. Choose among five running indicators. |
| Search | Search titles and filter by status, host, project, and labels. Hand off full-history searches to Transcript Search when installed. |
| Grouping and order | Group by folders, projects, servers, or servers with projects. Sort folders independently of conversations. |
| Automation | Assign new conversations by workspace directory or `*` / `**` patterns; optionally include nested paths, Git worktrees, and subprocesses. |
| Appearance | Adjust font size, row height, group spacing, indentation, title lines, icons, counts, status marks, and timestamps. Test changes in an interactive preview. |
| Languages | Use Russian or English, or follow Paseo. The original Simplified Chinese translations remain available. |

The open chat can reveal itself in the sidebar without taking focus from the composer. Context menus provide available rename, pin, label, copy, archive, and delete actions. Archive and deletion require confirmation.

Read the [full English overview](OVERVIEW.md) or [Russian overview](OVERVIEW.ru.md) for detailed behavior and limitations.

## Screenshots

### Description and appearance settings

The installed settings screen includes the plugin icon, English/Russian descriptions, and the interactive sidebar preview. All images below use sample conversations.

![Conversation Hub settings in English](assets/screenshots/settings-en.png)

### Compact layout

<img src="assets/screenshots/settings-phone-en.png" width="390" alt="Conversation Hub settings on a phone-sized screen">

The [Russian README](README.ru.md) includes the same screens in Russian.

## Install from GitHub

Requires **Paseo `>=0.17.3 <0.20.0`** on the daemon and clients. The daemon host needs `npm` on its PATH and access to the npm registry to install the plugin’s locked server dependencies. Install the plugin on the daemon that owns your conversations:

```sh
paseo plugin add git:web-ant/Conversation-Hub-Paseo
```

Select **Conversation Hub** in **Settings → Sidebar → Sidebar view** on each device. Open **Settings → Plugins → Conversation Hub** for appearance, language, automatic assignment, and the full description.

For provider-based tabs, select **Chats / Work** as the sidebar view. Chats uses `pi-chat` and Work uses `pi`. Pins, projects, and recent conversations follow the selected provider; **In progress** is shared, and conversations listed there are not repeated in Recent. The **+** on a project creates a conversation for the selected provider in a separate workspace by default, without creating a Git worktree. Change **Project + action** in **Settings → Plugins → Conversation Hub · Chats / Work** to open a tab in the existing workspace instead. This setting applies to both tabs. On either tab, **New Chat** creates a separate workspace and conversation in the root directory of that tab’s default project. Set each project separately in **Settings → Plugins → Conversation Hub · Chats / Work**. On Chats, only conversations from the default project appear in Recent, and the project is omitted from Projects. On Work, the default project is listed like any other project.

On iOS and Android, **New Chat** above the message field always uses the Chats tab’s default project and `pi-chat`, even when the sidebar is on Work.

For a default project on the daemon that runs the plugin, Conversation Hub starts one Pi agent per tab in advance. The empty chat stays hidden in Conversation Hub until opened, but may appear in Paseo’s built-in lists. Clicking again before the first turn opens the same chat. After the first turn, the daemon warms the next slot. It keeps the slot warm even when all clients are closed. If no slot is available, the button creates a chat normally.

Use **Archive project** in a project’s menu to move it to the collapsible **Archived projects** section on both tabs. **Restore project** moves it back. Archiving affects only the project list, not conversations, files, running agents, pins, Recent, or In progress.

The runtime ID is **`conversation-hub`** and the display name is **Conversation Hub**. Version 0.3.1 uses the new ID for fresh installations.

## Registry listing and the list icon

The registry submission is open as [issue #3432](https://github.com/getpaseo/plugins/issues/3432), with [review PR #3433](https://github.com/getpaseo/plugins/pull/3433). Direct Git installation works before the listing is approved. The registry ID and install command will be added here after publication.

In current Paseo versions, the plugin-list icon and top-page icon come from the registry listing. Direct Git or local installation can show the default initial in those positions; the custom icon is already visible inside the plugin’s settings. After approval, install through the published registry entry for its listing icon and translated listing text. No changes to Paseo source code are needed.

## Existing local installations

If your existing installation uses `conversation-folders-plus`, keep it and its source folder unchanged until its settings have been migrated and verified. Paseo stores settings under the installation ID; installing `conversation-hub` does not automatically transfer folders, tabs, pins, or rules. Appearance, expansion state, and the selected sidebar view also belong to each device. Do not uninstall the old plugin or enable both copies as a migration shortcut.

This release changes the default ID for new installations. It does not rename existing installations or migrate their settings automatically. Back up host settings and each device’s preferences before switching an existing installation.

## Data and permissions

- Folder structure, memberships, pins, tabs, project appearance, and assignment rules are stored on the Paseo host. Appearance and expansion state are stored per device.
- Chats retain their original hosts, workspaces, histories, and files. Folder assignment does not move directories.
- The backend uses the local daemon’s `paseo.pid` and `local-credential` to connect to that same daemon for settings updates and conversation rename. It does not send this credential to an external service.
- Git worktree matching may run a local `git rev-parse`. Permanent deletion uses the local Paseo CLI and requires confirmation. The plugin does not download software while running or send organization data to an external service.

See the [overview](OVERVIEW.md#setup-and-saved-data) for the complete storage and access description.

## Development

Use Node.js 24 or newer for the checks below:

```sh
git clone https://github.com/web-ant/Conversation-Hub-Paseo.git
cd Conversation-Hub-Paseo
npm ci
npm run sync-info
npm run typecheck
npm test
npm pack --dry-run --ignore-scripts
```

`npm run sync-info` embeds the current PNG icon and English/Russian overviews in the settings UI. Run it after changing the icon, name, or either overview. The generated modules are committed, so users need no separate build step.

For local development, typecheck first, then reload the existing runtime ID:

```sh
paseo plugin reload conversation-hub
```

## Limitations

Touch dragging has been checked with browser touch emulation; physical-phone and simultaneous multi-host acceptance remain incomplete. Rename and permanent deletion are restricted to the plugin’s own host. Manual mark-as-unread and opening a file manager are unavailable through the supported API. See [all limitations](OVERVIEW.md#limitations).

## Credits and license

- Based on [Conversation folders Plus](https://paseo.sh/plugins/xiaobaifly7/conversation-folders-plus) by **xiaobaifly7**.
- Original [Conversation folders](https://github.com/Cocean001/paseo-conversation-folders) by **Cocean001**.
- Conversation Hub additions are maintained in [web-ant/Conversation-Hub-Paseo](https://github.com/web-ant/Conversation-Hub-Paseo).

[MIT license](LICENSE). Upstream attribution is retained.
