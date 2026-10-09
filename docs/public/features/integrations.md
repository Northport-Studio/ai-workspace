---
title: Integrations
slug: features/integrations
description: Connect outside services such as Mistral and Luma with your own key or your organization's, generate images and video on the canvas, and give agents tools through MCP servers.
section: How-to
group: Connect and configure
order: 18
updated: 2026-10-08
covers:
  - apps/web/src/routes/(app)/account/integrations/**
  - apps/web/src/routes/(app)/*/settings/integrations/**
  - apps/web/src/lib/integrations/**
  - apps/web/src/lib/settings/IntegrationsPanel.svelte
  - apps/web/src/lib/settings/McpServersPanel.svelte
  - apps/web/src/lib/chat/dictation.svelte.ts
  - apps/web/src/lib/canvas/generate.svelte.ts
  - apps/web/src/lib/canvas/GenerateDialog.svelte
  - packages/shared/ui/app/IntegrationCard.svelte
  - packages/shared/ui/app/McpServerCard.svelte
  - packages/shared/ui/app/McpServerForm.svelte
  - packages/shared/ui/canvas/GenerationBlock.svelte
  - packages/shared/ui/canvas/SourceCaption.svelte
  - packages/shared/src/contract/integrations.ts
  - apps/api/src/v1/integrations.ts
  - apps/api/src/v1/integration-jobs.ts
  - apps/api/src/v1/mcp-servers.ts
  - apps/api/src/lib/integrations/**
  - apps/runner/src/integrations.ts
  - apps/runner/src/agent/mcp.ts
  - docker/box/yard-mcp.ts
---

Integrations connect Yard to outside services with a key, and give agents
more tools. There are two places to add them:

- **Integrations** in your account settings: your own keys and MCP servers.
  Only you use them.
- **Integrations** in an organization's settings: keys and MCP servers for
  everyone in it. Org admins connect and remove them; members see what is
  connected.

When both exist, yours is used first. The page groups services by what they
are for (speech, images and video, context, notifications, agent tools), and
lists services Yard may connect later as **Coming soon**.

## Mistral

[Mistral](https://console.mistral.ai/api-keys)'s Voxtral turns speech into
text. With a Mistral key, the microphone button in the chat composer and in
the **Write spec** dialog records what you say and, when you press it again, writes
the text into the field. It works in any browser that can record audio.
Without a key, dictation falls back to the browser's own speech recognition
where there is one.

The recording goes from your browser to the Yard API and on to Mistral; it
is not stored.

## Luma

[Luma](https://docs.agents.lumalabs.ai)'s agents API makes images (models
`uni-1` and `uni-1-max`) and video (`ray-3.2`: 5 or 10 seconds, 540p to
1080p, no sound), and edits images. Connect a Luma API key; Yard checks it by
listing your Luma files. A key Luma refuses is not stored, and the card shows
Luma's words. A key whose account has no balance left is kept, with a warning.

### Generate on the canvas

With Luma connected, **Add → Generate…** on a canvas opens a short form: image
or video, a prompt and an aspect ratio. Images you selected before opening it
go along as references (for a video, the first one is its start frame).

- While it runs, a block with the prompt and a spinner stands where the result
  will go. Images take about a minute; videos can take over ten.
- The result is saved under `uploads/luma/` in the canvas's directory and
  takes the placeholder's place: an image block, or a file block for a video,
  which plays in its preview. A caption over it says it came from Luma and
  with which prompt.
- When Luma declines or fails (for example content moderation, or an empty
  balance), the placeholder shows why.
- A generated block's **…** menu has **Regenerate** (the same job again, next
  to it) and, for an image, **Make video** (a video that starts from it).

Reference images are uploaded to Luma from the workspace's box, straight to a
link Luma hands out; results are downloaded inside the box too. Neither the
key nor the files pass through the browser, and the key never reaches the box.

## Connected services as agent tools

A connected service with tools reaches agents as **its own MCP server**, named
after it: with Luma connected, an agent turn gets a `luma` server with
`generate_image`, `edit_image`, `generate_video` and `job_status`
(`mcp__luma__generate_image` in Claude Code). What they make is placed on the
canvas of the agent's project, or of the workspace. With nothing connected
there is no such server; asked for an image, the agent offers a **Connect
Luma** card that opens Integrations in your account settings.

The server is `yard-mcp <service>` in the box, a bridge that knows no service:
it hands each call to Yard over the runner, and Yard answers for the services
connected for the turn's person. The `yard` command stays about Yard only.
Arguments are checked against each tool's schema, and one turn can start at
most 20 generations.

## Agent tools: MCP servers

**Agent tools** on the same pages lists the MCP servers agents get, and adds,
turns off, tests and removes them.

- **HTTP**: a URL, with secret headers (`Authorization: Bearer …`).
- **Command**: a command run in the workspace's box, with secret environment
  variables.

Names are lower case and unique; `yard` and the services' ids are taken. A
person's server wins over the organization's of the same name. **Test** lists
the server's tools once, from inside a workspace's box.

Secret values are typed once and sealed; the page shows only their ends. A
turn gets them for that turn only, in its process's environment: the CLI's
configuration names the variables, so no file in the workspace, no argument
and no log line holds a value, and a value the agent prints is hidden in the
chat. Claude Code and Codex get the servers; Cursor's CLI reads MCP servers
only from the project or the home directory, so Cursor turns run without them.

## Keys

- A key is checked with the service before it is saved. One the service
  refuses is not stored.
- Keys are sealed on the server. Yard shows only their last four characters,
  and never gives them to agents, runners or browsers: the API calls the
  service itself.
- **Replace key** saves a new one; **Disconnect** forgets it.
- API keys cannot connect or change integrations or MCP servers, nor start
  generations; sign in to the app.

## What comes next

Sign-ins with services such as Linear, Jira, Slack, Google Drive and Figma,
other speech and image models, which of an organization's integrations a
workspace may use, spend caps and outgoing webhooks are planned on the same
pages.
