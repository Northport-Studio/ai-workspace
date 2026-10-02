# The hoster ("apps") — reserved design

**Status: not built.** This page records how hosted environments for
worktrees are meant to fit in, so that nothing built now has to move later.
The only code is a types-only contract,
`packages/shared/src/protocol/hoster.ts`.

## What it is for

A container's worktree often contains something you can run: a web app, an
API, a static site. A hosted environment gives the team a URL for that
worktree's current state, so a change can be looked at without checking the
branch out.

## Why it is a separate daemon

A runner executes agents and code for the people of one workspace, behind
no public address. A hoster does the opposite: it serves traffic from the
internet. Mixing the two would put an inbound, internet-facing surface on
the machines that hold workspace files and agent credentials. So:

- A **hoster** is its own enrolled daemon, on its own machine, with its own
  wildcard domain and TLS (a reverse proxy that issues certificates by
  DNS-01, routing `<subdomain>.<domain>` to the app's container).
- It dials out to the API like a runner does (`/ws/hoster`, a token stored
  hashed, a hello with a protocol version), and takes the methods listed in
  `HOSTER_METHODS`.
- It never sees a workspace home. The **runner** builds a tarball of the
  worktree (`git archive` of the branch head), uploads it to the
  organization's bucket through a signed URL, and the hoster fetches it
  through another signed URL. `sourceSha` lets it skip unchanged sources.

## Reserved names

| Kind | Name | Notes |
| --- | --- | --- |
| Tables | `hoster`, `hosted_app`, `hosted_instance` | `hoster` mirrors `runner` (scope, org, token hash, capabilities) |
| WebSocket | `/ws/hoster` | same framing as `/ws/runner` |
| Routes | `/v1/orgs/{org}/hosters`, `/v1/containers/{id}/apps` | |
| Events | `app.status` on `ws:<workspaceId>` | |
| UI | an **Apps** tab on the container view, after Git | hidden until the feature exists |
| Id prefixes | `hst`, `app` | not yet in `ID_PREFIXES` |

## What an app is

`HosterAppSpec` in the contract: which container and repository, a kind
(`service`, `static`, `dockerfile`, `compose`), build and start commands, a
port, environment variables, and who may open it (`team` behind a Horus
session by default; `public` is opt-in).

Settings would live in the repository as `horus.app.json`, so an agent can
add or change them as part of its work, with overrides in the UI.

## Open questions for when it is built

- Per-organization secrets for app environments (the `secret` table has an
  `org` scope ready for this).
- Idle apps: stop after a period without requests, wake on the next one.
- Databases for previews.
- Limits per plan.
