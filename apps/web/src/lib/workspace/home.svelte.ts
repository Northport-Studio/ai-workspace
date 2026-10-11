import type { RequestKind } from "@yard/shared/ui";
import type { ContextRef } from "./request.svelte.ts";

export const HOME_PLACEHOLDER = "Fix the overlap in the sign-in dialog. Plan the onboarding flow. Find out why sign-in is slow.";

/**
 * A request for Home's field from somewhere else (the command palette's "Write spec", `/spec` in a chat, a row of the
 * getting-started guide): the kind to set and, when there is one, the text to start with. Home takes it when it shows.
 */
class HomeRequest {
	pending = $state.raw<{ kind: RequestKind; text?: string; refs?: ContextRef[] } | null>(null);

	/** `refs`: blocks that were selected where it was asked; they join the pinned ones as context. */
	ask(kind: RequestKind, text?: string, refs?: ContextRef[]): void {
		this.pending = { kind, text, refs };
	}

	take(): { kind: RequestKind; text?: string; refs?: ContextRef[] } | null {
		const wanted = this.pending;
		if (wanted) this.pending = null;
		return wanted;
	}
}

export const homeRequest = new HomeRequest();

/** "Invite" from a page of the workspace (a row of the guide): the layout owns the share dialog and opens it when this is set. */
class ShareRequest {
	open = $state(false);
}

export const shareRequest = new ShareRequest();
