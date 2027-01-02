<script lang="ts">
	/*
	 * Insights, the whole page as one column (O37, on Pane): the header with "Field access" and "Add source", the
	 * workspace's stats as cards (each with its source line and its "more" menu), and the sources under them. It lays
	 * itself out by its own width (390px to about 1000px), not the window's, so it can stand left of a chat column.
	 * Stateless: the route makes and starts the models and says what the person may do, so the catalog draws it.
	 */
	import { untrack } from "svelte";
	import { Banner, Button, ConfirmDialog, contextMenuAt, DragHandle, EmptyState, Icon, IconButton, resourceDrag, StatBlock, StatForm, StatMenu } from "@yard/shared/ui";
	import StatFormHost from "#lib/canvas/StatFormHost.svelte";
	import { STAT_REFRESH } from "#lib/canvas/stat-blocks.svelte.ts";
	import DatabasesSection from "./DatabasesSection.svelte";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import type { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { accessColumns, cardWidth, type InsightsState } from "./insights.svelte.ts";

	interface Props {
		/** The page's model, made and started by the route (the chat reads which stats are on the page). */
		insights: InsightsState;
		/** The workspace's databases, for "Add source": made by the route. */
		sources: MonitorsViewState;
		/** Sources and field access are kept by the API alone: a member (not a viewer) changes them with the runner away too. */
		canManage: boolean;
		/** The workspace's computer is online: "Read tables again" runs on it. */
		runnerOnline: boolean;
		toast: (text: string, tone?: "default" | "error") => void;
	}

	let { insights: page, sources, canManage, runnerOnline, toast }: Props = $props();

	// "Add source": the dialog that seals a database's address, as "Connect a database" on a board opens it.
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
</script>

<div class="ins" data-view="insights">
	<div class="p-main-head ins-head">
		<h1 class="p-main-title ins-h1"><Icon name="table" size="md" />Insights</h1>
		<span class="p-c3 p-sm p-ell ins-lede">Numbers from your own data. Queries run on your computer, so the data stays with you.</span>
		<div class="p-main-actions">
			<Button variant="ghost" size="sm" icon="lock" title="Settings: what the AI may read, for every table" onclick={() => void openSettings("field-access")}><span data-insights-action="field-access">Field access</span></Button>
			<Button size="sm" icon="plus" disabled={!canManage} title={canManage ? undefined : "Viewers cannot add a source."} onclick={addSource}><span data-insights-action="add-source">Add source</span></Button>
		</div>
	</div>
	<div class="p-main-body ins-scroll" data-scroll>
		<div class="p-pg ins-col">
			{#if page.error && !page.stats.length}
				<Banner tone="red">The stats could not be read: {page.error}</Banner>
			{:else if !page.loaded || !page.sourcesLoaded}
				<div class="ins-stats" aria-busy="true" data-insights-loading>
					<div class="ins-stat is-wide ins-loading"><StatBlock title="Stat" loading /></div>
					<div class="ins-stat is-narrow ins-loading"><StatBlock title="Stat" loading /></div>
				</div>
			{:else if page.empty === "no-source"}
				<EmptyState size="page" icon="database" title="No source yet">
					<span data-insights-empty="no-source">Connect a PostgreSQL database to ask it questions. Each answer is a stat: a number, a graph or a table from one read-only query, which runs on your computer once you approve it.</span>
					{#snippet action()}<Button variant="primary" size="lg" disabled={!canManage} onclick={addSource}>Add source</Button>{/snippet}
				</EmptyState>
			{:else if page.empty === "no-stat"}
				<EmptyState size="page" icon="table" title="No stat yet">
					<span data-insights-empty="no-stat">Ask your database a question, and an agent writes one read-only query for it. The query waits here until you approve it, and nothing runs before that.</span>
					{#snippet action()}<Button variant="primary" size="lg" disabled={!page.canEdit} title={page.canEdit ? undefined : "This needs edit access and the computer online."} onclick={() => page.ask()}><span data-insights-action="add-stat">Add a stat</span></Button>{/snippet}
				</EmptyState>
			{:else}
				<div class="ins-stats" data-insights-stats>
					{#each page.stats as card (card.id)}
						{@const view = page.view(card)}
						<!-- svelte-ignore a11y_no_static_element_interactions -- a right-click opens the menu its More button opens -->
						<div class={["group ins-stat", `is-${cardWidth(card)}`]} {...resourceDrag({ kind: "stat", id: card.id, label: view.title })} data-insight-stat={card.id} data-insight-stat-title={view.title} oncontextmenu={(event) => menuAt(event, card.id)}>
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
										<IconButton label={`More for ${view.title}`} size={28} active={page.menu?.cardId === card.id} onclick={(event) => (page.menu = page.menu?.cardId === card.id ? null : { cardId: card.id, anchor: event.currentTarget as HTMLElement })}><Icon name="ellipsis" size="md" /></IconButton>
									</span>
								{/snippet}
							</StatBlock>
						</div>
					{/each}
				</div>
			{/if}

			{#if page.sourcesLoaded && page.sources.length > 0}
				<section class="p-card ins-sources" aria-label="Sources" data-insights-sources>
					<div class="p-card-head">
						<Icon name="database" size="md" class="p-c3" />
						<h2 class="ins-h2">Sources</h2>
						<span class="p-c3 p-sm">{page.sources.length}</span>
						{#if page.stats.length > 0}<span class="ins-add"><Button variant="ghost" size="sm" icon="plus" disabled={!page.canEdit} title={page.canEdit ? undefined : "This needs edit access and the computer online."} onclick={() => page.ask()}><span data-insights-action="add-stat">Add a stat</span></Button></span>{/if}
					</div>
					<DatabasesSection sources={page.sources} loaded={page.sourcesLoaded} canEdit={canManage} {runnerOnline} toast={(text, tone) => toast(text, tone)} onchanged={() => void Promise.all([page.loadSources(), page.load()])} />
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
		onrun={card.status === "approved" ? () => void page.run(card) : undefined}
		refresh={{ minutes: card.refreshMinutes ?? null, options: STAT_REFRESH, onchange: (minutes) => void page.setRefresh(card, minutes) }}
		ondelete={() => (page.deleting = card)}
		onaccess={(column, access) => void page.setAccess(card, column, access)}
		onsettings={() => void openSettings("field-access")}
		onclose={() => (page.menu = null)}
	/>
{/if}

{#if page.deleting}
	{@const gone = page.deleting}
	<ConfirmDialog
		title={`Delete "${page.titleOf(gone)}"?`}
		body="Its query and its results are deleted for everyone in the project. The database is not touched."
		confirmLabel="Delete stat"
		tone="danger"
		onconfirm={() => void page.remove(gone)}
		oncancel={() => (page.deleting = null)}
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

<style>
	.ins {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		background: var(--bg);
		color: var(--text);
	}
	.ins-h1,
	.ins-h2 {
		flex: none;
		margin: 0;
	}
	.ins-h2 {
		font-size: var(--text-md);
		font-weight: 600;
	}
	.ins-lede {
		min-width: 0;
	}
	.ins-scroll {
		container-type: inline-size;
	}
	.ins-col {
		max-width: 1000px;
	}
	.ins-stats {
		display: flex;
		flex-wrap: wrap;
		align-items: stretch;
		gap: var(--s4);
		min-width: 0;
	}
	.ins-stat {
		position: relative;
		min-width: 0;
		max-width: 100%;
		cursor: grab;
	}
	.ins-stat.is-narrow {
		flex: 1 1 240px;
	}
	.ins-stat.is-wide {
		flex: 3 1 420px;
	}
	.ins-stat.is-full {
		flex-basis: 100%;
	}
	.ins-loading {
		height: 150px;
	}
	.ins-sources {
		overflow: hidden;
	}
	.ins-add {
		margin-left: auto;
	}
	/* The page's own width, not the window's: beside a chat column it is narrow too. */
	@container (max-width: 560px) {
		.ins-col {
			padding-left: var(--s4);
			padding-right: var(--s4);
		}
	}
	@media (max-width: 640px) {
		.ins-lede {
			display: none;
		}
	}
</style>
