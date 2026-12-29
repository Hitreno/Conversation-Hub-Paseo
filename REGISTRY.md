# Paseo registry submission

- Display name: **Conversation Hub**.
- Published listing: [web-ant/conversation-hub](https://paseo.sh/plugins/web-ant/conversation-hub).
- Source: https://github.com/web-ant/Conversation-Hub-Paseo
- Release reference: `v0.3.2`.
- Main category: **Sidebar**.
- Runtime manifest ID: `conversation-hub`. Version 0.3.1 changes the default ID for new installations; existing installation settings are not migrated automatically.
- License: **MIT**, with original copyright notices preserved.

## Listing material

- English overview: [OVERVIEW.md](OVERVIEW.md).
- Russian overview: [OVERVIEW.ru.md](OVERVIEW.ru.md).
- English README: [README.md](README.md).
- Russian README: [README.ru.md](README.ru.md).
- Icon: [assets/icon.png](assets/icon.png).
- English feature screenshot: [assets/screenshots/features-en.png](assets/screenshots/features-en.png).
- Russian feature screenshot: [assets/screenshots/features-ru.png](assets/screenshots/features-ru.png).
- Current desktop and compact settings screenshots are declared in `paseo-plugin.json`.

The manifest supplies an English default description and a Russian translation. The overview and icon are embedded in the plugin settings as well as included as listing assets. For Git installations, Paseo installs the server dependencies from `package-lock.json` without running dependency lifecycle scripts, then compiles the committed runtime sources. The daemon host needs npm and access to its registry.

## Attribution

Based on [Conversation folders Plus by xiaobaifly7](https://paseo.sh/plugins/xiaobaifly7/conversation-folders-plus), which builds on [Conversation folders by Cocean001](https://github.com/Cocean001/paseo-conversation-folders). Original human commit authors and copyright notices are preserved.

## Submission and installation state

The registry approved `v0.3.1` in [review PR #3433](https://github.com/getpaseo/plugins/pull/3433) following [issue #3432](https://github.com/getpaseo/plugins/issues/3432). Updating the GitHub repository does not change the registry pin. Submit `v0.3.2` and its commit for review to make the Paseo 0.21 update available from the published listing.

Use the [official submission form](https://github.com/getpaseo/plugins/issues/new?template=submit-plugin.yml), set the title to `Conversation Hub`, provide the source above with the release reference, and select **Sidebar**.

Submitting creates a review request; it does not publish the listing immediately. The registry maintainers review and pin an exact commit. After approval, install through the published registry ID to use the registry icon in Paseo’s installed-plugin list. Direct Git installation alone does not link that list item to the registry.

When switching an existing installation to the registry, back up its host settings before removal and restore them under the same runtime ID. Use `paseo plugin add web-ant/conversation-hub --id <existing-id>` after the compatible release is approved. Keeping the same ID also retains device-local appearance and expansion settings.
