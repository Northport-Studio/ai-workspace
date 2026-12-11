---
title: Studio
slug: features/studio
description: Turn what your agents build into videos, clips and posts. Agents flag what's worth showing, and the Studio keeps the footage, voice lines and templates.
section: How-to
group: Work together
order: 19
updated: 2026-12-10
covers:
  - mods/studio/**
  - apps/web/src/lib/studio/**
---

The **Studio** is where a workspace makes content about what it builds:
devlogs, shorts, trailers and posts. Open it from **Studio** in the sidebar.
The number beside it counts what agents have flagged as worth showing that
you haven't looked at yet.

The page has five tabs.

## Pipeline

**Worth showing** lists what agents flagged as they finished work. Each item
has a short pitch, the clip they captured and the build it came from. Choose
**Start a video** to make a draft from it, or **Dismiss**.

**In the works** lists the videos that aren't published yet, with how many
of their outputs need a look.

**Showcase** (top right of the tab) sets how much agents flag, for the whole
organization:

- **Off**: agents don't flag anything.
- **Notable only**: new features and visible changes.
- **Everything**: anything an agent finishes.

Three switches go with it: draft a devlog when a tag is pushed to one of the
workspace's repositories (one draft per tag), capture a clip with what's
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
and how it was captured. When a tag is pushed to one of the workspace's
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
The Studio agent follows it. **✦ Fill with AI** drafts one for you to edit.

## Working with the Studio agent

What you ask in the Studio's chat starts a Studio project: its agent is the
Studio agent, reads what your projects made and Worth showing, and keeps what
it makes (a devlog's script, a trailer plan) in `studio/` as a video, not
only as text in the chat.

**Ask Studio agent** opens the chat with the Studio in view. **✦
Suggestions** (closed until you open it) offers next steps that fit what the
Studio holds, such as cutting a short from new items or re-capturing
outdated clips. A suggestion goes into the chat's message box for you to
edit and send.

In a project's chat, type **@** and pick from the **Studio** group to use a
clip, a voice line or a template. It's linked, not copied, and the project's
**Uses from Studio** tab lists it.

Studio's actions only write Studio entities, so they run without asking for
approval.
