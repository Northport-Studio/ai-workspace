<script lang="ts">
	import { DragHandle, resourceDrag } from "@yard/shared/ui";
	import StatFormHost from "#lib/canvas/StatFormHost.svelte";
	/*
	 * Insights, the whole page as one column: the header with "Field access" and "Add source", the workspace's stats as
	 * cards (each with its source line and its "more" menu), and the sources under them. It lays itself out by its own
	 * width (390px to about 1000px), not the window's, so it can stand left of a chat column.
	 */
	import { untrack } from "svelte";
	import { Banner, Button, contextMenuAt, EmptyState, Icon, IconButton, StatBlock, StatForm, StatMenu, PageHeader } from "@yard/shared/ui";
	import DatabasesSection from "#lib/monitors/DatabasesSection.svelte";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { accessColumns, cardWidth, InsightsState } from "./insights.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** The page's model, when the caller needs it too (the chat reads which stats are on the page). Made here when absent. */
		insights?: InsightsState;
	}

	let { session, insights }: Props = $props();

	const workspace = $derived(session.workspace!);
	const toast = (text: string, tone?: "default" | "error") => session.toast(text, tone);
	// svelte-ignore state_referenced_locally
	const page = insights ?? new InsightsState({ workspaceId: workspace.id, canEdit: () => session.canEdit, toast, openLog: (blockId, sheetId, title) => void session.openBlockLog(blockId, sheetId, title, "stat") });
	/** Sources and field access are kept by the API alone: a member changes them with the runner away too. */
	const canManage = $derived(workspace.role !== "viewer");
	$effect(() => untrack(() => page.start()));

	// "Add source": the dialog that seals a database's address, as "Connect a database" on a board opens it.
	// svelte-ignore state_referenced_locally
	const sources = new MonitorsViewState(monitorsOf(workspace.id), (text, tone) => toast(text, tone));
	let adding = $state(false); // ui-state: the add-source dialog was opened from here
	function addSource() {
		adding = true;
		sources.open("source");
	}
	$effect(() => {
		// The dialog closed, with a database or without one: the list is read again, and the form takes the new one.
		if (sources.dialog || !adding) return;
		untrack(() => {
			adding = false;
			const made = sources.connected;
			void page.loadSources().then(() => made && page.form && page.setForm({ sourceId: made }));
		});
	});

	const menuCard = $derived(page.menu ? page.card(page.menu.cardId) : undefined);

	/** A right-click on a stat opens its "more" menu at the pointer (a chart or a table under it included). */
	function menuAt(event: MouseEvent, cardId: string) {
		const at = contextMenuAt(event);
		if (!at) return;
		const card = event.currentTarget as HTMLElement;
		page.menu = { cardId, anchor: card.querySelector<HTMLElement>("[data-insight-more] button") ?? card, point: at.point };
	}
	const WIDTH = { narrow: "flex-[1_1_240px]", wide: "flex-[3_1_420px]", full: "basis-full" } as const;
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="insights">
	<div class="@container min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1000px] flex-col gap-4 px-6 pb-16 pt-5 @max-[560px]:px-4">
			<PageHeader bold title="Insights" description="Numbers from your own data. Queries run on your computer, so the data stays with you.">
				{#snippet action()}
					<Button variant="ghost" title="Settings: what the AI may read, for every table" onclick={() => void openSettings("field-access")}><Icon name="lock" size={16} class="flex-none text-fg-muted" /><span data-insights-action="field-access">Field access</span></Button>
					<Button variant="secondary" disabled={!canManage} title={canManage ? undefined : "Viewers cannot add a source."} onclick={addSource}><Icon name="plus" size={16} class="flex-none text-fg-muted" /><span data-insights-action="add-source">Add source</span></Button>
				{/snippet}
			</PageHeader>

			{#if page.error && !page.stats.length}
				<Banner tone="red">The stats could not be read: {page.error}</Banner>
			{:else if !page.loaded || !page.sourcesLoaded}
				<div class="flex min-w-0 flex-wrap gap-4" aria-busy="true" data-insights-loading>
					<div class="h-[150px] min-w-0 max-w-full flex-[3_1_420px]"><StatBlock title="Stat" loading /></div>
					<div class="h-[150px] min-w-0 max-w-full flex-[1_1_240px]"><StatBlock title="Stat" loading /></div>
				</div>
			{:else if page.empty === "no-source"}
				<EmptyState size="page" title="No source yet">
					<span data-insights-empty="no-source">Connect a PostgreSQL database to ask it questions. Each answer is a stat: a number, a graph or a table from one read-only query, which runs on your computer once you approve it.</span>
					{#snippet action()}<Button variant="primary" size="lg" disabled={!canManage} onclick={addSource}>Add source</Button>{/snippet}
				</EmptyState>
			{:else if page.empty === "no-stat"}
				<EmptyState size="page" title="No stat yet">
					<span data-insights-empty="no-stat">Ask your database a question, and an agent writes one read-only query for it. The query waits here until you approve it, and nothing runs before that.</span>
					{#snippet action()}<Button variant="primary" size="lg" disabled={!page.canEdit} title={page.canEdit ? undefined : "This needs edit access and the computer online."} onclick={() => page.ask()}><span data-insights-action="add-stat">Add a stat</span></Button>{/snippet}
				</EmptyState>
			{:else}
				<div class="flex min-w-0 flex-wrap items-stretch gap-4" data-insights-stats>
					{#each page.stats as card (card.id)}
						{@const view = page.view(card)}
						<!-- svelte-ignore a11y_no_static_element_interactions -- a right-click opens the menu its More button opens -->
						<div class={["group relative min-w-0 max-w-full cursor-grab", WIDTH[cardWidth(card)]]} {...resourceDrag({ kind: "stat", id: card.id, label: view.title })} data-insight-stat={card.id} data-insight-stat-title={view.title} oncontextmenu={(event) => menuAt(event, card.id)}>
							<DragHandle />
							<StatBlock
								tagged
								title={view.title}
								database={view.source}
								working={view.working}
								proposal={view.proposal}
								answer={view.answer}
								error={view.error}
								draft={view.draft}
								busy={view.busy}
								canEdit={page.canEdit}
								onapprove={() => void page.approve(card)}
								onedit={() => page.edit(card)}
								ondraft={(sql) => page.setDraft(card.id, sql)}
								onsave={() => void page.saveDraft(card)}
								oncancel={() => page.cancelEdit(card.id)}
								onlog={() => page.openLog(card)}
								onstop={() => void page.stop(card)}
								onfix={() => void page.fix(card)}
							>
								{#snippet more()}
									<span data-insight-more>
										<IconButton label={`More for ${view.title}`} size={28} active={page.menu?.cardId === card.id} onclick={(event) => (page.menu = page.menu?.cardId === card.id ? null : { cardId: card.id, anchor: event.currentTarget as HTMLElement })}><Icon name="dots" size={16} /></IconButton>
									</span>
								{/snippet}
							</StatBlock>
						</div>
					{/each}
				</div>
			{/if}

			{#if page.sourcesLoaded && page.sources.length > 0}
				<section class="flex min-w-0 flex-col gap-2 pt-2" aria-label="Sources" data-insights-sources>
					<div class="flex min-w-0 items-center gap-3">
						<h2 class="m-0 min-w-0 flex-1 text-body font-bold">Sources</h2>
						{#if page.stats.length > 0}<Button variant="ghost" size="sm" disabled={!page.canEdit} title={page.canEdit ? undefined : "This needs edit access and the computer online."} onclick={() => page.ask()}><Icon name="plus" size={16} class="flex-none text-fg-muted" /><span data-insights-action="add-stat">Add a stat</span></Button>{/if}
					</div>
					<div class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface">
						<DatabasesSection sources={page.sources} loaded={page.sourcesLoaded} canEdit={canManage} runnerOnline={session.runnerOnline} toast={(text, tone) => toast(text, tone)} onchanged={() => void Promise.all([page.loadSources(), page.load()])} />
					</div>
				</section>
			{/if}
		</div>
	</div>
</div>

{#if page.menu && menuCard}
	{@const card = menuCard}
	<StatMenu
		anchor={page.menu.anchor}
		point={page.menu.point}
		title={page.titleOf(card)}
		columns={accessColumns(card)}
		canEdit={page.canEdit}
		hasQuery={!!(card.proposal?.sql || card.sql)}
		onedit={() => page.edit(card)}
		onaccess={(column, access) => void page.setAccess(card, column, access)}
		onsettings={() => void openSettings("field-access")}
		onclose={() => (page.menu = null)}
	/>
{/if}

{#if page.form && !sources.dialog}
	{@const form = page.form}
	<StatFormHost anchor={null} label="Add a stat" onclose={() => !form.busy && (page.form = null)}>
		<StatForm
			heading={null}
			sources={page.sources.map((source) => ({ id: source.id, name: source.name }))}
			loading={!page.sourcesLoaded}
			sourceId={form.sourceId}
			question={form.question}
			showAs={form.showAs}
			busy={form.busy}
			error={form.error}
			onsource={(sourceId) => page.setForm({ sourceId })}
			onquestion={(question) => page.setForm({ question })}
			onshowas={(showAs) => page.setForm({ showAs })}
			onconnect={addSource}
			onsubmit={() => void page.submit()}
		/>
	</StatFormHost>
{/if}

<MonitorDialogs view={sources} oncreated={() => {}} />
