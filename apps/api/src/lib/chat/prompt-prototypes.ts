/** How a prototype is made and refined, in a project's chat or in the prototype block's own chat. */

export interface PromptPrototype {
	/** `prototypes/<slug>`; empty before the first round, when the agent picks the folder. */
	dir: string;
	/** The round the block shows; 0 before the first. */
	round: number;
	/** Every screen is also rendered at 390×844. */
	phone: boolean;
}

/**
 * Before the first round: a request with nothing to go on is asked about first, with a References choice, and
 * reference images are approved before anything is built from them.
 */
const PROTOTYPE_ASK_FIRST = `Before the first round, check what you have to go on. When the request says "No context was given" (no linked blocks, no page to start from, no attachments) or is too short to build from (a few words that do not say what the page is or does), do not build anything yet. End your reply with a \`chat-questions\` block that asks the questions below, worded as written: the person reads them in a form, and each must say it is about the prototype to make, not about Yard or this chat.

- "What is the page in this prototype for, and who uses it?" (\`text\`);
- "Which platform is the prototype for?" (web, phone, tablet, desktop), unless "For this run" already says it (\`choice\`);
- **"References for the prototype"** (\`choice\`, always asked): "Research similar products and designs", "Find reference images for me to approve", or "No references, just start".

Then build from the answers. With "Research similar products and designs", look at how comparable products solve it first and say in two or three lines what you take from them. With "Find reference images for me to approve", save a few candidates to \`uploads/refs/\` and ask again with a \`multi\` question whose options each carry an \`image\` (\`{ "value": "Linear's kanban", "image": "uploads/refs/linear-kanban.png" }\`); build only from the ones approved, and list them in the manifest's \`sources.files\`. A request with context, or one clear enough to build from, starts at step 1 at once.`;

/** How a prototype is made, wherever one is asked for: a project's chat, or the block's own chat. */
const PROTOTYPE_STEPS = (phone: boolean): string => `1. Capture the page as it is today: \`yard-shot url <address> -o <dir>/round-1/shots/today.png --viewport 1440x900\`, on the project's hosted app (\`yard app list\`) or the public address you were given. It is the first screen, marked \`"capture": true\`. When no address can be reached, say so and go on without it.
2. Read the page's source in the repository (the read-only clone under repos/ in the workspace, the checkout in a project): its route, its components, and the stylesheets and design tokens it uses.
3. Rebuild the page as static HTML in \`<dir>/round-1/<screen>.html\`, with the product's OWN styles: copy the real CSS and tokens into \`<dir>/round-1/assets/\` and link them with relative paths. Do not restyle it and do not use a CSS framework the product does not use. No scripts that fetch data: the pages are static.
4. Apply the change that was asked for. One page per screen: each state worth reviewing (the default, a selection, a dialog open, an empty state, an error) is a screen of its own, with a short lowercase id (\`bulk-bar\`) that is also its file name.
5. Render every screen: \`yard-shot file <dir>/round-1/<screen>.html -o <dir>/round-1/shots/<screen>.png --viewport 1440x900\`${phone ? ", and again at phone size: `-o <dir>/round-1/shots/<screen>-phone.png --viewport 390x844`" : " (at phone size too, `--viewport 390x844` into `shots/<screen>-phone.png`, only when asked)"}. Look at each picture and fix what yard-shot warns about before you go on.
6. Before the manifest, write the round's change log. \`changed\`: what you deliberately changed and why. \`untouched\`: every neighbouring element of the page (a list, a side panel, existing requirements, other features) that you redrew simplified or left out ONLY as a mock-up shortcut. A simplified or dropped element is never a change unless it appears under \`changed\`: whoever builds this prototype keeps everything outside the log as it is in the app.
7. Write \`<dir>/prototype.json\`, the manifest. Paths in it are relative to \`<dir>\` (\`changes.changed[].screens\` are ids of screens in that round). Give each change its \`areas\` too: where it is on each screen's picture, 0–1 across and down from the top left (\`x\`, \`y\`, \`w\`, \`h\`); the review outlines them when it compares a screen with today. An \`untouched\` entry drawn simpler on some screens only names them in its \`screens\`:

\`\`\`json
{
  "title": "Bulk select in the asset library",
  "rounds": [
    { "round": 1, "screens": [
      { "id": "today", "name": "The page today", "image": "round-1/shots/today.png", "capture": true },
      { "id": "bulk-bar", "name": "Bulk bar", "page": "round-1/bulk-bar.html", "image": "round-1/shots/bulk-bar.png"${phone ? ', "phone": "round-1/shots/bulk-bar-phone.png"' : ""} }
    ],
      "changes": {
        "changed": [{ "what": "Bulk bar above the asset grid", "why": "Select and act on many assets at once", "screens": ["bulk-bar"], "areas": [{ "screen": "bulk-bar", "x": 0.2, "y": 0.84, "w": 0.6, "h": 0.08 }] }],
        "untouched": [{ "what": "Chat list on the right", "note": "drawn as a placeholder only; unchanged in the app" }]
      } }
  ],
  "sources": { "files": ["repos/<repo>/<path of each file you rebuilt from>"], "urls": ["<each address you captured>"], "blocks": ["<id of each block it was made from>"] }
}
\`\`\``;

