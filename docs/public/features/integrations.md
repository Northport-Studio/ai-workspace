---
title: Integrations
slug: features/integrations
description: Connect outside services such as Mistral with your own key or your organization's, and what Yard uses them for.
section: How-to
group: Connect and configure
order: 18
updated: 2026-12-30
covers:
  - apps/web/src/lib/settings/registry.ts
  - apps/web/src/lib/account/IntegrationsTab.svelte
  - apps/web/src/lib/org-settings/IntegrationsSection.svelte
  - apps/web/src/lib/integrations/**
  - apps/web/src/lib/settings/IntegrationsPanel.svelte
  - apps/web/src/lib/chat/dictation.svelte.ts
  - apps/web/src/lib/settings/IntegrationRow.svelte
  - packages/shared/src/contract/integrations.ts
  - apps/api/src/v1/integrations.ts
  - apps/api/src/lib/integrations.ts
---

Integrations connect Yard to outside services with a key. There are two
places to add them:

- **Settings › Logins**, under you: your own keys. Only you use them.
- **Settings › Integrations & logins**, under the org: keys for everyone in
  it. Org admins connect and remove them; members see what is connected.

When both exist, your own key is used first.

## Mistral

[Mistral](https://console.mistral.ai/api-keys)'s Voxtral turns speech into
text. With a Mistral key, the microphone button in the chat composer records what you say and, when you press it again, writes
the text into the field. It works in any browser that can record audio.
Without a key, dictation falls back to the browser's own speech recognition
where there is one.

The recording goes from your browser to the Yard API and on to Mistral; it
is not stored.

## Keys

- A key is checked with the service before it is saved. One the service
  refuses is not stored.
- Keys are sealed in your browser to your organization's vault: only its computers can open it, Yard's servers cannot.
  A computer of the organization holding the vault calls the service, so one
  must be online. Agents never get the key.
- **Replace key** saves a new one; **Disconnect** forgets it.
- A card marked **Connect again** holds a key Yard can no longer read:
  paste the key again to connect it anew.
- API keys cannot connect or change integrations; sign in to the app.

## What comes next

More services (other speech-to-text engines, image generation), sign-ins
with services such as Linear, Jira, Slack, Google Drive and Figma, and tools
for agents (MCP servers, plugins and skills) are planned on the same pages.
