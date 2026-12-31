<script lang="ts" module>
	/** Someone with the workspace open, for the top bar's faces. */
	export interface PresencePerson {
		id: string;
		name: string;
		/** Their role here: "Editor", "Viewer". */
		role?: string;
		/** Where they are: "On a canvas", "In project rethinking-the-docs". */
		where?: string;
		/** Where "Go to" takes you: the page they are on. */
		href?: string;
		/** The signed-in person: no hover card, listed last. */
		you?: boolean;
	}
</script>

<script lang="ts">
	import { portal } from "../anchor.ts";
	import Avatar from "../Avatar.svelte";
	import Button from "../Button.svelte";
	import Dot from "../Dot.svelte";
	import { floating } from "../controls/floating.ts";
	import Icon from "../Icon.svelte";
	import Sheet from "./Sheet.svelte";

	interface Props {
		people: PresencePerson[];
		/** Faces before "+N". */
		max?: number;
		/** "Invite people", at the foot of the phone's sheet. */
		oninvite?: () => void;
		/** A phone: one face and the count in a pill that opens "Here now". */
		phone?: boolean;
		/** The phone's "Here now" sheet, or the desktop's full list, is open. */
		open: boolean;
		ontoggle: (open: boolean) => void;
	}

	let { people, max = 4, oninvite, phone = false, open, ontoggle }: Props = $props();

	const others = $derived(people.filter((p) => !p.you));
	const shown = $derived(people.slice(0, max));
	const extra = $derived(Math.max(0, people.length - max));

	// The hover card: opens a moment after the pointer (or focus) rests on a face, stays while the pointer is over it.
	let hovered = $state<{ person: PresencePerson; anchor: HTMLElement } | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function enter(person: PresencePerson, anchor: HTMLElement) {
		clearTimeout(timer);
		if (person.you) return;
		timer = setTimeout(() => (hovered = { person, anchor }), hovered ? 0 : 250);
	}
	function leave() {
		clearTimeout(timer);
		timer = setTimeout(() => (hovered = null), 200);
	}
	function keep() {
		clearTimeout(timer);
	}

	let moreAnchor = $state<HTMLButtonElement | null>(null);
</script>

