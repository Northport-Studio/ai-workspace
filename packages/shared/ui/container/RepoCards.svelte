<script lang="ts" module>
	export interface RepoCardItem {
		id: string;
		name: string;
		additions: number;
		deletions: number;
		status?: { label: string; tone: import("../Status.svelte").StatusTone };
	}

	/** What a card says of its place in the order: Deploys first, Deploys second, …, Deploys last. */
	export function deployWord(index: number, count: number): string {
		if (index === 0) return "Deploys first";
		if (index === count - 1) return "Deploys last";
		const words = ["second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
		return `Deploys ${words[index - 1] ?? `${index + 1}th`}`;
	}
</script>

<script lang="ts">
	/*
	 * The worktrees of a project, numbered in the order they deploy and merge. Dragged by the pointer (or moved with
	 * Alt+arrow on a focused card), a card takes another's place; `onreorder` gets the new order. Only the position being
	 * dragged is held here, the transient state a drag has.
	 */
	import RepoCard from "./RepoCard.svelte";

	interface Props {
		items: RepoCardItem[];
		selected: string | null;
		readonly?: boolean;
		onselect: (id: string) => void;
		onreorder: (ids: string[]) => void;
	}

	let { items, selected, readonly = false, onselect, onreorder }: Props = $props();

	/** The order while a card is being dragged. */
	let dragging = $state<{ id: string; order: string[]; startX: number; moved: boolean } | null>(null);
	const shown = $derived(dragging ? dragging.order.flatMap((id) => items.filter((item) => item.id === id)) : items);
	let row = $state<HTMLElement>();

	function down(event: PointerEvent, id: string) {
		if (readonly || event.button !== 0 || items.length < 2) return;
		dragging = { id, order: items.map((item) => item.id), startX: event.clientX, moved: false };
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up, { once: true });
	}

	function move(event: PointerEvent) {
		const now = dragging;
		if (!now || !row) return;
		if (!now.moved && Math.abs(event.clientX - now.startX) < 6) return;
		now.moved = true;
		const cards = [...row.querySelectorAll<HTMLElement>("[data-repo-slot]")];
		const over = cards.findIndex((card) => {
			const box = card.getBoundingClientRect();
			return event.clientX >= box.left && event.clientX <= box.right;
		});
		if (over < 0) return;
		const from = now.order.indexOf(now.id);
		if (from === over) return;
		const order = [...now.order];
		order.splice(over, 0, ...order.splice(from, 1));
		dragging = { ...now, order };
	}

	function up() {
		window.removeEventListener("pointermove", move);
		const now = dragging;
		// A press that did not move is a click, which picks the card; the click after a drag is swallowed below.
		swallow = !!now?.moved;
		dragging = null;
		if (now?.moved && now.order.join() !== items.map((item) => item.id).join()) onreorder(now.order);
	}

	let swallow = false;
	function picked(id: string) {
		if (swallow) {
			swallow = false;
			return;
		}
		onselect(id);
	}

	function key(event: KeyboardEvent, index: number) {
		if (readonly || !event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
		event.preventDefault();
		const to = index + (event.key === "ArrowLeft" ? -1 : 1);
		if (to < 0 || to >= items.length) return;
		const order = items.map((item) => item.id);
		order.splice(to, 0, ...order.splice(index, 1));
		onreorder(order);
	}
</script>

<div bind:this={row} class="grid min-w-0 gap-2 border-b border-line bg-bg px-5 py-3 max-sm:flex max-sm:overflow-x-auto max-sm:px-4" style="grid-template-columns:repeat({Math.max(items.length, 1)},minmax(0,1fr))" role="group" aria-label="Repositories, in the order they deploy" data-repo-cards={items.length}>
	{#each shown as item, index (item.id)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class={["min-w-0 max-sm:w-44 max-sm:flex-none", dragging?.id === item.id && dragging.moved && "opacity-70"]} data-repo-slot={item.id} onpointerdown={(event) => down(event, item.id)} onkeydown={(event) => key(event, index)}>
			<RepoCard number={index + 1} name={item.name} additions={item.additions} deletions={item.deletions} order={deployWord(index, shown.length)} status={item.status} selected={selected === item.id} onselect={() => picked(item.id)} />
		</div>
	{/each}
</div>
