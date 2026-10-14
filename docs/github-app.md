# GitHub App

Yard talks to GitHub through one GitHub App per deployment. Organizations
install it on their GitHub accounts to choose which repositories Yard may
see. Each person then connects **their own** GitHub account, and that
personal connection is what clones, pushes and opens pull requests — so work
is attributed to the person and limited to what they can access.

## Create the App

GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**.

| Field | Value |
| --- | --- |
| Homepage URL | your web origin, e.g. `https://app.example.com` |
| Callback URL | `https://api.example.com/v1/github/oauth/callback` |
| Setup URL | `https://api.example.com/v1/github/app/installed` (GitHub disables this field while OAuth during installation is on; installs then finish at the Callback URL, which Yard handles too) |
| Redirect on update | on |
| Request user authorization (OAuth) during installation | on |
| Expire user authorization tokens | on (Yard refreshes them) |
| Webhook URL | `https://api.example.com/v1/github/webhook` |
| Webhook secret | a long random string |

Repository permissions:

| Permission | Access | Why |
| --- | --- | --- |
| Contents | Read and write | clone, push branches |
| Pull requests | Read and write | open and merge PRs |
| Workflows | Read and write | push branches that add or change files under `.github/workflows/`; without it GitHub refuses those pushes |
| Checks | Read | the merge queue's "wait for CI checks" setting |
| Commit statuses | Read | the same, for CI services that report statuses |
| Metadata | Read | list repositories |
| Administration | Read and write | only if people should be able to create repositories from the canvas |

Account permissions: **Email addresses: Read** (used for the commit author
email; without it Yard uses the `…@users.noreply.github.com` address).

Subscribe to events: Installation, Pull request, Push, Check suite, Status
(the last two wake the merge queue when CI finishes; without them it looks
again by itself).

After creating it, generate a private key and a client secret.

When you add a permission to an App that is already installed, GitHub asks
each installation to accept it (the owner of the account gets an email, and
the request waits under Settings → Applications → Installed GitHub Apps →
Configure). Until it is accepted, the installation and everyone's connection
keep the old permissions. A push GitHub refuses for a workflow file answers
`github_workflow_permission`, naming the file and what is missing.

## Configure the API

```sh
GITHUB_APP_ID=123456
GITHUB_APP_SLUG=yard-yourcompany          # the last part of the App's public URL
GITHUB_APP_CLIENT_ID=Iv1.…
GITHUB_APP_CLIENT_SECRET=…
GITHUB_APP_WEBHOOK_SECRET=…
GITHUB_APP_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n…\n-----END RSA PRIVATE KEY-----\n"
```

The private key may be given with literal `\n`. For GitHub Enterprise Server
also set `GITHUB_API_URL` (`https://ghe.example.com/api/v3`) and
`GITHUB_WEB_URL` (`https://ghe.example.com`).

## What happens

1. **Install** — an org admin opens Settings → Repositories → Install GitHub
   App. Yard issues a single-use `state`, GitHub sends the browser back to
   the Setup URL, and Yard confirms the installation id with GitHub before
   linking it to the organization. An installation can be linked to one
   Yard organization only.
2. **Connect** — each person clicks Connect GitHub on their Account page.
   Their access and refresh tokens are sealed at rest and refreshed
   automatically.
3. **Import** — the repository list shows only repositories that are inside
   the organization's installations **and** visible to the person asking.
4. **Work** — clones and fetches use the person's token (or the installation
   token when they have not connected). Commits are authored with the
   person's GitHub name and email. Pushes, pull requests and merges always
   use the person's own token; without a connection those actions answer
   `github_not_connected`.

Tokens are handed to a runner for one git command at a time, in that
command's environment. They are never written to disk on the runner and are
scrubbed from logs.

Two processes in a box get a token for as long as they run, so that
`git fetch origin` works there, and `gh` in a terminal: an agent's turn (the token of
the person who sent the message) and a terminal's shell (the person who
opened it). Without a GitHub connection it is the installation token of a
repository mounted in the workspace, which can read but is not the person.
The token is in the process's environment (`GIT_ASKPASS`, and in a shell
`GH_TOKEN` and `GITHUB_TOKEN`; an agent's turn has no `gh` access) and
nowhere else. `yard worktree fetch` refreshes `origin/*`
through Yard and needs no token in the box at all.

Whether a pull request can be merged is read from GitHub (`mergeable` and
`mergeable_state` of the pull request; `dirty` is a conflict) whenever pull
requests are looked up, after every push, and again right before a merge.
While GitHub is still computing it, Yard shows "Checking…" and asks again.

## Signing in with GitHub

With the App configured, the sign-in page also offers **Continue with
GitHub**. It uses the same client ID and Callback URL as Connect, so the App
needs no other settings.

- A GitHub account is linked to **one** Yard account. Connecting it to a
  second one, by OAuth or with a token, answers `github_account_taken`.
- A linked GitHub account signs its person straight in; an authenticator app
  or passkey on the account is still asked for.
- A GitHub account Yard does not know yet goes to **Finish signing up**: the
  name and email come from GitHub, the person confirms the email, chooses a
  password, and verifies the email with the usual code. The account then
  works with email and password too, so disconnecting GitHub never locks
  anyone out.
- An email that already has a Yard account is not linked automatically:
  that person signs in with their password and connects GitHub from
  Account → GitHub.

## Without a GitHub App

For local development or when an App is not an option, a person can paste a
personal access token (classic: `repo` and `workflow` scopes; fine-grained:
Contents, Pull requests and Workflows read/write) on their Account page. Repository listing then
comes from that token.

## Webhooks

`POST /v1/github/webhook` verifies `X-Hub-Signature-256` over the raw body
with the webhook secret and rejects anything else. Installation deleted /
suspended / unsuspended events keep the organization's installations current.
