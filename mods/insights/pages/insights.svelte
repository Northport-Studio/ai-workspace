<script lang="ts">
	/*
	 * Insights: the workspace's stats as cards. The chat about them is the shell's right panel; while the page shows,
	 * a question there takes the page's stats as context. What an agent reads of a stat follows the field access.
	 */
	import { untrack } from "svelte";
	import InsightsPage from "../lib/InsightsPage.svelte";
	import { InsightsState } from "../lib/insights.svelte.ts";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "@yard/web/lib/monitors/view.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("insights")));

	// svelte-ignore state_referenced_locally
	const insights = new InsightsState({ workspaceId: workspace.id, canEdit: () => session.canEdit, toast: (text, tone) => session.toast(text, tone), openLog: (blockId, sheetId, title) => void session.openBlockLog(blockId, sheetId, title, "stat") });
	// svelte-ignore state_referenced_locally
	const sources = new MonitorsViewState(monitorsOf(workspace.id), (text, tone) => session.toast(text, tone));
	$effect(() => untrack(() => insights.start()));

	// The stats are the chat's context while the page shows.
	$effect(() => {
		untrack(() => (session.chatStats = { allStats: true }));
		return () => (session.chatStats = null);
	});
</script>

<svelte:head><title>Insights · {workspace.name} · Yard</title></svelte:head>

<InsightsPage {insights} {sources} canManage={workspace.role !== "viewer"} runnerOnline={session.runnerOnline} toast={(text, tone) => session.toast(text, tone)} />
