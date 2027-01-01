<script lang="ts" module>
	/** What the head offers here: the page composes and inserts, a board starts work and refines. */
	export interface ReviewActions {
		oncompose?: () => void;
		composeLabel?: string;
		oninsert?: () => void;
		onstart?: () => void;
		onspec?: () => void;
		onrefine?: () => void;
		onfiles?: () => void;
		ondelete?: () => void;
	}
</script>

<script lang="ts">
	/*
	 * The review of a prototype: its head (rounds, where it is used, what to do next), how the round being made stands,
	 * the grid of its screens with their comments and Kept / Not kept, or one screen large with its pins (`nav.screen`),
	 * and the round's change log. The one review there is: its own page in the library (`PrototypePage`) and the dialog
	 * a board or a project opens it in (`PrototypeReviewDialog`) both draw this. On a phone the grid is one column and
	 * the comments a sheet.
	 */
	import { EmptyState, Icon, Menu, MenuItem, PrototypeChangeLog, PrototypeHeader, PrototypeProgress, PrototypeProjectStrip, PrototypeScreenCard, PrototypeScreenView, ProjectContextBar, ScreenComments, Spinner } from "@yard/shared/ui";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
	import type { PrototypePageState } from "./prototype-page.svelte.ts";

	interface Props {
		session: ProjectContext;
		proto: PrototypePageState;
		phone: boolean;
		actions: ReviewActions;
		/** "Answer" and "Open its log": the prototype's chat. */
		onchat: () => void;
		/** Room left under the content (a composer floating over it). */
		padBottom?: number;
		/** In a project's Screens tab: the tab's own head instead of this one's, and one screen at a time by default. */
		embedded?: boolean;
	}

	let { session, proto, phone, actions, onchat, padBottom = 0, embedded = false }: Props = $props();
	// The words of the screen on show, to be selected.
	$effect(() => {
		void proto.readWords(proto.screen);
	});

	const block = $derived(proto.block);
	const screen = $derived(proto.screen);

	/** "Link to a project": a menu of the open projects it is not in, hung from the strip's button. */
	let linking = $state<HTMLElement | null>(null); // ui-state: the link menu is open, hanging from this element
	/** "Insert into a doc" with no doc known to put it in: the project's docs, hung from the head. */
	let head = $state<HTMLElement | null>(null); // ui-state: the head element the doc picker hangs from
	const picker = $derived(proto.docInsert?.picking ? proto.docInsert : null);

	let gridWidth = $state(0); // ui-state: measured width
	/** Where a card's comments open: beside it, or to its left when it is in the last column. */
	function cardPlace(i: number): string {
		const cols = Math.max(1, Math.floor((gridWidth + 12) / (210 + 12)));
		const col = i % cols;
		if (cols > 1 && col === cols - 1) return "right:8px;top:calc(100% - 8px)";
		return col === 0 && cols >= 3 ? "left:calc(100% - 24px);top:calc(100% - 8px)" : "left:8px;top:calc(100% - 8px)";
	}
	const commentTitle = $derived.by(() => {
		const pin = proto.openPinView;
		if (pin) return pin.w ? `Comment on this area` : `Comment ${pin.n}`;
		if (proto.quote) return `On “${proto.quote.length > 60 ? `${proto.quote.slice(0, 60)}…` : proto.quote}”`;
		const id = proto.commentsOf;
		return proto.screensOf(proto.pictureRound).find((s) => s.id === id)?.name ?? "";
	});
	const refineLabel = $derived(proto.refineCount === 1 ? "Refine with 1 comment" : `Refine with ${proto.refineCount} comments`);
	const header = $derived({
		title: proto.title,
		subtitle: proto.subtitle,
		round: proto.shown,
		rounds: proto.rounds,
		making: proto.making,
		// On a computer the strip over the head says which project it is in, so the head leaves that stage out.
		stage: !phone && proto.projects.length ? null : proto.stage,
		usedIn: proto.usedIn,
		insertLabel: proto.insertDoc ? `Insert into ${proto.insertDoc.title}` : "Insert into a doc",
		canEdit: proto.canEdit,
		onround: (n: number) => proto.showRound(n),
		oninsert: actions.oninsert,
		oncompose: actions.oncompose,
		composeLabel: actions.composeLabel,
		onstart: actions.onstart,
		onrefine: actions.onrefine && proto.refineCount > 0 && !proto.making ? actions.onrefine : undefined,
		refineLabel,
		refining: proto.refining,
		onfiles: actions.onfiles,
		ondelete: actions.ondelete,
		comments: proto.refineCount,
		oncompare: proto.canCompare ? () => proto.toggleCompare() : undefined,
	});
