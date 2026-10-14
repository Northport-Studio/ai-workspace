<script lang="ts">
	/*
	 * The floating work composer: ⌘J, "Start work" on a page or a row opens it at the bottom centre of the page, over
	 * whatever is there but not modal: the sidebar, the page and the chat stay usable, and it stays (with its draft) while
	 * the person moves around the workspace. Minimised it is a pill; Escape minimises it; its grip moves it. On a phone it
	 * is a bottom sheet. Hidden while a composer on the page itself (Home) shows the same draft.
	 */
	import { Sheet, StartWorkButton, WorkDockHead } from "@yard/shared/ui";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import WorkComposer from "./WorkComposer.svelte";
	import type { WorkDraft } from "./work-draft.svelte.ts";

	interface Props {
		draft: WorkDraft;
	}

	let { draft }: Props = $props();

	const phone = $derived(viewport.phone);
	const inline = $derived(draft.inline.length > 0);
	const outside = $derived(draft.docOutside);
	/** Where the grip moved it from the bottom centre (px). */
	let offset = $state({ x: 0, y: 0 });
	let origin: { x: number; y: number; from: { x: number; y: number } } | null = null;

	function grip(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		origin = { x: event.clientX, y: event.clientY, from: offset };
	}
	function move(event: PointerEvent) {
		if (!origin) return;
		// It stays on screen: at most to the edges, never above the top bar.
		const x = origin.from.x + event.clientX - origin.x;
		const y = origin.from.y + event.clientY - origin.y;
		offset = { x: Math.max(-window.innerWidth / 2 + 120, Math.min(window.innerWidth / 2 - 120, x)), y: Math.max(-window.innerHeight + 260, Math.min(0, y)) };
	}
	const release = () => (origin = null);
	const hasDraft = $derived(!!draft.text.trim() || draft.refs.length > 0);
</script>

{#snippet head()}
	<WorkDockHead
		onminimise={() => draft.minimise()}
		onclose={() => draft.close()}
		ongrip={phone ? undefined : grip}
		outside={outside ? { title: outside.title, onadd: () => draft.addDoc(), ondismiss: () => (draft.dismissedDoc = outside.id) } : null}
	/>
{/snippet}

{#if draft.dock === "open" && !inline}
	{#if phone}
		<Sheet title="Start work" bare placement="bottom" data={{ "data-work-dock": "sheet" }} onclose={() => draft.minimise()}>
			<div class="p-2">
				<WorkComposer {draft} {head} autofocus onfield={(field) => (draft.field = field)} onescape={() => draft.minimise()} />
			</div>
		</Sheet>
	{:else}
		<div
			class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-5"
			style:transform="translate({offset.x}px, {offset.y}px)"
			onpointermove={move}
			onpointerup={release}
			onpointercancel={release}
			role="presentation"
			data-work-dock="open"
		>
			<div class="pointer-events-auto w-full max-w-[760px] rounded-panel shadow-overlay" role="region" aria-label="Start work">
				<WorkComposer {draft} {head} autofocus onfield={(field) => (draft.field = field)} onescape={() => draft.minimise()} />
			</div>
		</div>
	{/if}
{:else if draft.dock === "minimised" && !inline}
	<div class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-5" data-work-dock="minimised">
		<StartWorkButton label={hasDraft ? "Start work · draft" : "Start work"} draft={hasDraft} onclick={() => draft.open()} />
	</div>
{/if}
