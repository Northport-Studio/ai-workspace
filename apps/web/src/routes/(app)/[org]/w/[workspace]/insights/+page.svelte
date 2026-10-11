<script lang="ts">
	/*
	 * Insights: the workspace's stats as cards, with the chat about them always at the right (a sheet on a narrow
	 * window). A question takes the stats of the page as context ("Stats: This board") and, through "Edit context", a
	 * repository and blocks of the boards; what an agent reads of a stat follows the field access.
	 */
	import { untrack } from "svelte";
	import InsightsPage from "#lib/insights/InsightsPage.svelte";
	import { InsightsState } from "#lib/insights/insights.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import ContextPickerDialog from "#lib/workspace/ContextPickerDialog.svelte";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import type { ContextRef } from "#lib/workspace/request.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("insights")));

	// svelte-ignore state_referenced_locally
	const insights = new InsightsState({ workspaceId: workspace.id, canEdit: () => session.canEdit, toast: (text, tone) => session.toast(text, tone), openLog: (blockId, sheetId, title) => void session.openBlockLog(blockId, sheetId, title, "stat") });

	// The stats are the chat's context until their chip is removed; they come back with the page.
	let withStats = $state(true);
	$effect(() => {
		const on = withStats;
		untrack(() => (session.chatStats = on ? { allStats: true } : null));
		return () => (session.chatStats = null);
	});
	const chips = $derived(withStats ? [{ id: "stats", label: `Stats: ${insights.scope === "stats-board" ? "This board" : "Every board"}` }] : []);

	// "Edit context": blocks and repositories from any board join the question.
	let picking = $state(false);
	let picked = $state.raw<ContextRef[]>([]);
	function use(refs: ContextRef[]) {
		picking = false;
		picked = refs;
		session.chat?.setContext(refs.map((ref) => ({ id: ref.id, label: ref.title, sheetId: ref.sheetId })));
	}
</script>

<svelte:head><title>Insights · {workspace.name} · Yard</title></svelte:head>

<PageWithChat {session} title="Ask about Insights" mark={insights.scope === "stats-board" ? "This board" : undefined} placeholder="Ask about these numbers, or ask for a new stat" sendLabel="Ask" {chips} onremovechip={() => (withStats = false)} oneditcontext={() => (picking = true)}>
	<InsightsPage {session} {insights} />
</PageWithChat>

{#if picking}
	<ContextPickerDialog {session} title="Context for this question" description="Pick a repository or blocks the agent should read beside the stats." initial={picked} confirm={(count) => `Use ${count} ${count === 1 ? "block" : "blocks"}`} onconfirm={use} onclose={() => (picking = false)} />
{/if}
