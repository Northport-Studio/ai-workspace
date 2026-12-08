/**
 * Going on from the investigation on screen: "Start work", "Write spec" and "Build prototype" in the bar over its tab
 * and on the agent's "Suggested next step" card make their result with the tab's blocks as context. The board page
 * says which investigation is open (`open`); the card in the chat reads it from here.
 */
import { goto } from "$app/navigation";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export type ContinueAs = "work" | "spec" | "prototype";

export const CONTINUE: { as: ContinueAs; label: string; hint: string }[] = [
	{ as: "work", label: "New project", hint: "An agent starts at once, with this tab as context" },
	{ as: "spec", label: "Write spec", hint: "A plan to edit first, with this tab as context" },
	{ as: "prototype", label: "Build prototype", hint: "Screens to review, with this tab as context" },
];

export class InvestigationUi {
	/** The investigation whose doc (`doc`) or tab is on screen. */
	open = $state.raw<{ session: WorkspaceSession; sheetId: string; doc?: boolean } | null>(null);
	/** What is being made right now: `<sheetId>:<as>`. */
	busy = $state<string | null>(null);
	error = $state<string | null>(null);

	/** Makes the project or the prototype, then shows it. `suggestion` is the title of the agent's card it follows. */
	async continueAs(as: ContinueAs, suggestion?: string): Promise<boolean> {
		const at = this.open;
		if (!at || this.busy) return false;
		this.busy = `${at.sheetId}:${as}`;
		this.error = null;
		try {
			const made = await unwrap(api.POST("/v1/investigations/{id}/continue", { params: { path: { id: at.sheetId } }, body: { as, ...(suggestion ? { suggestion } : {}) } }));
			if (made.kind === "project") at.session.openContainer(made.container.id, made.container.slug);
			else if (at.doc) at.session.toast("The prototype is at the end of this doc. Its screens appear there as the agent makes them.");
			else {
				// One from before, on a canvas of its own: the prototype is in the library, not on that canvas. Its page opens.
				await goto(`/${at.session.orgSlug}/w/${at.session.slug}/prototypes/${encodeURIComponent(made.blockId)}`);
				at.session.toast("The prototype is under Prototypes. Its screens appear as the agent makes them.");
			}
			return true;
		} catch (err) {
			this.error = errorText(err);
			at.session.toast(this.error, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}

export const investigationUi = new InvestigationUi();
