---
title: Studio
slug: features/studio
description: Turn what your agents build into videos, clips and posts. Agents flag what's worth showing, and the Studio keeps the footage, voice lines and templates.
section: How-to
group: Work together
order: 19
updated: 2026-12-31
covers:
  - mods/studio/**
  - apps/api/src/lib/counts.ts
  - apps/web/src/lib/studio/**
---

The **Studio** is where you make content about what your projects build:
devlogs, shorts, trailers and posts. It is a [mod by Yard](../mods/by-yard.md).
Open it from **Studio** on the rail. The number beside it counts what agents
have flagged as worth showing that you haven't looked at yet, and the videos
that need review because their footage changed. It counts the projects you
can open in the scope you are in, and moves as soon as either changes. What it holds
lives in `studio/`, not in one project, so videos, footage and the brief stay
when projects come and go.

The page has five tabs: **Pipeline**, **Videos**, **Templates**, **Library**
and **Design brief**. **New video** starts an empty draft.

## Pipeline

**Worth showing** lists what agents flagged as they finished work. Each item
has a short pitch, the clip they captured and the build it came from. Choose
**Make a video** to make a draft from it, **Add to devlog**, or **Dismiss**.

**In the works** lists the videos that aren't published yet, with how many
of their outputs need a look.

**Showcase** (at the top of the page) sets how much agents flag, for the
whole organization:

- **Off**: agents don't flag anything.
- **Notable only**: new features and visible changes.
- **Everything**: anything an agent finishes.

Three switches go with it: draft a devlog when a tag is pushed to one of the
project's repositories (one draft per tag), capture a clip with what's
flagged, and a weekly digest.

## Videos

Each video has a plan (its sections, with lengths, footage and voice lines)
and its **outputs**: the master and each format made from it (16:9, 9:16,
1:1). An output either follows the master, was adjusted, or **needs a
look**, with the reason, for example when its footage shows an older build.

**Save as template** keeps the video's shape for the next one, without the
footage.

## Templates

A template is a video's sections and lengths. **Make one like this** creates
a draft video from it. Pick footage for each section from the Library.

## Library

Filter it by **Clips**, **Music**, **Graphics** or **Voice**. A music track
or a graphic is added like a clip, tagged `music` or `graphic`.

**Clips** show where each one came from: the build, the commit, the project
and how it was captured. When a tag is pushed to one of the project's
repositories, the Studio keeps it as the newest build and checks the
footage right away. A clip that shows an older build gets an **Outdated**
badge. Outputs of unpublished videos that use
it are marked **Needs a look**. An output records the clips it uses, so only
the outputs that show the old clip are marked; an output that records none
is marked when its video uses the clip.

The **Voice library** keeps recorded phrases, such as "Wishlist it now on
Steam", with their takes, how often they've been used and until when they
may be used. Short outros don't need a new recording every time.

## Design brief

How your videos look and sound: fonts, colours, the end card, the voice.
The Studio agent follows it. **Fill gaps with AI** asks the agent to fill
in what is missing, and **Edit** lets you change it by hand.

## Working with the Studio agent

The Studio page has a chat beside it with the **Studio agent** ("Ask the
Studio…"). The agent reads what your projects made and Worth showing, and
keeps what it makes (a devlog's script, a trailer plan) in `studio/` as a
video, not only as text in the chat.

**Suggestions** (closed until you open it) offers next steps that fit what
the Studio holds, such as cutting a short from new items or re-capturing
outdated clips. A suggestion goes into the chat's message box for you to
edit and send.

In a project's chat, type **@** and pick from the **Studio** group to use a
clip, a voice line or a template. It's linked, not copied, and the
**Uses from Studio** tab of an item's page (under **More**) lists what the
project uses.

Resting on a Studio thing (a clip, a voice line, a template, a video) shows
a hover card with what it is.

Studio's actions only write Studio entities, so they run without asking for
approval.
