---
title: Privacy Policy
slug: privacy
description: "What Yard collects, where your canvases, code, photos and credentials are kept, who they are shared with, and the choices you have."
effective: 2027-01-01
version: 2
summary:
  - Yard stores what you put into it (canvases, notes, uploads, photos, specs, chats) so your team can work on it, and nothing is sold or used for advertising.
  - Your code and files live on the machines that host your workspaces and, if one is set up, in a storage bucket chosen by the instance admin or your organization. Both can be yours.
  - AI agents run with *your own* account at the agent's provider. What an agent reads is sent to that provider under your agreement with them.
  - A photo's place name is worked out on Yard's server from a built-in list of towns. No map or geocoding service is asked.
  - Yard on this computer keeps your data on your machine. A self-hosted Yard is run by its operator, not by us.
  - Yard uses one session cookie to keep you signed in. There are no advertising or cross-site tracking cookies and no third-party analytics.
---

## 1. Who this policy covers {#who}

This policy explains how {{operator}} ("Yard", "we", "us") handles personal information when you use the service at {{site}} and its API (the "Service"). It applies to people who create an account and to people invited into an organization.

Organizations decide what goes into their workspaces. For the content an organization puts into Yard, the organization is the controller and Yard processes it on the organization's behalf. For account and usage information, Yard is the controller.

Yard can run in three ways, and who is responsible depends on which one you use:

