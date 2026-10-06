# Design parity

Each screen of the app next to the prototype state it was built from. The
app was captured with the seeded stack (`bun run capture -- --stack --all`),
the prototype was rendered in the same Chromium at the same size, and the two
images were read side by side at 1440×900. Text positions, sizes, colours,
paddings and radii were also measured in both pages and diffed.

- **match** — frame, spacing, type, colours and copy are the same; what is on
  screen differs only by data (seeded names, counts, hashes, avatar hues).
- **differs: …** — something visible is not the same; the reason follows.
- **not compared** — the prototype has no such state, or the state could not
  be captured. Nothing is claimed for these.

The prototype says "container" for the thing a person creates per task; the
app says **project**. That difference in wording is deliberate, applies to
every row and is not repeated in them. The Reference column keeps the
prototype's word, and capture targets keep their `container-…` names.

At 390×844 every target was captured and checked for horizontal overflow and
for controls that cannot be reached. Only the workspace canvas and the
project draft were also read next to the prototype at that size: the
prototype does not adapt to a phone (its header overflows), so the app keeps
its own small-window layout there.

## Home, auth and setup

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Home | `yard-home` | `home` | differs: the copy is rewritten, there is no Pricing link, the second button is Sign in, and the frame holds a drawn canvas scene instead of the striped placeholder (see Deliberate differences). Layout, type and spacing match |
| Sign in | `yard-auth`, sign-in | `signin` | differs: email and password fields instead of GitHub / Google / emailed link (deliberate). Column, title, field and button sizes match |
| Sign up | none | `signup` | not compared |
| Verify email | none | `verify` | not compared |
| Accept invite | none | `invite` | not compared |
| Setup 1 · Organization | `yard-auth`, step 1 | `setup` | differs in copy only: the description names runners instead of global context and step 4 is called Models (deliberate). Step list, card, fields and footer match |
| Setup 2 · GitHub | `yard-auth`, step 2 | `setup-github` | differs: the shot is taken by someone whose GitHub is not connected, so it shows the install and connect rows and "Skip for now"; the repository checklist of the design was not captured. Step list, card and footer match |
| Setup 3 · Storage & history | `yard-auth`, step 3 | `setup-storage` | differs: a retention select and a hint replace the bucket field (the bucket is configured in Settings → Storage). Cards, fields and footer match |
| Setup 4 · Models | `yard-auth`, step 4 | `setup-models` | differs: agent sign-in cards instead of the model radio list and integrations (deliberate) |
| Setup 5 · Invite team | `yard-auth`, step 5 | `setup-invite` | differs: a role select beside the field, Remove on each row and a "Copy invite link" row are added. Field, rows and footer match |

## Organization

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Workspaces | `yard-org`, Workspaces | `org-workspaces` | differs: the Yard mark before the organization switcher, and an ARCHIVED section (caps label and card rows) under the grid. Header and cards match |
| Organization menu | `yard-org`, switcher open | `org-menu` | match (icon chevron and check, as in the workspace header switchers) |
| New workspace dialog | `yard-org`, dialog | `org-workspaces-new` | match |
| Runners | `yard-org`, Runners | `org-runners` | differs: a Remove action at the end of each org runner row. Rows match |
| Register runner dialog | none | `org-runners-register` | not compared |
| Settings · General | `yard-org`, Settings → General | `org-settings-general` | differs: an Edit button beside each value and a Danger zone for owners. Rows match |
| Delete organization dialog | none | `org-settings-delete` | not compared |
| Settings · Members | `yard-org`, Settings → Members | `org-settings-members` | differs: the role is a select with Remove / Leave beside it, and invite sections follow the list. Row shape and type match |
| Settings · Repositories | `yard-org`, Settings → Repositories | `settings-repositories`, `settings-repositories-unconnected` | differs: GitHub installation, account and add-repository sections around the list; read by measurement only, not as a full side-by-side |
| Settings · Models | `yard-org`, Settings → Models | `settings-models` | differs: a default-model row, then one card per agent with its models and the person's sign-in state (deliberate) |
| Settings · Storage & git | `yard-org`, Settings → Storage & git | `org-settings-storage` | differs: a "Yard managed" provider, credential fields per provider, Save / Test connection, and an editable history remote. Panel, provider buttons and retention row match |
| Account, agent sign-in | none | `account`, `account-connections`, `account-agent-login` | not compared |

