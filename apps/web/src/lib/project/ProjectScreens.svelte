<script lang="ts">
	/*
	 * The Screens tab: one screen large or all of them, kept and not kept, comments as numbered pins, dragged areas and
	 * selected words, Refine and Implement. The review itself is the one there is (`PrototypeReviewBody`).
	 */
	import { untrack } from "svelte";
	import { Button, ImplementDialog, Segmented, Select, ViewState } from "@yard/shared/ui";
	import { containerBranch } from "@yard/shared";
	import PrototypeReviewDialog from "#lib/prototypes/PrototypeReviewDialog.svelte";
	import PrototypeReviewBody from "#lib/prototypes/PrototypeReviewBody.svelte";
	import { PrototypePageState } from "#lib/prototypes/prototype-page.svelte.ts";
	import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import type { ProjectPage } from "./project.svelte.ts";

	interface Props {
		project: ProjectPage;
		canvas: CanvasState;
	}

	let { project, canvas }: Props = $props();
	const blocks = $derived(canvas.prototypes.list);
	// What the tab and Implement go by, while the hidden count is not mounted.
	$effect(() => {
		const n = blocks.length;
		untrack(() => (project.prototypeCount = n));
	});
	let chosen = $state<string | null>(null); // ui-state: the prototype picked
	const blockId = $derived(chosen && blocks.some((block) => block.id === chosen) ? chosen : (blocks[0]?.id ?? null));
	let shown = $state<string | null>(null); // ui-state: the screen shown large
	let all = $state(false); // ui-state: all screens are shown
	const proto = $derived.by(() => {
		const id = blockId;
		if (!id) return null;
		return untrack(() => new PrototypePageState({ canvas, library: null, chats: null }, project.session, id, { screen: () => shown, show: (screen) => (shown = screen) }));
	});
	// One screen large unless All is asked for; a screen that is gone gives way to the first.
	const first = $derived(proto?.thumbs[0]?.id ?? null);
	$effect(() => {
		const list = proto?.thumbs ?? [];
		const want = all ? null : list.some((thumb) => thumb.id === shown) ? shown : first;
		if (want !== shown) untrack(() => (shown = want));
	});
	// A screen pressed in the spec: that prototype, that screen large. Taken once, then cleared.
	$effect(() => {
		const asked = project.screensAsked;
		if (!asked || !blocks.some((block) => block.id === asked.blockId)) return;
		untrack(() => {
			chosen = asked.blockId;
			all = false;
			if (asked.screenId) shown = asked.screenId;
			project.screensAsked = null;
		});
	});
	const count = $derived(proto?.thumbs.length ?? 0);
	const opened = $derived(canvas.prototypes.opened);

	let implementing = $state(false); // ui-state: the implement dialog is open
	let ticks = $state<Record<string, boolean>>({}); // ui-state: the implement dialog's ticks
	let busy = $state(false); // ui-state: the request is under way
	const repoRows = $derived(project.implementRepos.map((repo) => ({ ...repo, ticked: ticks[repo.id] ?? repo.ticked })));
	async function start() {
		busy = true;
		const ok = await project.implement(proto?.title ?? "the screens", blockId, repoRows.filter((repo) => repo.ticked).map((repo) => repo.id));
		busy = false;
		if (ok) implementing = false;
	}
</script>

{#if proto}
	<div class="flex min-w-0 flex-col" data-project-prototypes={blocks.length} data-project-prototype={blockId}>
		{#if project.canImplement || proto.refineCount > 0}
			<div class="flex min-h-[64px] flex-wrap items-center justify-end gap-2 border-b border-line px-5 py-2 max-sm:px-4" data-screens-bar>
				{#if proto.refineCount > 0 && proto.canEdit && !proto.making}
					<span data-refine><Button variant="secondary" loading={proto.refining} onclick={() => proto.refineNow()}>{proto.refineCount === 1 ? "Refine with 1 comment" : `Refine with ${proto.refineCount} comments`}</Button></span>
				{/if}
				{#if project.canImplement}<span data-implement><Button variant="primary" size="lg" onclick={() => (implementing = true)}>Implement</Button></span>{/if}
			</div>
		{/if}
		<div class="flex flex-wrap items-center gap-2 px-5 pt-4 max-sm:px-4">
			{#if blocks.length > 1}<Select size="sm" value={blockId ?? ""} options={blocks.map((block) => ({ value: block.id, label: canvas.titleOf(block) }))} label="Which prototype" hideLabel onchange={(value) => ((chosen = value), (all = false), (shown = null))} />{/if}
			<span class="flex-1"></span>
			{#if count > 0}
				<Segmented items={[{ value: "one", label: "One screen" }, { value: "all", label: `All ${count}` }]} value={all ? "all" : "one"} label="How many screens" onchange={(value) => { all = value === "all"; proto.openScreen(all ? null : first); }} />
			{/if}
		</div>
		<PrototypeReviewBody session={project.session} {proto} phone={project.phone} embedded actions={{}} onchat={() => proto.showChat()} />
	</div>
{/if}

{#if opened}
	{#key opened.id}<PrototypeReviewDialog {canvas} block={opened} />{/key}
{:else}
	<ViewState viewState={blocks.length ? "loading" : "empty"} emptyTitle="No screens yet" emptyText="Screens the agent makes for this project show here." size="sm">{#snippet children()}{/snippet}</ViewState>
{/if}

{#if implementing}
	<ImplementDialog repos={repoRows} branch={project.container ? containerBranch(project.container.slug) : undefined} {busy} onrepo={(id, on) => (ticks[id] = on)} onstart={() => void start()} onclose={() => (implementing = false)} />
{/if}
