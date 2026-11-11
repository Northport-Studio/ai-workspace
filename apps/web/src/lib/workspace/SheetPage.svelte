<script lang="ts">
	import { BoardList, Segmented, BOARD_VIEW_ITEMS, type BoardView, EmptyState, Icon, IconButton, InvestigationBar, ProjectContextBar } from "@yard/shared/ui";
	import CanvasTabs from "#lib/canvas/CanvasTabs.svelte";
	import CanvasHead from "#lib/canvas/CanvasHead.svelte";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import StartBox from "#lib/workspace/StartBox.svelte";
	import StatDialogs from "#lib/canvas/StatDialogs.svelte";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import TabDraftsLine from "#lib/monitors/TabDraftsLine.svelte";
	import DocShell from "#lib/library/DocShell.svelte";
	import { sheetPage, type SheetPageProps } from "./sheet-page.svelte.ts";

	let props: SheetPageProps = $props();
	const page = sheetPage(() => props);
	const session = page.session;
	const canvas = $derived(page.canvas);
	const base = $derived(page.base);
	const investigation = $derived(page.investigation);
	const libraryScreen = $derived(page.libraryScreen);
	const standalone = $derived(page.standalone);
	const view = $derived(page.view);
	const sections = $derived(page.sections);
	const phone = $derived(page.phone);
</script>