## Workspace frame and canvas

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Frame: header, sidebars, footer | `yard-workspace`, default | `workspace`, `workspace-canvas` | differs: a notifications bell in the header and zoom buttons beside Select / Hand; the header has no `[` / `]` buttons (see the next row); the left sidebar starts with a row for its hide button. The header starts with the Yard mark (to the organization's workspaces) and its organization and workspace crumbs are menu buttons with a chevron (next row); a project row in the sidebar shows the agent's task list as a filled bar with "3/5 · 60%" and the task it is on where the reference has the three stage segments (those stay until there is a list or criteria to count); the footer adds the ping times ("API 24 ms · runner 31 ms") before the storage line. Everything else matches |
| Header switchers | none (the reference has plain crumbs) | `workspace-nav-workspaces`, `workspace-nav-orgs` | added: the organization crumb lists the person's organizations (the open one checked, "Organization settings" for an admin); the workspace crumb lists the organization's workspaces with a runner dot and a "working" marker, a search field past eight, "New workspace…" and "All workspaces". On a phone both crumbs stay, cut short, and the menu is clamped to the window |
| Account menu, settings row and command palette | `yard-workspace`, ⚙ in the header | `workspace-account-menu`, `workspace-settings`, `workspace-palette`, `workspace-palette-search` | differs on purpose: the header's ⚙ is gone; the workspace settings open from a "Settings" row at the foot of the left sidebar and from the account menu, which hangs from the person's avatar at the end of the header (name and email, then Workspace / Organization / Account settings, Runners, Hosters, Sign out). ⌘K / Ctrl+K opens a 600px command palette near the top (the full width less 12px on a phone) over projects, canvas blocks, settings pages and quick actions; none of these is in the reference and they are built from the menu and dialog tokens |
| Project row quick actions | none | `workspace-sidebar-row-actions` | added: on hover or focus (always on touch) a row shows Stop agent while it runs, Work / Resume when that is next, Close, and ⋯. Close asks once; the others act at once |
| Hiding and showing the sidebars | `yard-workspace`, `[` and `]` in the header | `workspace-sidebar-left`, `workspace-sidebar-right`, `workspace-sidebars-hidden`, `workspace-files-sidebars-hidden`, `workspace-git-sidebars-hidden`, `container-sidebars-hidden`, `container-files-sidebars-hidden` | differs on purpose: each sidebar is hidden from a panel icon in its own top row (left: above the workspace row; chat: in its header). Hidden, the same icon sits at the top corner of the view on that side, and the view's top row (canvas controls, the Files / Git bar, the project toolbar) keeps that corner free. "Show chat" carries a dot while the agent works "Show sidebar" also carries the number of open projects on its corner, tinted while an agent runs or waits |
| Selected note, action bar | `yard-workspace`, note selected | `workspace-canvas-selected` | match |
| Linking a block into a project | `yard-workspace`, container selected (a project frame with link lines) | `workspace-link-menu`, `workspace-link-badge` | differs on purpose: a project has no frame on the workspace canvas (the sidebar lists projects), so there are no link lines either. A block goes into a project from "Link to project ▾" in its action bar, or by dropping it on the project's row in the sidebar (the row lights up, a line on the canvas says "Release to link it into …"); its `IN N PROJECTS` badge is a button that lists those projects with "Unlink from …". The badge sits inside the top-right corner, clear of the resize grip, where the reference hangs it over the corner |
| Taking a project's block into the workspace | none | `project-take-into-workspace` | added: on a project's own canvas a block made there has "Take into workspace" in its action bar (a project's canvas has no selection bar); a confirm says it is copied (a group with what is inside it) and that the project keeps its own |
| Blocks: note, link, group, repo, file, chat log | `yard-workspace`, default | `workspace-canvas` | differs: the file block shows eight highlighted lines and a line range; the repo block wraps its counts the same way; the reference's `CONTEXT` block is badged `GROUP` (the product's word for it), its name can be changed by a double-click, and a group inside it is one tile. There is no project block: the reference's frame is not drawn (see "Linking a block into a project"). The repo block's meta line reads "main · read-only here; edit it in a project" with the branch as a small dropdown (next row). Other blocks match |
| Repo block · branch | none (the reference shows the branch as text) | `workspace-repo-branch` | added: the branch is a dropdown listing the repository's branches (the one checked out first and marked, a search field from nine branches up); choosing one shows "checking out …" on the block until the runner is done. Disabled, as plain text, while the canvas is read-only or the runner is offline. `BranchPicker` and the block's states are on `/design-system` |
| Grouping a selection | none (not in the reference) | `workspace-group-new`, `workspace-group-nest-warning` | added: Ctrl/Cmd+G (and "Group" in the selection bar from two blocks up) puts the selection in a new group whose name is typed at once; a selection that holds groups gets a "Nest anyway" warning first. Dragging a tile out of a group asks before it leaves |
| Image block | `yard-workspace`, default | none | not compared: the seed has no image and a capture step cannot upload one. The block is on `/design-system` |
| Repository menu | `yard-workspace`, Repo pressed | `workspace-repo-menu`, `workspace-repo-menu-create` | differs on purpose: the reference drops an "Add a repository" setup block on the canvas; the app opens a searchable menu from the Repo button (rows with visibility, description, default branch and an "On canvas" mark, plus "Create repository") and places the real repo block. Setup blocks of kind `repo` in older documents still render, and a pick on one turns it into the repo block at once (a failure stays on the placeholder as a red line) |
| Group tool | `yard-workspace`, Context pressed | `workspace-group-tool` | differs on purpose: the reference drops a setup block offering contexts of other workspaces and a name field. Groups are only groupings of blocks on one canvas, so the tool (and Ctrl/Cmd+G with nothing selected) makes an empty group in a free place with its name being typed; nothing is offered from elsewhere. A group placeholder in an older document shows as an empty group |
| Expand · note | `yard-workspace`, Expand on a note | `workspace-canvas-expand` | differs: while editing, an empty line to type on sits between the text and the + Text / Heading / List / To-do buttons. Header, page width, type and list marks match |
| Expand · image | `yard-workspace`, Expand on an image | none | not compared (no image in the seed) |
| Expand · file | `yard-workspace`, Expand on a file | `workspace-expand-file` | differs: a file block opens the repository explorer on its lines instead of a plain code page |
| Expand · repository | `yard-workspace`, Explore & extract files | `workspace-repo-explorer` | differs: a filter field over a nested tree (folders open and close), syntax colours, and "Extract these lines" when lines are picked. Columns, rows, composer and highlight cards match |
| Create spec dialog | `yard-workspace`, Create spec → | `workspace-create-spec`, `workspace-create-spec-canvas` | differs: an agent picker in the footer and a `new worktree` / `read-only` switch on a ticked repository. With nothing selected the bar reads "PINNED · N BLOCKS", or "NO SELECTION" as in the reference when nothing is pinned (the button stays on), and the dialog starts from the pinned blocks alone ("CONTEXT · PINNED ONLY"). A second, outlined **Work →** button beside it opens the dialog on "Start right away" (a "Spec first / Start right away" switch under the instructions; title and button follow it). Everything else matches |
| Share dialog | `yard-workspace`, Share | `workspace-share` | differs: a role select between the field and Invite; the field takes an email address only |
| Workspace settings dialog | `yard-workspace`, ⚙ | `workspace-settings`, `workspace-settings-runner`, `workspace-settings-resources`, `workspace-settings-processes`, `workspace-settings-projects`, `workspace-settings-closed`, `workspace-settings-access` | differs (deliberate): the reference is one 520px form; this is an 880×620 dialog with a tab rail (the whole window with a tab strip on a phone). General and Runner hold the reference's fields with the same rows, toggles and danger row; Resources, Processes, Projects and Access are not in the reference and are built from the same tokens (`design-system-settings`) |
| Confirm dialog | `yard-workspace`, Delete… on a container | `workspace-confirm-delete` | match |
| Toast | `yard-workspace`, Copy link | `workspace-toast` | differs: a small × to dismiss |
| History popover | `yard-workspace`, hash pressed | `workspace-history` | differs: a relative time on each row |
| Save popover | `yard-workspace`, unsaved chip pressed | `workspace-save` | match |
| Terminal panel | `yard-workspace`, Terminal | `workspace-terminal`, `workspace-terminal-menu` | differs: a real terminal (its own prompt and cursor) instead of the canned lines. A right-click menu (Copy, Paste, Select all, Clear) and a "Copied" note in the corner are added. Panel, tabs and footer match |
| Git panel | `yard-workspace`, Git | `workspace-git-panel` | match |
| Chat · empty | `yard-workspace`, default | `workspace` | match |
| Chat · messages | `yard-workspace`, after Send | `workspace-chat` | differs: the agent's tool steps fold into a "N steps" line, and an attach button sits beside the model pill |
| Chat · file names | none | `workspace-chat-file-link` | not compared: a file name in a reply (inline code, a relative link, a bare `spec.md`) and a step that read or changed a file are links into Files when the file exists; other code stays code |
| Chat · streaming, question, error | none | `workspace-chat-streaming`, `workspace-chat-questions`, `workspace-chat-error` | not compared |
| Notifications menu | none | `workspace-notifications` | not compared. A "Clear" link beside "Mark all as read" empties the list |
| Workspace files and git pages | none | `workspace-files`, `workspace-git` | not compared |
| Runner offline banner | none | none | not compared: no workspace on an offline runner can be seeded for the capture. The banner is on `/design-system`. On the canvas (the workspace's and a project's) a red pill with a spinner, "Runner offline · read-only", sits top centre (under the controls where they take the whole edge) while the runner is offline or the connection lags, in place of the status chip; its tooltip says what is on screen meanwhile, and the pointer is `not-allowed` over the canvas and its blocks. `CanvasOfflinePill` is on `/design-system`; position, wording, colour and cursor are checked in `e2e/groups.test.ts` |

## Project

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Toolbar | `yard-workspace`, container open | `container-draft` | differs: no Terminal button (the footer's Terminal opens the open project's shell); ← Workspace only while the left sidebar is hidden (its workspace row goes there); a ⋯ menu at the end (chat log to canvas, take files, Take a screenshot…, Close project, Delete project…) |
| Project canvas | `yard-workspace`, container open | `container-draft` | differs: it is a full canvas with the linked blocks themselves, its tools, zoom and Select / Hand, where the design shows 246px `KIND · LINKED` cards under a caption. See the note below |
| Local edit, Sync bar | `yard-workspace`, a card edited | `container-local-edit` | differs: the amber `LOCAL EDIT` tag sits on the block's corner and the bar sits above the tools; colours, type and buttons match |
| Spec pane · creating | `yard-workspace`, right after Create container | none | not compared: the scripted agent drafts the spec too fast to capture |
| Spec pane · draft | `yard-workspace`, spec drafted | `container-draft` | differs: the bar reads "the project agent plans and implements spec.md in N worktree(s)" (the spec is not locked, deliberate). Document type and spacing match |
| Spec pane · working | `yard-workspace`, Start working → | `container-working` | match |
| Spec pane · done | `yard-workspace`, all steps finished | `container-done` | differs: the bar is two rows, a sentence that names the next step over the buttons (Push changes, Open PRs →, Close project, ⋯), and a button that cannot be pressed says why in a line under them; a "Continue working" link under the bar. The prototype's "Delete container" is "Delete project…" in the ⋯ menu: closing is the normal end |
| Spec pane · done, no repository | none | `project-done-no-repo` | not compared: the prototype always has a worktree. The bar says there is nothing to push and offers Take files into the workspace… and Close project |
| Take files into the workspace | none | `project-take-files` | not compared |
| Close project dialog | none | `project-close-dialog` | not compared |
| Closed projects in the sidebar | none | `workspace-closed-section`, `workspace-closed-section-mobile` | not compared: a folded "Closed · N" section under the projects, each row with Reopen and Delete forever |
| A closed project's address | none | `project-closed`, `project-closed-mobile` | not compared |
| Spec pane · PRs open, merged | `yard-workspace`, Open PRs →, Merge PRs | none | not compared |
| Files tab | `yard-workspace`, Files | `container-files` | differs: a code editor with line numbers and a Save button instead of the textarea (deliberate), and a select for which files to show |
| Git tab | `yard-workspace`, Git | `container-git`, `container-git-done` | differs: the card header matches; under it a commit list sits beside per-file diffs where the design has commit lines over one diff |
| Project terminal | `yard-workspace`, Terminal in a container | `container-terminal` | differs: a real terminal, as above |
| Screenshot popover | none | `container-screenshot` | not compared |
| `/design-system` | none | `design-system*` | not compared |

### The project canvas

The largest difference left. The prototype draws a project's linked blocks
as small cards with an editable title and two lines of text. The app opens a
real canvas there: the linked blocks are copies that can be edited in full,
new blocks can be added, and the same tools, zoom and cursor modes as the
workspace canvas are on screen. Turning it into the design's cards would
remove editing that people use, so it was left as built and is recorded here
for a product decision.

## Deliberate differences

The differences the build chose on purpose (the word "project", sign-in
method, project paths, models and agents, rich-text notes, the code editor,
the unlocked spec, the rewritten home and auth copy, no integrations step)
are listed with their reasons in
[coding-notes.md](coding-notes.md#deliberate-differences). They are not
repeated here; the rows above point at them with "(deliberate)".
