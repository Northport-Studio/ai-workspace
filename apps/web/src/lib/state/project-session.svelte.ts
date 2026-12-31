/**
 * The project's `WorkspaceSession` for a page that has no workspace layout around it (the Canvas app, an item's Canvas
 * tab, a mod's page under a project): one session per project (a project's workspace has the project's slug), started
 * while the page is there and ended when it goes or the project changes. It is also provided to what the page draws,
 * so a part still asking for it (`useSession()`: the prototype review over a canvas, a mod's page) finds it.
 *
 * Call `projectSession(() => input)` while the component starts.
 */
import { untrack } from "svelte";
import { provideSession, WorkspaceSession } from "./workspace.svelte.ts";

export interface ProjectSessionInput {
	org: string | null;
	/** The project's slug. */
	project: string | null;
	user: { id: string; name: string; email: string } | null;
}

export function projectSession(input: () => ProjectSessionInput): { readonly session: WorkspaceSession | null } {
	let session = $state.raw<WorkspaceSession | null>(null);
	const org = $derived(input().org);
	const project = $derived(input().project);
	// Keyed by the person's id: the input is rebuilt as a new object whenever anything it reads changes.
	const userId = $derived(input().user?.id ?? null);

	$effect(() => {
		const o = org;
		const p = project;
		if (!o || !p || !userId) return;
		const u = untrack(() => input().user);
		if (!u) return;
		const next = untrack(() => new WorkspaceSession(o, p, u));
		session = next;
		void next.init();
		return () => {
			next.dispose();
			if (session === next) session = null;
		};
	});

	provideSession(() => session);

	return {
		get session() {
			return session;
		},
	};
}
