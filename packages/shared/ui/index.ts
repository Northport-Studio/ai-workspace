// Every component exported here must have an entry on /design-system
// (`bun run check:catalog`). Groups are split so they can grow independently.
export * from "./primitives.ts";
export * from "./controls.ts";
export * from "./app.ts";
export * from "./canvas.ts";
export * from "./container.ts";
export * from "./files.ts";
export * from "./settings.ts";
export * from "./conflicts.ts";
export * from "./comments.ts";
export * from "./links.ts";
export * from "./monitors.ts";
export * from "./sizing.ts";
export * from "./status.ts";
export * from "./dnd.ts";
export * from "./resource.ts";
export * from "./draft.ts";
export * from "./board.ts";
export * from "./view.ts";
export { collapse, flip, reducedMotion, scrollBehavior, COLLAPSE_MS } from "./motion.ts";
export * from "./actions.ts";
// Pane's component sections (F16–F23): one entry file per catalog section.
export * from "./feedback.ts";
export * from "./inputs.ts";
export * from "./menus.ts";
export * from "./collections.ts";
export * from "./navigation.ts";
export * from "./objects.ts";
// F22–F29: layout sheets, data (Kanban) and rich (editor chrome, canvas ground, viewers).
export * from "./layout.ts";
export * from "./data.ts";
export * from "./rich.ts";
// F27: code (diffs, conflicts, git).
export * from "./diff.ts";
export * from "./git.ts";
// W36: Chat's parts.
export * from "./chat.ts";
// W41, W45: the Runs app's parts.
export * from "./runs.ts";
// W22: the Projects table of Items.
export * from "./items.ts";
// W39: the Ask panel and its "Looking at" chips.
export * from "./ask.ts";
// W31–W33: the Inbox's parts.
export * from "./inbox.ts";
