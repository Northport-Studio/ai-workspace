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

At 390×844 every target was captured and checked for horizontal overflow and
for controls that cannot be reached. Only the workspace canvas and the
container draft were also read next to the prototype at that size: the
prototype does not adapt to a phone (its header overflows), so the app keeps
its own small-window layout there.

## Home, auth and setup

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Home | `horus-home` | `home` | differs: the copy is rewritten, there is no Pricing link, the second button is Sign in, and the frame holds a drawn canvas scene instead of the striped placeholder (see Deliberate differences). Layout, type and spacing match |
| Sign in | `horus-auth`, sign-in | `signin` | differs: email and password fields instead of GitHub / Google / emailed link (deliberate). Column, title, field and button sizes match |
| Sign up | none | `signup` | not compared |
| Verify email | none | `verify` | not compared |
| Accept invite | none | `invite` | not compared |
| Setup 1 · Organization | `horus-auth`, step 1 | `setup` | differs in copy only: the description names runners instead of global context and step 4 is called Models (deliberate). Step list, card, fields and footer match |
| Setup 2 · GitHub | `horus-auth`, step 2 | `setup-github` | differs: the shot is taken by someone whose GitHub is not connected, so it shows the install and connect rows and "Skip for now"; the repository checklist of the design was not captured. Step list, card and footer match |
| Setup 3 · Storage & history | `horus-auth`, step 3 | `setup-storage` | differs: a retention select and a hint replace the bucket field (the bucket is configured in Settings → Storage). Cards, fields and footer match |
| Setup 4 · Models | `horus-auth`, step 4 | `setup-models` | differs: agent sign-in cards instead of the model radio list and integrations (deliberate) |
| Setup 5 · Invite team | `horus-auth`, step 5 | `setup-invite` | differs: a role select beside the field, Remove on each row and a "Copy invite link" row are added. Field, rows and footer match |

## Organization

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Workspaces | `horus-org`, Workspaces | `org-workspaces` | differs: an ARCHIVED toggle under the grid. Sidebar, header and cards match |
| Organization menu | `horus-org`, switcher open | `org-menu` | match |
| New workspace dialog | `horus-org`, dialog | `org-workspaces-new` | match |
| Runners | `horus-org`, Runners | `org-runners` | differs: a Remove action at the end of each org runner row. Rows match |
| Register runner dialog | none | `org-runners-register` | not compared |
| Settings · General | `horus-org`, Settings → General | `org-settings-general` | differs: an Edit button beside each value and a Danger zone for owners. Rows match |
| Delete organization dialog | none | `org-settings-delete` | not compared |
| Settings · Members | `horus-org`, Settings → Members | `org-settings-members` | differs: the role is a select with Remove / Leave beside it, and invite sections follow the list. Row shape and type match |
| Settings · Repositories | `horus-org`, Settings → Repositories | `settings-repositories`, `settings-repositories-unconnected` | differs: GitHub installation, account and add-repository sections around the list; read by measurement only, not as a full side-by-side |
| Settings · Models | `horus-org`, Settings → Models | `settings-models` | differs: a default-model row, then one card per agent with its models and the person's sign-in state (deliberate) |
| Settings · Storage & git | `horus-org`, Settings → Storage & git | `org-settings-storage` | differs: a "Horus managed" provider, credential fields per provider, Save / Test connection, and an editable history remote. Panel, provider buttons and retention row match |
| Account, agent sign-in | none | `account`, `account-connections`, `account-agent-login` | not compared |