{#if investigation}
	<PageWithChat {session} title={investigation.title} mark="Research" placeholder="Ask a follow-up question. The agent adds to this tab." single>{#snippet children()}{/snippet}</PageWithChat>
{/if}

{#if libraryScreen && !page.canvasTab}
	<DocShell {session} {phone} library={libraryScreen.library} page={libraryScreen.page} chats={libraryScreen.chats} />
{:else}
<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={page.barWidth} data-view="canvas" data-investigation={investigation?.state} data-board-view={view} data-sheet={session.sheetId ?? "first"}>
	{#if standalone || !phone}
		<!-- A sheet's page head, a row of its own over the canvas: its name, "Sheet", how many items, its menu. -->
		<div class={["flex flex-none items-stretch border-b border-line bg-bg", phone ? "h-11 px-2" : "min-h-14 px-6 py-2"]} data-canvas-head-row><CanvasHead {session} {base} compact={phone} /></div>
	{:else if phone}
		<!-- A phone's tool row has no room for the tabs: they are a row of their own over it, and scroll sideways. -->
		<div class="flex h-11 flex-none items-stretch overflow-x-auto border-b border-line bg-bg px-2" data-board-tabs-row><h1 class="sr-only">{page.tabTitle}</h1><CanvasTabs {session} onCanvas {base} /></div>
	{/if}
	{#if canvas && !investigation}
		<!-- The Context row, as on a doc: what work given this sheet reads. A sheet keeps no list of its own, so it is its blocks. One line, as on a doc: the chips say it, and only an empty row says where they come from. -->
		<ProjectContextBar chips={page.contextChips} data={{ "data-sheet-context": page.contextChips.length }} onopen={page.openContext} open={page.contextOpen} ontoggle={page.toggleContext} scroll hint={page.contextChips.length ? undefined : "Nothing yet: the sheet's blocks are its context."} />
	{/if}
	<div class="relative min-h-0 min-w-0 flex-1">
		<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
		{#key canvas}
			{#if canvas}
				{@const state = canvas}
				<WorkspaceCanvas {canvas} {phone} narrow={page.narrow} notice={drafts} list={view === "list" ? list : undefined} tabs={heading} toolsRight={!phone} end={phone ? undefined : viewSwitch} request={session.workspace?.role === "viewer" ? undefined : requestField} requestOpen={page.requesting} onrequestopen={() => (page.requesting = true)} onrequestmode={session.work && session.workspace?.role !== "viewer" ? page.requestAs : undefined} />
				{#snippet requestField()}
					{#if session.work}
						{@const closable = state.contextualSelection.length === 0 || phone}
						<StartBox draft={session.work} inline rows={1} placeholder={state.contextualSelection.length ? "Say what should happen with the selection." : "Say what you want. Select blocks to give it context."} autofocus={page.requesting && state.contextualSelection.length === 0} onescape={closable ? () => (page.requesting = false) : undefined} head={closable ? requestHead : undefined} onsent={(mode) => ((page.requesting = false), mode !== "ask" && state.select([]))} />
					{/if}
				{/snippet}
				{#snippet requestHead()}
					<!-- Opened with "R" or a phone's "Ask for something": Close puts it away again (as Escape does, which a phone has not). -->
					<div class="flex justify-end px-1 pt-1"><IconButton label="Close" size={32} onclick={() => (page.requesting = false)}><Icon name="close" size={16} /></IconButton></div>
				{/snippet}
				{#snippet drafts()}
					{#if investigation}
						<InvestigationBar
							state={investigation.state}
							step={page.investigationStep}
							blocks={investigation.blocksPosted ?? state.topLevel.length}
							error={investigation.error}
							actions={session.canEdit ? page.CONTINUE.map((item) => ({ id: item.as, label: item.label, hint: item.hint })) : []}
							busy={page.investigationUi.busy?.startsWith(`${investigation.sheetId}:`) ? page.investigationUi.busy.split(":")[1] : null}
							onaction={(id) => page.continueAs(id)}
							onaskagain={session.canEdit ? page.askAgain : undefined}
						/>
					{/if}
					<TabDraftsLine canvas={state} sheetId={session.sheetId} />
				{/snippet}
				{#snippet heading()}
					<!-- A phone has no room for the name beside the tools: the switch alone, as icons. -->
					{#if phone}
						<Segmented role="radio" variant="raised" label="How the tab is shown" data-board-view-switch items={BOARD_VIEW_ITEMS} value={view} compact onchange={(next) => page.setView(next as BoardView)} />
					{:else if standalone}
						<!-- The head is the row over the canvas. -->
					{:else}
						<!-- The tabs are on the strip along the bottom and the name is the head over the canvas: the row keeps the tools, the view switch and zoom. -->
					{/if}
				{/snippet}
				<StatDialogs canvas={state} {phone} />
				{#snippet viewSwitch()}<Segmented role="radio" variant="raised" label="How the tab is shown" data-board-view-switch items={BOARD_VIEW_ITEMS} value={view} compact={page.barWidth < 1040 && view === "canvas"} onchange={(next) => page.setView(next as BoardView)} />{/snippet}
				{#snippet list()}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div bind:this={page.listEl} class="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-6 pb-28 pt-6 max-sm:px-4 max-sm:pt-4" data-board-list-view onkeydown={page.listKeys}>
						{#if state.sync === "connecting"}
							<p class="m-0 text-body text-fg-muted" role="status" data-board-list-state="loading">Loading this tab.</p>
						{:else if sections.length === 0}
							<EmptyState title={standalone ? "Nothing on this canvas yet" : "Nothing on this tab yet"} size="page"><span data-board-list-state="empty">{standalone ? "Add a note, an upload or a link with +, or what the workspace already has. Items show here in sections, and on the canvas where you place them." : "Add a note, a repository or a link from the bar above. Blocks show here in sections, and on the canvas where you place them."}</span></EmptyState>
						{:else}
							<BoardList label="Blocks on this tab" {sections} selected={state.selection} folded={page.folded} onselect={(ids) => state.select(ids)} onfold={page.fold} onopen={(id) => state.activate(id)} />
						{/if}
					</div>
				{/snippet}
			{/if}
		{/key}
	</div>
	{#if !phone && !standalone}
		<!-- The board's tabs on a strip of their own along the bottom (40px), as sheets; they scroll sideways when they do not fit. A canvas tab's chat floats over the page at the bottom right, above this strip. -->
		<div class="relative flex h-10 flex-none items-stretch border-t border-line bg-bg" data-board-dock>
			<div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" data-dock-boards><CanvasTabs {session} onCanvas {base} dock /></div>
		</div>
	{/if}
</div>
{/if}