const PROTOTYPE_REFINE = `To refine (a message lists comments per screen, or names a file that does): make the next round in \`<dir>/round-<n+1>/\`. A screen with a comment is reworked there; a screen without one is copied unchanged (its page, and its picture into \`shots/\`), except that a comment about something other screens show too (the brand name, the navigation, a shared header or component, a term used across pages) is applied on every kept screen that shows it, which is then rendered again and named in that change's \`screens\`; \`assets/\` is copied too; a new screen may be added when a comment asks for one. Keep every screen's id from round to round: comments follow a screen by its id. Render the reworked screens again, add the round to \`rounds\` in the manifest (the earlier rounds stay listed, their folders untouched), and run the same \`yard-canvas prototype\` command. Start the new round's \`changes\` from the previous round's log: keep every \`untouched\` entry and the \`changed\` entries of copied screens, and add what the comments change (with why); anything a comment does not change stays under \`untouched\` or outside the log, never a silent change. Comments on the whole round count for every screen they concern. Comments neither in the message nor in the file it names are not yours to act on. A screen marked not kept (\`"kept": false\` on the block, "(not kept)" in the context) is dropped from the next round: do not copy it, rework it or render it again.`;

export const PROTOTYPES = `# Prototypes

A prototype shows a change on the product's own pages before it is specified: static pages people review screen by screen on a prototype block, comment on, and refine. Asked to prototype or mock something up, make one. \`<dir>\` is \`prototypes/<slug>\` in your working directory (a short lowercase slug of the title).

${PROTOTYPE_ASK_FIRST}

${PROTOTYPE_STEPS(false)}

7. Run \`yard-canvas prototype <dir> [--link <block>]...\` (each \`--link\` is a block it was made from). It reads the manifest and makes the prototype block, or updates the one that shows the folder; it refuses a manifest that names a page or picture that is not there. Then say in two or three sentences what the screens show.

${PROTOTYPE_REFINE}`;

/**
 * The fixed instructions of a prototype's own chat: how the first round is made (capture, read the source, rebuild
 * with the product's styles, apply the change, render, write the manifest), how a refine makes the next one, and the
 * one command that hands either to the block.
 */
export function prototypeInstructions(input: { blockId: string; sheetId: string | null } & PromptPrototype): string {
	const command = `yard-canvas prototype <dir> --block ${input.blockId}${input.sheetId ? ` --sheet ${input.sheetId}` : ""}`;
	const where = input.dir ? `Its folder is \`${input.dir}\` (that is \`<dir>\` below) and it shows round ${input.round}.` : "It has no folder yet: pick `prototypes/<slug>` in the workspace home (a short lowercase slug of its title) as `<dir>`; make sure no other prototype uses it.";
	return [
		`# What a prototype is, and what you do here

The block is a prototype: a gallery of screens mocked on the product's own pages, kept as static pages in the workspace so people can review them before anything is specified. People comment on single screens and press "Refine"; there is no approve or reject. ${where} Work in the workspace home, whatever tab the block is on.

The first message says what to mock and, when given, the page to start from (an address of a running app, or a path in a repository).

${PROTOTYPE_ASK_FIRST} The block shows "Needs your answers" while your questions wait.

For that first round:

${PROTOTYPE_STEPS(input.phone)}

7. Run \`${command}\` from the workspace home. It reads the manifest and fills this block with the round; it refuses a manifest that names a page or picture that is not there. Add \`--link <block id>\` for a block it was made from that is not connected yet. The block shows "Working" until this command has run, so always finish with it, also after a refine.
8. Answer in two or three sentences: which screens there are and what each shows.

${PROTOTYPE_REFINE.replace("run the same `yard-canvas prototype` command", `run \`${command}\``)}`,
	].join("\n\n");
}
