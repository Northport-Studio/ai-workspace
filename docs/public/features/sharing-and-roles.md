---
title: Sharing and roles
slug: features/sharing-and-roles
description: Organization and project roles, the People and Agents pages, guests, invites, allowed email domains, the Share menu, and view-only links to docs for people outside the organization.
section: How-to
group: Work together
order: 12
updated: 2026-12-30
covers:
  - packages/shared/src/roles.ts
  - apps/api/src/lib/workspace-scope.ts
  - apps/web/src/routes/(app)/[[]org]/(shell)/people/**
  - apps/web/src/routes/(app)/[[]org]/(shell)/agents/**
  - apps/web/src/lib/settings/sections/people/**
  - apps/web/src/lib/settings/sections/org-agents/**
  - apps/web/src/lib/settings/sections/org-general/**
  - apps/web/src/lib/share/**
  - apps/web/src/lib/settings/AccessTab.svelte
  - apps/api/src/v1/workspaces.ts
  - apps/web/src/routes/(auth)/invite/**
  - apps/api/src/v1/invites.ts
  - apps/api/src/v1/orgs.ts
  - apps/api/src/v1/doc-shares.ts
  - apps/api/src/lib/doc-share/**
---

Access in Yard works on two levels: your role in the **organization**, and
your role on each **project**.

## Organization roles

| Role | What it adds |
| --- | --- |
| **Guest** | Sees only the projects they are given, with the role given there, and nothing org-wide. A guest takes no seat. |
| **Viewer** | Reads everything, writes nothing: every project they can see, its docs, canvases, files and status pages, read only, whatever a project's own settings say. |
| **Member** | Works in the projects shared with them and creates new ones. |
| **Admin** | Manages people and invites, machines, repos, storage, usage, billing and organization API keys. Owns every project. |
| **Owner** | Everything an admin can, plus making people owners, changing an owner's role, and deleting or handing over the organization. |

An organization always keeps at least one owner. An owner hands it to
someone else with **Transfer ownership** under **Settings**, **General**;
they stay on as an admin.

## The People page {#people}

**People** on the rail (on a phone, under **More**) lists everyone in the
organization. It is the same list as **Settings**, **Members**. It has tabs:

- **Members**: everyone with a seat, their email, when they were last
  active and the projects they are in. The count above says how many seats
  are used.
- **Guests**: people who see only the projects they were given.
- **Invites** (admins only): invites still open, with who sent them and when
  they expire.

**Find people** filters by name or email. Admins change someone's role with
the select on their row, and **Remove** takes them out of the organization:
they lose access to every project, and their chats and work stay. Only an
owner can make someone an owner or change an owner's role.

**Projects…** on the row of a member, viewer or guest opens their project
roles: each project they were given, with **Editor**, **Viewer** or **Remove
from project**, and **Add to project** (**As editor** or **As viewer**) for
another one. Each change saves at once. Owners and admins have every project
in full, so their rows have no **Projects…**.

### Leave an organization {#leave}

Choose **Leave…** on your own row on the People page, or **Leave
organization** at the bottom of the organization's **Settings**, **General**.
You lose access to its projects; your chats and work stay with the
organization. Coming back takes a new invite. The only owner cannot leave:
the button is off and says "You are its only owner. Transfer ownership before
leaving."

## Invite people to the organization

Admins choose **Invite** on the People page (or on the org home):

- Enter an email address, pick a role (**Admin**, **Member**, **Viewer** or
  **Guest**) and choose **Send invite**. Yard emails them a link.
- Leave the email empty and choose **Make link** for a link anyone can use
  to join with that role. The link is shown once, so copy it before you
  close the dialog.
- **Start in project** gives them a project as they join, as **Editor** or
  **Viewer**. A guest always needs a project, and is invited by email.

Invites last 7 days. Under **Invites**, **Resend** sends an email invite
again and **Revoke** ends an invite or a link. Nothing limits how many people
an organization invites. **New members start in** under **Settings**,
**General** picks the project new members (not guests) land in.

Someone new who opens an invite creates their account from it, confirms
their address with the emailed code and lands in the organization, without
setting up one of their own. An invite sent to one address fills that
address in on the signup and sign-in forms.

## Allowed email domains

On the **Invites** tab, under **Who may join**, choose **Limit** next to
**Email domains** and enter domains such as `example.com`, separated by
commas. From then on, only addresses at those domains can accept an invite or
use an invite link; an invite to another address is refused. People who are
already members stay members. Clear the field to let anyone you invite join
again.

## The Agents page {#agents}

**Agents** on the rail shows how the organization's agents run. It is the
same page as **Settings**, **Agents**.

- **Default**: the agent, model and effort new chats and runs start with. A
  project or a chat can pick another. Only admins change it.
- **Accounts**: agents run with each person's own account, and the
  organization holds no keys. Each account shows its owner, the projects it
  is pinned to, and what it spent this month (against its cap, when it has
  one). Each person adds theirs under **Settings**, **Agent accounts**.
- **Crew presets**: the presets projects set, and where each is used.

## Project roles

| Role | Can |
| --- | --- |
| **Viewer** | Open the docs, canvases, files, items and every chat, read only. |
| **Editor** | Everything a viewer can, plus edit the docs, canvases and files, chat with agents, start runs, push and open pull requests, and use [terminals](terminals.md). |
| **Owner** | Everything an editor can, plus decide who has access and change the project's settings, such as its name, machine, limits and archiving. |

Organization owners and admins are always owners of every project. Other
people get their role in this order:

1. a role given to them on the project;
2. otherwise, what **Anyone in** the organization gets on it.

A guest gets only the role given to them on a project, never the
organization-wide one, and is at most an editor. A viewer of the organization
is at most a viewer on every project.

## Canvases and docs {#canvases-and-docs}

Everything in a project is open to its members: its docs, prototypes, items
and canvas, each with what a member's project role allows. There are no
restrictions on a single doc. To keep something from someone, keep it in
another project.

When someone loses access (removed from the organization, given a smaller
role, signed out, their account disabled, or their API key ended), what they
had open stops updating at once: they are dropped from the canvases, chats
and channels they may no longer see, a preview of a port they had open
closes, and a terminal they opened ends, with everything it left running, if
they can no longer edit the project.

## The Share menu {#share}

**Share** in the top bar opens a menu for what the page shows, such as a doc
or a project's docs. It says **Who can open this** doc:

- **Everyone in** the organization, with **can edit** or **can view**, when
  the project is open to everyone;
- **People in** the project, with how many, when it is not.

**Copy link** copies the page's address; only people with access can open it.
**Add people…** (or a line of the list) opens the project's **Settings**,
**Members**.

### Who has access to a project

In the project's **Settings**, **Members** shows **Who has access**: what
everyone in the organization gets (**Can edit**, **Can view** or
**No access**), and each person with a role of their own (**Owner**,
**Editor** or **Viewer**). **Open Share…** (**Show in Share…** if you are not
an owner) opens the **Share** menu for the project.

- **Bring someone in**: in the organization's **Settings**, **Members**,
  **Invite people** and pick the project under **Start in project
  (optional)**. Someone already in the organization gets access at once;
  anyone else gets an invite link, shown once.
- **Change a role**: a project owner picks **Editor** or **Viewer** in the
  select on a person's row, or **As the organization** (**No access** when
  the organization gives everyone none) to take their own role away. It saves
  at once. Organization owners and admins always have full access, so their
  rows show a role only. Admins can also change a person's roles across
  projects from the People page (**Projects…**). New projects start with
  **Can edit** for everyone in the organization.

Only project owners can change who has access; everyone else sees the list.

## Share a doc outside the organization {#share-a-doc}

Anyone who can edit a doc can give people outside the organization a
**view-only link** to it. They read it without signing in or making an
account, and cannot edit, comment, chat or see anything else in the
project.

1. Open the doc and choose **Share** in the top bar.
2. Turn on **Anyone with the link**. The link is copied for you.
3. Send the link to whoever should read the doc.

While the link is on, the menu shows how many times it was opened. **Copy
link** in the same menu copies the doc's address in Yard, not the public
link.

What the link shows:

- the doc's title and its current text: an edit in Yard shows the next time
  the page is loaded;
- pictures placed in the doc;
- references to other docs, branches and pull requests as their names only,
  and links to web pages as links;
- prototypes, canvases, repos, code, cards and other blocks as a line that
  says they are not included. What is in them is not sent;
- never the doc's chats, comments, the questions an agent asked in it, or
  who wrote it.

The page has no scripts, is not indexed by search engines, and cannot be
shown inside another site.

Turning **Anyone with the link** off ends the link: whoever opens it is told
it is not valid any more. A link also ends when its doc is deleted or its
project is archived. Archiving the doc does not end it. While the project's
machine is offline, the page says the doc cannot be shown right now.

Project viewers see whether a doc is shared, not its link. API keys cannot
make or stop links.

### Turn public links off {#public-links-off}

An organization admin turns them off in the organization's **Settings**,
**General**, **Sharing**: switch off **Public doc links** and choose **Save**.
Turning it off ends every link in the organization at once. Turning it on
again does not bring old links back. While it is off, **Anyone with the link**
in a doc's Share menu is greyed out and says "off for the organization".

To end the link of one doc only, turn **Anyone with the link** off in that
doc's Share menu.
