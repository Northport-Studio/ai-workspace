/**
 * Feedback's view in Files (the `files.view` slot, under the inspector's comments): the project's open feedback, to
 * drag onto an item. Core since spec D5 (it was the Feedback mod's `views/file.json`): Files registers it while
 * Feedback is on where the page is, and takes it away while it is off. The key stays `feedback/file`.
 */
import { viewRegistry, type ViewRegistry } from "#lib/views/registry.svelte.ts";
import fileView from "./views/file.json";

/** The owner the view is registered under in the registry (its key is `feedback/file`). */
export const FEEDBACK_VIEWS = "feedback";

/** Puts Feedback's file view in the registry when `on`, else takes it away. */
export function syncFeedbackFileView(on: boolean, registry: ViewRegistry = viewRegistry): void {
	// Core, so its picks stay in the browser: there is no Feedback mod whose cache (`/mods/feedback/kv`) would keep them.
	if (on) registry.register(FEEDBACK_VIEWS, fileView, "file", { core: true });
	else registry.unregister(FEEDBACK_VIEWS);
}
