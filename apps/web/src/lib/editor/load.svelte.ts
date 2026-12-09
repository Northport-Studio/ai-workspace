// The rich editor (Tiptap, ProseMirror's view, menus and node views) is its own chunk, loaded the first time a
// note, spec or doc is shown, so the workspace route draws without it. The doc model it edits (`@yard/shared/doc`:
// schema, Markdown, Yjs) stays with the app state that reads and writes it.

import type RichEditor from "./RichEditor.svelte";

let loaded = $state<typeof RichEditor | null>(null); // ui-state: the editor component once its chunk has loaded
let pending: Promise<typeof RichEditor> | null = null;

/** Starts loading the editor (once) and resolves with it. */
export function loadRichEditor(): Promise<typeof RichEditor> {
	pending ??= import("./RichEditor.svelte").then((m) => (loaded = m.default));
	return pending;
}

/** The editor component once loaded, else null; reading it starts the load, and the caller redraws when it lands. */
export function richEditor(): typeof RichEditor | null {
	if (!loaded) void loadRichEditor();
	return loaded;
}
