---
title: Storage
slug: features/storage
description: Where a project's files are kept besides its machine, your organization's buckets, moving a project between buckets, and how long deleted and archived projects are kept.
section: How-to
group: Connect and configure
order: 15
updated: 2026-12-30
covers:
  - apps/web/src/lib/settings/registry.ts
  - apps/web/src/lib/org-settings/StorageSection.svelte
  - apps/web/src/lib/settings/BucketsPanel.svelte
  - apps/web/src/lib/settings/GeneralTab.svelte
  - apps/web/src/lib/state/buckets.svelte.ts
  - apps/web/src/lib/state/storage.svelte.ts
  - apps/web/src/lib/format/retention.ts
  - apps/web/src/lib/org-home/ArchivedFold.svelte
  - apps/api/src/lib/storage.ts
  - apps/api/src/v1/buckets.ts
  - apps/api/src/v1/storage.ts
---

A project's files live on its machine. Yard also keeps a copy of them in an
object storage bucket, so they survive a machine going away, can be read
while the machine is offline, and can move to another machine.

Storage settings are for organization admins, under **Settings**,
**Storage & git**.

## Supported providers

- **Cloudflare R2**
- **Amazon S3**
- **Google Cloud Storage** (with HMAC keys)
- any **S3-compatible** service

**Yard managed** needs no setup of your own: Yard keeps the files in
storage it provides. Buckets Yard provides appear in the lists marked as
such.

## Your organization's bucket

At the top of **Settings**, **Storage & git**, under **Persistent storage**,
pick a **Storage provider** and fill in the bucket, **Region**,
**Endpoint**, **Access key id** and **Secret access key**. Choose **Save**,
then **Test connection**: Yard writes a test object, reads it back and
deletes it, and says which step failed if one does.

The secret key is sealed in your browser to your organization's vault: only
its machines can open it, Yard's servers cannot. A machine of the
organization signs every upload and download link, so one of them must be
online for files to move. The key is never shown again; leave the field
empty to keep the stored one. Use a key that can only read and write that
one bucket.

The bucket also carries a project's source when you start its
[apps](apps.md) on another machine than the project's own: a packed copy of
the worktree, under `orgs/<org>/hosted/`, replaced at each start. Apps on the
project's own machine need no bucket; without one, apps on another machine
cannot start yet.

## Buckets

Below it, **Buckets** lists every bucket your projects can use. Choose
**Add bucket** to add another, with a **Name people pick it by** (for
example "EU (Frankfurt)"), the provider and its credentials. For each of
your organization's buckets you can:

- **Make default**: new projects go to this bucket.
- **Stop new workspaces** or **Take new workspaces**: whether the bucket
  is offered for new projects at all. Existing projects stay.
- **Test** the connection.
- **Remove** it. This is only possible when no project uses it. Yard
  forgets the bucket and its key; nothing in the bucket is deleted.

Buckets Yard provides are listed too, marked as such. They cannot be
changed here.

## Which bucket a project uses

A new project goes to the default bucket. It then stays in that bucket:
changing the default later does not move it.

To move a project to another bucket, open the project's **Settings** and
find **Storage** (search the settings for "storage"): it names the bucket,
and **Move them to** picks another. Yard copies the files, then switches over and
keeps the old copy. A move takes a while, and uploads pause for about two
minutes at the end. The progress shows in the same place; if a move fails,
the files stay where they were.

## Retention {#retention}

**Keep deleted projects and archived workspaces for** sets how long their
files stay in the bucket: 3, 7, 14, 30 or 90 days, 1 year, or forever. The
runtime (containers, worktrees) is removed right away; only the stored
files are kept.

Archived projects are listed under **Archived** at the foot of the
organization's home page, with when each was archived. While they are kept,
**Recover** brings a project back onto a machine.

## Project history

Pushing a project's history to a GitHub repo is not a storage setting. The
repo is chosen per project, under **History remote** in the project's
settings. See [history](history.md).
