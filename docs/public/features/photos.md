---
title: Photos — a project's pictures and videos
slug: features/photos
description: The Photos app shows every image and video in a project's folder by day, with albums, favourites, comments pinned to a spot on a photo, and crop and rotate.
section: How-to
group: Work together
order: 20
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/*/*/photos/**
  - apps/web/src/lib/photos/**
  - apps/api/src/v1/photos.ts
  - apps/runner/src/photos/**
---

# Photos

**Photos** shows every image and video in a project's folder, newest first, grouped by the day they were taken. Open it from the sidebar, or go to `/<org>/<project>/photos`.

Photos is off until you want it: most projects have no use for it. Turn it on under **Settings › Features**, for one project or for the whole org, or pick **Photos** when you make a project. A project that already has photos or albums keeps it on by itself; an org admin can still turn it off for everyone. See [Features you can turn off](features.md). Yard reads the files where they are: nothing is moved, renamed or copied. Repositories, worktrees and Yard's own `.yard` folder are left out.

**Add photos** opens the project's [Files](files.md), where you upload them. To pick up files that were put in the folder another way, press **Read the folder again**.

## Finding a photo

The column has the **Library** (**All photos**, **Favourites**, **Recent** for what came in during the last week), your **Albums**, the albums **Shared with** a client, and **Recently deleted**.

The toolbar has **Search**, a filter by kind (**All kinds**, **Videos**, **Mockups**), the sort (**Date taken** or **Date added**) and a **Thumbnail size** slider.

## Doing something with several

Select photos (`⌘`-click or `Shift`-click, or a whole day by its date) and the bar at the bottom offers **Download**, **Add to album**, **Link to issue**, **Ask Claude** and **Delete**. **Link to issue** copies links to the photos for you to paste into an [item](items.md). **Ask Claude** opens **Ask** in the right panel with the photos attached, ready for "caption these".

**Delete** puts photos in **Recently deleted**; the file on disk stays. Open **Recently deleted** and press **Restore** to bring one back.

## Albums

**New album** makes one. Adding a photo to an album or taking it out never moves the file. An album can also be a smart one that lists whatever its search finds.

To show an album to a client, open it and press **Share**, then name the **Client group**. People in that group see that album and nothing else of the project, and never where the photos were taken. **Stop sharing** takes it back.

## One photo

Open a photo to see it large; the address (`?photo=…`) links to it. `←` and `→` move through the place you opened it from; the title says where you are ("12 of 148"). The toolbar has **Zoom**, **Rotate**, **Crop**, **Favourite**, **Share**, **Download** and **Delete**.

The side panel has three tabs:

- **Info**: the file, its size, when it was taken, the camera, lens and settings, **Place** (the nearest town to where it was taken, from the photo's GPS) and **From** (the machine it first came from, such as your phone).

A tile's caption names the machine a photo came from, and a day's heading names where most of its photos were taken ("Bergen, Norway and 1 more"). The place is looked up on Yard's server from a built-in list of towns, so no location leaves Yard; a photo with no GPS, or taken far from any town on the list, shows no place. Guests on a shared album see neither.
- **Comments**: the photo's threads. While this tab is open, click anywhere on the photo to pin a comment to that spot; pins are numbered in the order they were made. Type `@` to ask an agent. These are the same comments the file has in [Files](files.md); see [comments](comments.md).
- **History**: the file's earlier versions.

### Crop and rotate

**Crop** opens the crop tool: drag the frame, pick an **Aspect**, turn the photo a quarter at a time and **Straighten** it by a few degrees. **Reset** starts over. **Save as copy** keeps the original and writes a new file next to it; **Replace original** changes the file itself (it asks first; Yard keeps the original in the project's `.yard/photos/originals` folder).
