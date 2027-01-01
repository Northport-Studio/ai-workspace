/**
 * The composer's deps in the app (step F51): uploads through the upload route (`#lib/uploads.ts`, as attachments of
 * the given conversation or project), drafts in localStorage, image previews as object URLs. Pages pass the result to
 * `new ComposerState(...)`.
 */
import { uploadFile } from "#lib/uploads.ts";
import type { ComposerDeps } from "./composer.svelte.ts";
import type { ComposerSuggestion } from "./types.ts";
import type { TriggerChar } from "./triggers.ts";

export interface AppComposerOptions {
	/** The workspace the files go to; null: Upload says it is not open here. */
	workspace: () => string | null;
	/** A conversation's id: the files go to its message folder. */
	conversation?: () => string | null;
	/** A container's slug: the files go to that project. */
	container?: () => string | null;
	suggest?: (char: TriggerChar, query: string) => Promise<ComposerSuggestion[]> | ComposerSuggestion[];
}

const storage = () => {
	try {
		return typeof localStorage === "undefined" ? null : localStorage;
	} catch {
		return null;
	}
};

export function appComposer(opts: AppComposerOptions): ComposerDeps {
	return {
		upload(file, onProgress) {
			const ws = opts.workspace();
			if (!ws) return Promise.reject(new Error("Uploads open once the project's box is ready."));
			return uploadFile(ws, file, { purpose: "attachments", conversation: opts.conversation?.() ?? undefined, container: opts.container?.() ?? undefined, onProgress });
		},
		suggest: opts.suggest,
		storage: storage(),
		preview: (file) => (typeof URL !== "undefined" && URL.createObjectURL ? URL.createObjectURL(file) : null),
	};
}
