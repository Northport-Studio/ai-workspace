<script lang="ts">
	/*
	 * One run (A66; A77's address): `/[org]/[scope]/automations/[automation]/runs/[run]` shows the run's steps and
	 * outcome, follows it while it is live, and offers Stop and Approve. The inspector's run rows come here; it is
	 * one column, so a phone reads it as it is.
	 */
	import { page } from "$app/state";
	import { Button, PageShell } from "@yard/shared/ui";
	import RunDetail from "#lib/automations/RunDetail.svelte";
	import { RunDetailState } from "#lib/automations/run-detail.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const automation = $derived(page.params.automation ?? "");
	const runId = $derived(page.params.run ?? "");
	const back = $derived(`/${page.params.org}/${page.params.scope ?? "all"}/automations?automation=${encodeURIComponent(automation)}`);
	const detail = new RunDetailState({ notify: (text, tone = "default") => toasts.show(text, tone) });

	$effect(() => {
		if (automation && runId) void detail.load(automation, runId);
	});
	$effect(() => () => detail.destroy());
</script>

<svelte:head><title>{detail.automation?.title ?? "Automation"} · Run · Yard</title></svelte:head>

<PageShell title="Run">
	{#snippet actions()}
		<Button size="sm" variant="ghost" icon="arrow-left" href={back} data-run-back>Automations</Button>
		{#if detail.automation}<Button size="sm" icon="pencil" href={`/${page.params.org}/${page.params.scope ?? "all"}/automations/${detail.automation.id}/edit`}>Edit</Button>{/if}
	{/snippet}
	<RunDetail
		run={detail.run}
		title={detail.automation?.title ?? null}
		steps={detail.steps}
		elapsed={detail.elapsed}
		loading={detail.loading}
		error={detail.error}
		busy={detail.busy}
		live={detail.live}
		canResume={detail.canResume}
		now={detail.now}
		onstop={() => void detail.stop()}
		onresume={() => void detail.resume()}
	/>
</PageShell>
