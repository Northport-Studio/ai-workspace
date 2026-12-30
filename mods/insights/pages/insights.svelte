<script lang="ts">
	/*
	 * Insights: the workspace's stats as cards, with the chat about them always at the right (a sheet on a narrow
	 * window). A question takes the stats of the page as context ("Stats: Every canvas") and, through "Edit context", a
	 * repository and blocks of the boards; what an agent reads of a stat follows the field access.
	 */
	import { untrack } from "svelte";
	import InsightsPage from "../lib/InsightsPage.svelte";
	import { InsightsState } from "../lib/insights.svelte.ts";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "@yard/web/lib/monitors/view.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import ContextDialog from "@yard/web/lib/workspace/ContextDialog.svelte";
	import PageWithChat from "@yard/web/lib/workspace/PageWithChat.svelte";
	import { blockRefs } from "@yard/web/lib/workspace/context-ref.ts";
	import type { WorkRef } from "@yard/shared/ui";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("insights")));

	// svelte-ignore state_referenced_locally
	const insights = new InsightsState({ workspaceId: workspace.id, canEdit: () => session.canEdit, toast: (text, tone) => session.toast(text, tone), openLog: (blockId, sheetId, title) => void session.openBlockLog(blockId, sheetId, title, "stat") });
	// svelte-ignore state_referenced_locally
	const sources = new MonitorsViewState(monitorsOf(workspace.id), (text, tone) => session.toast(text, tone));
	$effect(() => untrack(() => insights.start()));

	// The stats are the chat's context until their chip is removed; they come back with the page.
	let withStats = $state(true);
	$effect(() => {
		const on = withStats;
		untrack(() => (session.chatStats = on ? { allStats: true } : null));
		return () => (session.chatStats = null);
	});
	const chips = $derived(withStats ? [{ id: "stats", label: "Stats: Every canvas" }] : []);

	// "Edit context": blocks and repositories from any board join the question.
	let picking = $state(false);
	let picked = $state.raw<WorkRef[]>([]);
	function use(refs: WorkRef[]) {
		picking = false;
		picked = refs;
		session.chat?.setContext(refs.map((ref) => ({ id: ref.id, label: ref.label, sheetId: ref.sheetId ?? null })));
	}
</script>

<svelte:head><title>Insights · {workspace.name} · Yard</title></svelte:head>

<PageWithChat {session} title="Ask about Insights" placeholder="Ask about these numbers, or ask for a new stat" sendLabel="Ask" {chips} onremovechip={() => (withStats = false)} oneditcontext={() => (picking = true)}>
	<InsightsPage {insights} {sources} canManage={workspace.role !== "viewer"} runnerOnline={session.runnerOnline} toast={(text, tone) => session.toast(text, tone)} />
</PageWithChat>

{#if picking}
	<ContextDialog {session} only="blocks" title="Context for this question" description="Pick a repository or blocks the agent should read beside the stats." initial={picked} confirm={(count) => `Use ${count} ${count === 1 ? "block" : "blocks"}`} onconfirm={(refs) => use(blockRefs(refs))} onclose={() => (picking = false)} />
{/if}