</script>

<svelte:window onkeydown={(event) => event.key === "Escape" && (proto.commentsOf || proto.pin || proto.newPin) && proto.closePopovers()} />

{#if proto.loading}
	<div class="grid h-full place-items-center p-6 text-(length:--text-sm)/(--lh) text-(--text-2)"><span class="flex items-center gap-2"><Spinner size={14} />Opening the prototype…</span></div>
{:else if !block}
	<div class="grid h-full place-items-center p-6"><EmptyState size="page" data={{ "data-prototype-missing": "" }}>This prototype is not here any more.</EmptyState></div>
{:else}
	<div class={["flex flex-col gap-4", phone ? "px-3 pt-3" : "px-6 pt-5"]} style="padding-bottom:{padBottom + 40}px">
		{#if screen}
			<PrototypeScreenView
				name={screen.name}
				src={proto.canvas.host.fileUrl(screen.image)}
				thumbs={proto.thumbs}
				currentId={screen.id}
				pins={proto.pins(screen.id)}
				openPin={proto.openPinView}
				comments={proto.threads(screen.id).length}
				commentsOpen={proto.commentsOf === screen.id}
				kept={screen.kept !== false}
				canEdit={proto.canComment}
				pageHref={proto.pageHref(screen)}
				{phone}
				onall={() => proto.openScreen(null)}
				onscreen={(id) => proto.openScreen(id)}
				onpick={(x, y) => proto.placePin(x, y)}
				onarea={(x, y, w, h) => proto.placeArea(x, y, w, h)}
				words={proto.words}
				onquote={(quote) => proto.placeQuote(screen.id, quote)}
				{embedded}
				onpin={(id) => proto.openPin(id)}
				oncomments={() => proto.toggleComments(screen.id)}
				onkept={(kept) => proto.setKept(screen.id, kept)}
				popover={phone ? undefined : popover}
				draft={proto.screenDraft}
				ondraft={(text) => (proto.screenDraft = text)}
				oncomment={() => proto.commentOnScreen(screen.id)}
				attachments={proto.screenAttached}
				attachFind={proto.canComment ? proto.screenAttachFind : null}
				onfiles={proto.canComment ? (files) => proto.attachFiles(files, "screen") : undefined}
				pasteText={proto.pasteText}
				ondropdata={(data) => proto.attachDrop(data, "screen")}
				onremoveattachment={(id) => proto.unattach(id, "screen")}
				today={proto.canCompare ? proto.todaySrc : null}
				comparing={proto.comparing}
				oncompare={() => proto.toggleCompare()}
			/>
			{#snippet popover(style: string)}{@render comments(screen.id, style)}{/snippet}
		{:else}
			{#if embedded}
				<!-- The tab's head says it. -->
			{:else if phone}
				<div class="-mx-3 -mt-3 border-b border-line" bind:this={head}><PrototypeHeader {...header} short={proto.short} phone /></div>
			{:else}
				<PrototypeProjectStrip projects={proto.projects} canEdit={proto.canEdit} onopen={(slug) => proto.openUsed(`project:${slug}`)} onlink={(anchor) => (linking = anchor)} onstart={actions.oncompose} />
				<div bind:this={head}><PrototypeHeader {...header} onused={(id) => proto.openUsed(id)} onspec={actions.onspec} /></div>
			{/if}
			{#if !embedded}
				<!-- The Context row, as on a doc, edge to edge under the head: what its rounds were made from. -->
				<div class={phone ? "-mx-3 -mt-4" : "-mx-6 border-t border-line"}>
					<ProjectContextBar chips={proto.contextChips} data={{ "data-prototype-context": proto.contextChips.length }} onopen={(id) => proto.openContext(id)} open={proto.contextOpen} ontoggle={() => (proto.contextOpen = !proto.contextOpen)} hint={proto.contextChips.length ? "What its rounds were made from. A prototype keeps no context list of its own yet." : "Nothing yet: the agent lists what each round was made from."} />
				</div>
			{/if}
			{#if proto.progress}
				<PrototypeProgress progress={proto.progress} canEdit={proto.canEdit} onanswer={onchat} onlog={onchat} />
			{/if}
			{#if block.round >= 1}
				<div class={["grid gap-3", phone ? "grid-cols-1" : "grid-cols-[repeat(auto-fill,minmax(210px,1fr))]"]} data-screen-grid bind:clientWidth={gridWidth}>
					{#each proto.cards as card, i (card.id)}
						<PrototypeScreenCard
							{card}
							canEdit={proto.canComment}
							canKeep={proto.canKeep}
							commentsOpen={proto.commentsOf === card.id}
							{phone}
							onopen={() => proto.openScreen(card.id)}
							oncomments={() => proto.toggleComments(card.id)}
							onkept={(kept) => proto.setKept(card.id, kept)}
							popover={!phone && proto.commentsOf === card.id ? cardPopover : undefined}
						/>
						{#snippet cardPopover()}{@render comments(card.id, cardPlace(i))}{/snippet}
					{/each}
				</div>
				<PrototypeChangeLog round={proto.pictureRound} changed={proto.changes.changed} untouched={proto.changes.untouched} />
			{/if}
		{/if}
	</div>
{/if}

{#if linking}
	<Menu anchor={linking} placement="bottom-end" width={280} label="Link to a project" onclose={() => (linking = null)}>
		{#each proto.linkable as project (project.id)}
			<MenuItem onselect={() => ((linking = null), void proto.linkTo(project))}>
				{#snippet leading()}<Icon name="layers" size={14} class="text-(--text-2)" />{/snippet}
				<span class="min-w-0 flex-1 truncate" data-link-project={project.id}>{project.title}</span>
			</MenuItem>
		{:else}
			<span class="px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">No open project to link it to</span>
		{/each}
	</Menu>
{/if}

{#if picker && head}
	<Menu anchor={head} placement="bottom-end" width={280} label="Insert into a doc" onclose={() => picker.cancel()}>
		{#each picker.docs as doc (doc.id)}
			<MenuItem onselect={() => void picker.into(doc)}>
				{#snippet leading()}<Icon name="file-text" size={14} class="text-(--text-2)" />{/snippet}
				<span class="min-w-0 flex-1 truncate" data-insert-doc={doc.id}>{doc.title}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}

{#if phone && (proto.commentsOf || proto.openPinView)}
	{@const id = proto.commentsOf ?? screen?.id}
	{#if id}{@render comments(id, "", true)}{/if}
{/if}

{#snippet comments(screenId: string, style: string, sheet = false)}
	{@const pin = proto.openPinView}
	{@const name = proto.screensOf(proto.pictureRound).find((s) => s.id === screenId)?.name ?? "this screen"}
	<ScreenComments
		title={commentTitle}
		comments={pin ? (pin.id === "new" ? [] : proto.commentItems(screenId, pin.id)) : proto.commentItems(screenId)}
		placeholder={pin?.id === "new" ? "Comment here" : `Reply, or comment on ${pin ? `Comment ${pin.n}` : name}`}
		draft={proto.draft}
		replyTo={pin ? null : proto.replyingTo}
		canEdit={proto.canComment}
		{sheet}
		{style}
		autofocus={pin?.id === "new"}
		empty={pin?.id === "new" ? "What should change here?" : proto.canComment ? `No comments on ${name} yet.` : "No comments on this round."}
		ondraft={(text) => (proto.draft = text)}
		onsubmit={() => proto.submit(screenId)}
		onreply={pin ? undefined : (id) => proto.reply(id)}
		onclose={() => proto.closePopovers()}
		attached={proto.attached}
		attachFind={proto.canComment ? proto.attachFind : null}
		onfiles={proto.canComment ? (files) => proto.attachFiles(files) : undefined}
		pasteText={proto.pasteText}
		ondropdata={(data) => proto.attachDrop(data)}
		onunattach={(id) => proto.unattach(id)}
		editing={proto.editing}
		onedit={(id) => proto.edit(id)}
		oneditdraft={(text) => proto.setEditing(text)}
		onsave={() => proto.saveEdit()}
		ondelete={(id) => proto.deleteComment(id)}
	/>
{/snippet}
