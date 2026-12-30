<script lang="ts">
	import { ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import { normalizeView } from "@yard/shared/view";
	import HOVER from "../../../../../../mods/feedback/views/hover.json";

	/* The Feedback mod's `nav.hover` view (its sidebar row's peek), on stand-in feedback, in the card the sidebar draws it in. */
	let { state = "loaded" }: { state?: string } = $props();

	const view = normalizeView(HOVER);
	const host: ViewHost = { onaction: () => {} };
	const entry = (id: string, title: string, status: string, tags: string[]) => ({ id: `feedback:${id}`, kind: "feedback", components: { Title: { data: { text: title } }, Status: { data: { state: status } }, Tags: { data: { tags } } } });
	const fresh = [entry("a", "Export fails over 10 MB", "new", ["bug"]), entry("b", "The launch plan's pricing table is cut off on a phone, past the third column", "new", ["mobile", "docs"])];
	const open = [...fresh, entry("c", "Dark mode for the shared boards", "in_progress", ["idea"]), entry("d", "The sidebar jumps when a project finishes", "seen", [])];
	const scope = $derived(state === "empty" ? { fresh: [], open: [] } : { fresh, open });
</script>

<div class="peek" role="dialog" aria-label="Feedback" data-slot="nav.hover">
	<header class="peek-head"><span class="p-ell">Feedback</span></header>
	<div class="peek-body"><ViewRenderer {view} {host} {scope} /></div>
</div>

<style>
	.peek {
		display: flex;
		flex-direction: column;
		width: 320px;
		max-width: 100%;
		max-height: 560px;
		overflow: hidden;
		border-radius: var(--r-2);
		border: 1px solid var(--line-strong);
		background: var(--panel);
		box-shadow: var(--shadow-overlay);
		font-size: var(--text-sm);
	}
	.peek-head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
		font-weight: 500;
	}
	.peek-body {
		min-height: 0;
		overflow-y: auto;
		padding: var(--s3);
	}
</style>