{#snippet face(person: PresencePerson, size: number)}
	<span class="relative flex flex-none">
		<Avatar name={person.name} seed={person.id} {size} ring />
		<Dot tone="ok" size={10} class="absolute -bottom-0.5 -right-0.5 border-2 border-bg" />
	</span>
{/snippet}

{#snippet personCard(person: PresencePerson)}
	<div class="flex flex-col gap-3" data-person-card={person.id}>
		<div class="flex items-center gap-3">
			<Avatar name={person.name} seed={person.id} size={48} />
			<div class="min-w-0 flex-1">
				<p class="m-0 truncate font-semibold text-fg">{person.name}</p>
				<div class="mt-1 flex flex-wrap gap-1.5">
					<span class="inline-flex h-6 items-center rounded-(--r-2) bg-ok-bg px-2 text-(length:--text-sm)/(--lh) font-medium text-ok-text">Online</span>
					{#if person.role}<span class="inline-flex h-6 items-center rounded-(--r-2) bg-(--hover) px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{person.role}</span>{/if}
				</div>
			</div>
		</div>
		{#if person.where}
			<p class="m-0 flex items-start gap-2 rounded-(--r-2) bg-bg-subtle p-2.5 text-(length:--text-sm)/(--lh) text-fg"><Icon name="mouse-pointer-2" size={14} class="mt-0.5 flex-none text-(--text-2)" />{person.where}</p>
		{/if}
		{#if person.href}
			<Button variant="secondary" size="md" href={person.href} onclick={() => ((hovered = null), ontoggle(false))}><Icon name="mouse-pointer-2" size={16} />Go to {person.name.split(" ")[0]}</Button>
		{/if}
	</div>
{/snippet}

{#if phone}
	<button
		type="button"
		class="flex h-(--row-touch) min-w-(--row-touch) flex-none items-center justify-center gap-1.5 rounded-full border-none bg-transparent px-1 hover:bg-(--hover)"
		aria-label="{people.length} here now"
		aria-haspopup="dialog"
		aria-expanded={open}
		data-presence
		onclick={() => ontoggle(!open)}
	>
		{#if others[0]}{@render face(others[0], 24)}{:else}<Icon name="users" size={18} class="text-(--text-2)" />{/if}
		<span class="grid h-7 min-w-7 place-items-center rounded-full bg-(--press) px-2 text-(length:--text-sm)/(--lh) font-medium text-fg">{people.length}</span>
	</button>
	{#if open}
		<Sheet title="Here now · {people.length}" placement="bottom" onclose={() => ontoggle(false)} data={{ "data-presence-sheet": "" }}>
			<ul class="m-0 flex list-none flex-col gap-1 p-0 px-2 pb-2">
				{#each [...others, ...people.filter((p) => p.you)] as person (person.id)}
					<li class="flex items-center gap-3 rounded-(--r-2) px-2 py-2">
						{@render face(person, 36)}
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="truncate font-medium text-fg">{person.name}{#if person.you}<span class="font-normal text-(--text-2)">&nbsp;(you)</span>{/if}{#if person.role}<span class="font-normal text-(--text-2)">&nbsp;· {person.role}</span>{/if}</span>
							{#if person.where}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{person.where}</span>{/if}
						</span>
						{#if person.href && !person.you}
							<a href={person.href} class="flex min-h-11 flex-none items-center gap-1.5 rounded-(--r-2) border border-line-strong px-3 text-(length:--text-sm)/(--lh) font-medium text-fg no-underline" onclick={() => ontoggle(false)}>Go to</a>
						{/if}
					</li>
				{/each}
			</ul>
			{#snippet footer()}
				{#if oninvite}<Button variant="secondary" size="md" class="h-11 flex-1" onclick={() => (ontoggle(false), oninvite())}><Icon name="users" size={16} />Invite people</Button>{/if}
			{/snippet}
		</Sheet>
	{/if}
{:else}
	<div class="flex flex-none items-center pr-1" data-presence>
		{#each shown as person, i (person.id)}
			<button
				type="button"
				class="relative flex rounded-full border-none bg-transparent p-0"
				style={i > 0 ? "margin-left:-6px" : ""}
				aria-label={person.you ? `${person.name} (you)` : person.name}
				data-presence-person={person.id}
				onmouseenter={(e) => enter(person, e.currentTarget)}
				onmouseleave={leave}
				onfocus={(e) => enter(person, e.currentTarget)}
				onblur={leave}
				onclick={(e) => !person.you && (hovered = { person, anchor: e.currentTarget })}
			>
				{@render face(person, 28)}
			</button>
		{/each}
		{#if extra > 0}
			<button bind:this={moreAnchor} type="button" class="ml-1 h-8 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="{extra} more here" aria-expanded={open} onclick={() => ontoggle(!open)}>+{extra}</button>
		{/if}
	</div>
	{#if hovered}
		<div
			use:portal
			use:floating={{ anchor: hovered.anchor, placement: "bottom-start", gap: 10, onoutside: () => (hovered = null), onescape: () => (hovered = null) }}
			role="dialog"
			aria-label={hovered.person.name}
			tabindex="-1"
			class="z-[70] w-[300px] rounded-(--r-3) border border-line bg-(--panel) p-4 text-fg shadow-overlay"
			onmouseenter={keep}
			onmouseleave={leave}
		>
			{@render personCard(hovered.person)}
		</div>
	{/if}
	{#if open && moreAnchor}
		<div
			use:portal
			use:floating={{ anchor: moreAnchor, placement: "bottom-end", gap: 10, onoutside: () => ontoggle(false), onescape: () => ontoggle(false) }}
			role="dialog"
			aria-label="Here now"
			tabindex="-1"
			class="z-[70] flex max-h-[420px] w-[320px] flex-col overflow-y-auto rounded-(--r-3) border border-line bg-(--panel) p-2 text-fg shadow-overlay"
		>
			<p class="m-0 px-2 pb-1 pt-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Here now · {people.length}</p>
			{#each people as person (person.id)}
				<svelte:element this={person.href && !person.you ? "a" : "div"} href={person.href && !person.you ? person.href : undefined} class="flex items-center gap-3 rounded-(--r-2) px-2 py-2 text-fg no-underline hover:bg-(--hover)" onclick={() => ontoggle(false)} role={person.href && !person.you ? undefined : "presentation"}>
					{@render face(person, 28)}
					<span class="flex min-w-0 flex-1 flex-col">
						<span class="truncate font-medium">{person.name}{#if person.you}<span class="font-normal text-(--text-2)">&nbsp;(you)</span>{/if}</span>
						{#if person.where}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{person.where}</span>{/if}
					</span>
				</svelte:element>
			{/each}
		</div>
	{/if}
{/if}
