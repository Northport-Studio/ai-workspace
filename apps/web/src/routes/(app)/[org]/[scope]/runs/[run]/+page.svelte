<script lang="ts">
	/*
	 * A run's page (W43): `/[org]/[scope]/runs/[run]`, the run's id. The page makes `RunPage` (`#lib/runs/run.svelte.ts`
	 * on `httpRun`), follows the org's run events, and makes the run's comments (`ObjectComments`) once the detail
	 * names its object. A diagnosis's fix goes through `POST /v1/runs/{id}/fix`; Ask about this only puts the question
	 * in Ask.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { insertIntoDoc, runRef } from "#lib/library/insert-into-doc.svelte.ts";
	import type { RunDiagnosis } from "@yard/shared/contract";
	import { PageShell } from "@yard/shared/ui";
	import ObjectCommentsView from "#lib/comments/ObjectCommentsView.svelte";
	import { ObjectComments } from "#lib/comments/object-comments.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { explainText, fixMessage } from "#lib/runs/diagnosis.svelte.ts";
	import RunDetailView from "#lib/runs/RunDetailView.svelte";
	import RunsTabs from "#lib/runs/RunsTabs.svelte";
	import { askContext } from "#lib/ask/ask-context.svelte.ts";
	import { RUNS_DETAIL_ASK, runAskChip } from "#lib/runs/ask-chips.ts";
	import { RunPage } from "#lib/runs/run.svelte.ts";
	import { httpRun } from "#lib/runs/runs-api.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const panel = getPanelState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const runId = $derived(page.params.run ?? null);
	const scopes = new ScopeProjects(() => org.org?.id);

	const run = new RunPage(httpRun(), () => runId);
	const commentsState = new ObjectComments(undefined, { toast: (text) => toasts.show(text, "error") });

	const detail = $derived(run.detail);
	const projectKey = $derived(detail?.run.projectId ? (scopes.projects.find((p) => p.id === detail.run.projectId)?.key ?? null) : null);
	const label = $derived(detail ? `${projectKey ? `${projectKey} ` : ""}Run #${detail.run.number}` : "Run");
	// "Insert into a doc": the run as a card in one of its project's docs.
	const docTarget = $derived(detail ? runRef(detail.run, detail.objectId, label) : null);
	const insert = insertIntoDoc({
		target: () => docTarget,
		toast: (text, tone, action) => toasts.show(text, tone, action),
		open: (doc) => void goto(`/${slug}/${projectKey ?? scope}/docs/${encodeURIComponent(doc.id)}`),
	});

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	// Ask looks at this run (W39).
	$effect(() => {
		const chips = detail ? [runAskChip(detail.run, projectKey)] : [];
		return untrack(() => askContext.set(RUNS_DETAIL_ASK, chips));
	});
	$effect(() => {
		void runId;
		untrack(() => void run.load());
	});
	$effect(() => {
		const id = org.org?.id;
		if (id) return untrack(() => run.watch(id));
	});
	$effect(() => {
		const id = detail?.objectId ?? null;
		if (id) untrack(() => void commentsState.load(id));
	});

	async function fix(f: RunDiagnosis["fixes"][number]) {
		if (!detail) return;
		const result = await run.fixes.apply(detail.run.id, f);
		if (!result) return void toasts.show(run.fixes.error ?? "Could not apply the fix", "error");
		toasts.show(fixMessage(f, result, null));
		void run.load();
	}
	const ask = () => detail && panel?.askAbout(explainText(detail.run, label));
	pageChrome("run", () => ({ title: detail ? detail.run.title || label : null }));
</script>

<svelte:head><title>{detail ? `${label} · ${detail.run.title}` : "Run"}</title></svelte:head>

<PageShell title={label}>
	{#snippet bar()}
		<RunsTabs org={slug} {scope} current={null} />
	{/snippet}
	<RunDetailView
		page={run}
		{label}
		phone={viewport.phone}
		backHref="/{slug}/{scope}/runs"
		chatHref={detail?.chatId ? `/${slug}/chat/agent/${detail.chatId}` : null}
		projectHref={projectKey ? `/${slug}/${projectKey}` : null}
		onfix={(f) => void fix(f)}
		onask={panel ? ask : undefined}
		insert={docTarget ? insert : null}
	>
		{#snippet comments()}
			<ObjectCommentsView comments={commentsState} title={label} canWrite />
		{/snippet}
	</RunDetailView>
</PageShell>