- **The hosted Yard at {{site}}.** We run it, and this policy applies to it.
- **A self-hosted Yard.** A person or company runs a Yard server of their own (from the source code, or another Yard server the desktop app is pointed at). That operator is responsible for it, decides how it is set up, and this policy does not apply to it. Ask them how they handle your information.
- **Yard on this computer.** The desktop app can start a Yard server on your own computer. Your accounts, workspaces and files then stay on that machine, and we do not receive them. The few things that still reach us, or other services, are listed in [Update checks](#updates) and [Who we share it with](#share).

## 2. What we collect {#collect}

### Information you give us

- **Account:** your name, email address and a password, which is stored only as a salted hash (Argon2id).
- **Organization:** its name, members, roles and invitations (including the email addresses you invite).
- **Workspace content:** canvases, notes, links, uploaded files and images, specs, research, chat messages with agents, and the history of changes to them.
- **Photos:** for photos and videos in a project, the time they were taken, their size, the camera details Yard reads from the file (make, model, lens and exposure settings), who took them if the file says so, and, if the file contains it, **the GPS position where the photo was taken**. We keep only these fields, never the file's whole metadata.
- **Source code:** repositories you mount in a workspace are cloned onto the workspace's machine, together with the branches and changes made in projects.
- **Feedback:** when you use "Send feedback" (or an agent sends it for you), the kind, title and message, your name and email address, and where it was sent from: the page address (without its query string), the organization, workspace and container it concerns, the app version and your window size. For feedback from a workspace, the details of the machine that runs it (its type, version, operating system, processor architecture and whether it has a GPU).
- **Hosted feedback forms:** if a workspace publishes a feedback form, what a visitor types into it, and their name and email address if they choose to give them.
- **Connections:** if you connect GitHub, your GitHub user id, login, name, commit email and an access token; if you sign in to an AI agent, the credential files that agent's own sign-in produces; if you or your organization connects an outside service (such as speech to text), its key; if a storage bucket is configured, its access keys.

### Information collected as you use the Service

- **Session:** a session identifier in a cookie, and when the session was created and last used.
- **Security and limits:** IP addresses, kept for a short time to limit sign-in attempts and abuse, including reads of public links.
- **Machines:** for each machine that runs workspaces, what it reports about itself (operating system, processor, GPU, disk space and version) and, so that Wake can reach it, the hardware (MAC) address and broadcast address of its main network card. Yard also stores **the public IP address the machine last connected from**. Wake uses it to tell which machines share a network, so a sleeping machine is woken by another machine on the same network.
- **Operation:** server logs with request times, routes, status codes and errors. Tokens and credentials are removed from logs and from stored agent output.
- **Presence:** while you have a workspace open, the other people in it see your name, cursor and selection. This is not stored.

We do not collect payment information at this time, and we do not buy information about you from others.

## 3. How we use it {#use}

- to provide the Service: sign you in, show your workspaces, sync edits between collaborators, run the agents and projects you start, wake the machines you ask to wake, show where a photo was taken, and make the pushes and pull requests you ask for;
- to send you messages about your account and your work: verification codes, invitations, and notifications that a task finished or needs your input;
- to read and act on the feedback you send;
- to keep the Service secure, prevent abuse, and find and fix faults;
- to comply with law.

**We do not use your content to train AI models**, and we do not sell or rent personal information or use it for advertising. Where the law requires a legal basis, we rely on performing our contract with you, our legitimate interest in running a secure service, and your consent where we ask for it.

### Photo places

When a photo has a GPS position, Yard shows the nearest town from a short list of a few hundred cities and towns built into Yard (for example "Bergen, Norway"). This is worked out on Yard's own server. **No map or geocoding service is asked, so the position never leaves Yard for this.** A photo far from every town on the list gets no place name. The position itself is kept with the photo's details. Guests of a project, who see only the albums shared with them, see neither the position, nor the place, nor the machine the photo came from.

## 4. Where your content is kept {#where}

- **Machines (runners).** Workspace files, repositories, containers and terminals live on a machine that runs Yard's runner. An organization can register its own machines (its own servers or computers); content on those machines is under the organization's control, and Yard's servers relay it only to the people working in the workspace. Machines operated by Yard are operated by us.
- **Storage.** The instance admin chooses where workspace files are backed up, in the admin panel. With no bucket, a workspace is kept only on the disk of the machine that runs it: nothing is backed up, and while that machine is offline its files cannot be shown. The admin, or your organization, can add an object storage bucket instead (Cloudflare R2, Amazon S3, Google Cloud Storage or another S3-compatible service); a workspace stays in the bucket it was created in until someone moves it. On the hosted Yard, the buckets we add are operated for us by our storage providers. Avatars and organization images are kept in a separate bucket for account content.
- **Database.** Accounts, organizations, chat messages, feedback, photo details and settings are kept in Yard's database.
- **Credentials.** GitHub tokens, agent credentials, service keys and bucket keys are encrypted at rest (AES-256-GCM) and are never shown again after they are saved. They are sent to a machine only for the operation that needs them: a git command, a single agent turn, or a signed storage request.
- **Yard on this computer.** All of the above (database, files, credentials) is kept in folders on your computer.

## 5. Who we share it with {#share}

- **Your organization.** Members of an organization can see its workspaces according to their role, and its owners and admins manage membership. Guests see only what is shared with them.
- **Research you share.** Research starts in the project that made it. Anyone who may edit that project can share it with other projects of the organization, or with the whole organization, choose whether those projects may edit it and whether it follows the latest version, and allow agents in those projects to read and cite it. Research can also be moved into the organization's research library, where every member can see it. Research is never shared outside the organization.
- **Public links.** You can give a document a view-only public link. Anyone with the link can read the document and its pictures without signing in, until you stop or reset the link. Organization admins can see how many public links their organization has.
- **Feedback.** Feedback you send goes to the admins of the Yard instance you use (on {{site}}, that is us). The instance admin may also forward each entry to a chat or web address of their choice, and may connect a workspace so that a copy lands in that workspace's feedback list. On a self-hosted Yard, the admin can turn on **"Also send feedback to the Yard team"**. It is off by default. When it is on, each new feedback entry's kind, title, details, the page it was sent from and, for a report about a missing tool, the computer's details (kind, version, operating system, architecture, GPU) are also sent to Yard's official feedback form (or another form address the admin sets), and we handle them under this policy. The sender's name and email address are never sent.
- **AI agent providers.** When you ask an agent to work, the agent's command-line tool runs inside a container on the machine and sends what it reads (prompts, the files and code it opens, its output) to the provider you signed in to, such as Anthropic, OpenAI or Cursor. This happens under your own account and that provider's terms and privacy policy. Review them before you connect an agent.
- **Speech to text.** If you dictate with server speech to text, the recording is sent to Mistral to be turned into text, using the key you or your organization connected, under Mistral's terms.
- **GitHub.** When you connect GitHub, Yard reads the repositories you choose and, when you ask, pushes branches and opens or merges pull requests as you.
- **Email providers.** Yard sends email (codes, invitations, notifications) through an email delivery provider, which receives your address and the message. Mail sent to an inbox address a workspace sets up reaches Yard through the mail provider of that address.
- **Infrastructure providers.** Companies that host our servers, database and storage process data for us under contract and only on our instructions.
- **Legal and safety.** We may disclose information when the law requires it or to protect the rights and safety of people and of the Service.
- **Business changes.** If Yard is involved in a merger or sale, information may be transferred as part of it, and this policy continues to apply to it.

## 6. Update checks {#updates}

- **The desktop app** checks for a new version of itself when it starts and every 6 hours, by downloading an update file from the server you chose: {{site}} for Yard online and for Yard on this computer, or your own server when you use one (that server may in turn fetch the file from {{site}}, so your computer does not contact us directly). "Check for updates" in Settings › About does the same check by hand. The request itself does not include your account, your version or your platform, but like any request it reveals your computer's IP address, and our servers see the usual request details your app sends.
- **The runner** (the part of Yard that runs workspaces) checks for updates with the Yard server it is connected to: {{site}} for the hosted Yard, the self-hosted server, or the server on your computer.

You can turn automatic installing off, but the app still checks so it can offer "Update now".

## 7. Cookies and local storage {#cookies}

Yard sets one cookie, `yard_session`, which keeps you signed in. It is only sent to Yard, cannot be read by scripts, and is deleted when you sign out. Your browser's local storage keeps interface preferences such as sidebar widths and your last agent choice. Yard does not use advertising cookies, cross-site trackers or third-party analytics.

## 8. How long we keep it {#retention}

- Workspace content is kept while the workspace exists. Archived workspaces and deleted projects are removed after your organization's retention period (30, 90 or 365 days, or kept until you delete them).
- Account information is kept until you delete your account. Organization information is kept until an owner deletes the organization.
- A machine's last public IP address is replaced each time it connects, and is deleted with the machine.
- Feedback is kept until an instance admin deletes it.
- Sign-in attempt records are deleted within days; server logs within a limited period.
- Content on machines and in buckets that your organization operates is kept or deleted by your organization.
- Backups may hold deleted information for a short time before they expire.

## 9. Security {#security}

Each workspace runs as its own operating-system user and each task in its own container, without elevated privileges. Organizations are separated in every request. Passwords are hashed, credentials are encrypted, and sessions, tokens and public link tokens are stored only as hashes. No system is perfectly secure: use a strong, unique password, and share edit access to a workspace only with people you trust with its contents, since they can open a terminal in it.

## 10. Your choices and rights {#rights}

- You can see and change your profile, disconnect GitHub and remove agent accounts and service keys under Account.
- You can stop a document's public link at any time, and take research back from the projects it is shared with.
- Before you add photos, you can remove their GPS position with your camera or photo app if you do not want it kept.
- You can ask us for a copy of your personal information, to correct it, to delete it, or to stop or restrict how we use it, and you can object to processing based on legitimate interests.
- Depending on where you live (for example the EEA, the UK or California), you may have further rights, including data portability and the right to complain to your data protection authority.
- For content that belongs to an organization, ask that organization first; we will help it respond. For a self-hosted Yard, ask its operator.

To make a request, write to [{{privacyEmail}}](mailto:{{privacyEmail}}). We do not discriminate against anyone for using these rights.

## 11. International transfers {#transfers}

Yard's servers and those of our providers may be in a different country from you. Where personal information is transferred across borders, we rely on safeguards the law recognises, such as standard contractual clauses. Content on machines and buckets your organization operates stays where your organization puts it.

## 12. Children {#children}

Yard is a tool for professional software work and is not directed at children under 16. We do not knowingly collect their information; if you believe a child has given us information, contact us and we will delete it.

## 13. Changes {#changes}

If we change this policy in a way that matters, we will tell account holders by email or in the app before the change takes effect. The date at the top shows when it last changed.

## 14. Contact {#contact}

Questions about privacy: [{{privacyEmail}}](mailto:{{privacyEmail}}). See also the [Terms of Service](/terms).