## Workspace frame and canvas

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Frame: header, sidebars, footer | `horus-workspace`, default | `workspace`, `workspace-canvas` | differs: a notifications bell in the header and zoom buttons beside Select / Hand. Everything else matches |
| Selected note, action bar | `horus-workspace`, note selected | `workspace-canvas-selected` | match |
| Selected container, link lines | `horus-workspace`, container selected | `workspace-container-selected` | differs: corner grips on the selected container (it can be resized). Action bar, frame, lines and stage tracker match |
| Blocks: note, link, context, repo, file, container, chat log | `horus-workspace`, default | `workspace-canvas` | differs: the file block shows eight highlighted lines and a line range; the repo block wraps its counts the same way. Other blocks match |
| Image block | `horus-workspace`, default | none | not compared: the seed has no image and a capture step cannot upload one. The block is on `/design-system` |
| Setup block · repository | `horus-workspace`, Repo pressed | `workspace-setup-repo` | match |
| Setup block · context | `horus-workspace`, Context pressed | `workspace-setup-context` | differs: no reusable contexts are seeded, so the empty line shows instead of option rows |
| Expand · note | `horus-workspace`, Expand on a note | `workspace-canvas-expand` | differs: while editing, an empty line to type on sits between the text and the + Text / Heading / List / To-do buttons. Header, page width, type and list marks match |
| Expand · image | `horus-workspace`, Expand on an image | none | not compared (no image in the seed) |
| Expand · file | `horus-workspace`, Expand on a file | `workspace-expand-file` | differs: a file block opens the repository explorer on its lines instead of a plain code page |
| Expand · repository | `horus-workspace`, Explore & extract files | `workspace-repo-explorer` | differs: a filter field over a nested tree (folders open and close), syntax colours, and "Extract these lines" when lines are picked. Columns, rows, composer and highlight cards match |
| Create spec dialog | `horus-workspace`, Create spec → | `workspace-create-spec` | differs: an agent picker in the footer and a `new worktree` / `read-only` switch on a ticked repository. Everything else matches |
| Share dialog | `horus-workspace`, Share | `workspace-share` | differs: a role select between the field and Invite; the field takes an email address only |
| Workspace settings dialog | `horus-workspace`, ⚙ | `workspace-settings` | match |
| Confirm dialog | `horus-workspace`, Delete… on a container | `workspace-confirm-delete` | match |
| Toast | `horus-workspace`, Copy link | `workspace-toast` | differs: a small × to dismiss |
| History popover | `horus-workspace`, hash pressed | `workspace-history` | differs: a relative time on each row |
| Save popover | `horus-workspace`, unsaved chip pressed | `workspace-save` | match |
| Terminal panel | `horus-workspace`, Terminal | `workspace-terminal` | differs: a real terminal (its own prompt and cursor) instead of the canned lines. Panel, tabs and footer match |
| Git panel | `horus-workspace`, Git | `workspace-git-panel` | match |
| Chat · empty | `horus-workspace`, default | `workspace` | match |
| Chat · messages | `horus-workspace`, after Send | `workspace-chat` | differs: the agent's tool steps fold into a "N steps" line, and an attach button sits beside the model pill |
| Chat · streaming, question, error | none | `workspace-chat-streaming`, `workspace-chat-questions`, `workspace-chat-error` | not compared |
| Notifications menu | none | `workspace-notifications` | not compared |
| Workspace files and git pages | none | `workspace-files`, `workspace-git` | not compared |
| Runner offline banner | none | none | not compared: no workspace on an offline runner can be seeded. The banner is on `/design-system` |

## Container

| Screen / state | Reference | Target | Status |
| --- | --- | --- | --- |
| Toolbar | `horus-workspace`, container open | `container-draft` | differs: a Screenshot button before Terminal |
| Container canvas | `horus-workspace`, container open | `container-draft` | differs: it is a full canvas with the linked blocks themselves, its tools, zoom and Select / Hand, where the design shows 246px `KIND · LINKED` cards under a caption. See the note below |
| Local edit, Sync bar | `horus-workspace`, a card edited | `container-local-edit` | differs: the amber `LOCAL EDIT` tag sits on the block's corner and the bar sits above the tools; colours, type and buttons match |
| Spec pane · creating | `horus-workspace`, right after Create container | none | not compared: the scripted agent drafts the spec too fast to capture |
| Spec pane · draft | `horus-workspace`, spec drafted | `container-draft` | differs: the bar reads "the container agent plans and implements spec.md in N worktree(s)" (the spec is not locked, deliberate). Document type and spacing match |
| Spec pane · working | `horus-workspace`, Start working → | `container-working` | match |
| Spec pane · done | `horus-workspace`, all steps finished | `container-done` | differs: a "Continue working" link under the bar; Open PRs → is disabled until a branch is pushed |
| Spec pane · PRs open, merged | `horus-workspace`, Open PRs →, Merge PRs | none | not compared |
| Files tab | `horus-workspace`, Files | `container-files` | differs: a code editor with line numbers and a Save button instead of the textarea (deliberate), and a select for which files to show |
| Git tab | `horus-workspace`, Git | `container-git`, `container-git-done` | differs: the card header matches; under it a commit list sits beside per-file diffs where the design has commit lines over one diff |
| Container terminal | `horus-workspace`, Terminal in a container | `container-terminal` | differs: a real terminal, as above |
| Screenshot popover | none | `container-screenshot` | not compared |
| `/design-system` | none | `design-system*` | not compared |

### The container canvas

The largest difference left. The prototype draws a container's linked blocks
as small cards with an editable title and two lines of text. The app opens a
real canvas there: the linked blocks are copies that can be edited in full,
new blocks can be added, and the same tools, zoom and cursor modes as the
workspace canvas are on screen. Turning it into the design's cards would
remove editing that people use, so it was left as built and is recorded here
for a product decision.

## Deliberate differences

The differences the build chose on purpose (sign-in method, container paths,
models and agents, rich-text notes, the code editor, the unlocked spec, the
rewritten home and auth copy, no integrations step) are listed with their
reasons in [coding-notes.md](coding-notes.md#deliberate-differences). They
are not repeated here; the rows above point at them with "(deliberate)".
