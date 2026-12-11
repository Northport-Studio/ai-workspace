---
title: Local models — models you serve yourself as an agent
slug: features/local-models
description: Run Ollama, LM Studio, llama.cpp, vLLM or any server that speaks the OpenAI API as an agent in the crew. It reads, writes and runs commands in the project like Claude Code, through the same bridge.
section: How-to
group: Run a project
order: 27
updated: 2026-12-10
covers:
  - mods/local-models/**
---

# Local models

**Local models** is a mod that adds an agent to the crew that runs a model you serve yourself: [Ollama](https://ollama.com), LM Studio, llama.cpp's `llama-server`, vLLM, or any server that speaks the OpenAI chat API. It ships with Yard and is made only of mod files; imported from GitHub, it works the same.

The agent runs in the project's box like the other agents. Yard talks to it over the Agent Client Protocol (ACP), through the same bridge as Claude Code, so it shows its text as it writes, reports each tool it uses, and can be handed a ticket, a project or a chat.

## Set it up

1. Turn **Local models** on from **Mods**.
2. On its setup page, an org admin:
   - allows the agent it adds (`agent: local`);
   - gives the server's address, as the workspace's computer sees it: Ollama listens on `http://localhost:11434`, LM Studio on `http://localhost:1234`, `llama-server` on `http://localhost:8080`;
   - says which kind of server it is, so Yard knows how to ask which models take tool calls;
   - adds an API key, only if the server asks for one;
   - clicks **List the models** to check that the server answers.
3. In **Settings → Agents**, add **Local model** to the workspace's crew and choose a model on it.

Until the admin allows it, **Local model** is in no picker and no turn can use it.

The mod reaches only the address on its setup page (`network: setup server.url`): its scripts and its agent call nothing else.

## What the agent can do

With a model that takes tool calls, the agent works on the project: it reads, writes and edits files, lists folders and runs commands, all inside the project's folder, until the model stops calling tools. Each command runs for at most two minutes.

A model that takes no tool calls (the server refuses them) answers as a chat: it reads what you write and replies, but changes nothing.

Small models are slower and make more mistakes than the large hosted ones. Give them small, clear tickets, and review their work.

## Hand it a ticket

With [Tickets](tickets.md) on, pick **Local model** under **Hand to**, or a rule that uses it. A ticket marked **Start when free** starts once the agent is free.

## Limits

- The model is chosen on the agent in the crew; the model pickers in a chat's settings do not list a local model's models yet.
- The server must be reachable from the workspace's computer. A server on your laptop is not reachable from a hosted computer unless you expose it.
