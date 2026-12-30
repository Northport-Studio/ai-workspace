<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One row of the Linked panel: the other end of a link. */
	export interface LinkedRow {
		id: string;
		key: string;
		title: string;
		/** The kind in a word: "Doc", "Task", "File". */
		label: string;
		icon: IconName;
		/** The words around the mention, when it was a mention. */
		quote?: string | null;
		/** Who made it, for an attached row. */
		by?: string | null;
		/** Only attached rows can be detached. */
		detachable?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		outgoing: LinkedRow[];
		incoming: LinkedRow[];
		attached: LinkedRow[];
		loading?: boolean;
		canEdit?: boolean;
		/** Something dragged over the panel would be attached. */
		dropping?: boolean;
		onopen?: (row: LinkedRow) => void;
		ondetach?: (row: LinkedRow) => void;
		/** Opens the picker to attach something. */
		onattach?: () => void;
		ondragover?: (event: DragEvent) => void;
		ondragleave?: (event: DragEvent) => void;
		ondrop?: (event: DragEvent) => void;
		/** Something copied in the app pasted while the panel has focus: attached, as a drop would. */
		onpaste?: (event: ClipboardEvent) => void;
		/** The thing's comments, below the links. */
		comments?: Snippet;
		/**
		 * Whether you follow the thing (its changes and mentions show as unread for you): Subscribe or Unsubscribe at the
		 * top. Left out for what cannot be followed.
		 */
		subscribed?: boolean;
		/** Why you follow it, under the button: "You made it", "You were mentioned". */
		subscribedWhy?: string;
		onsubscribe?: (on: boolean) => void;
		class?: string;
	}

	let { outgoing, incoming, attached, loading = false, canEdit = false, dropping = false, onopen, ondetach, onattach, ondragover, ondragleave, ondrop, onpaste, comments, subscribed, subscribedWhy, onsubscribe, class: klass = "" }: Props = $props();
</script>

{#snippet rows(title: string, list: LinkedRow[], empty: string, attach: boolean)}
	<section class="flex flex-col gap-1" aria-label={title}>
		<header class="flex h-7 items-center justify-between">
			<h3 class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{title} <span class="text-fg-subtle">{list.length || ""}</span></h3>
			{#if attach && canEdit && onattach}
				<IconButton label="Attach something" size={24} variant="bare" onclick={onattach}><Icon name="plus" size={14} /></IconButton>
			{/if}
		</header>
		{#if list.length === 0}
			<p class="text-(length:--text-sm)/(--lh) text-fg-subtle">{loading ? "Loading…" : empty}</p>
		{:else}
			<ul class="flex flex-col">
				{#each list as row (row.id)}
					<li class="group flex min-h-8 items-center gap-2 rounded-(--r-2) px-1 hover:bg-(--hover)">
						<button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" onclick={() => onopen?.(row)} data-linked-key={row.key}>
							<Icon name={row.icon} size={14} class="flex-none text-(--text-2)" />
							<span class="min-w-0 flex-1">
								<span class="block truncate text-(length:--text-md)/(--lh)">{row.title}</span>
								{#if row.quote}<span class="block truncate text-(length:--text-sm)/(--lh) text-fg-subtle">“{row.quote}”</span>{/if}
							</span>
							<span class="flex-none text-(length:--text-sm)/(--lh) text-fg-subtle">{row.label}</span>
						</button>
						{#if row.detachable && canEdit && ondetach}
							<IconButton label={`Detach ${row.title}`} size={24} variant="bare" class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onclick={() => ondetach(row)}><Icon name="x" size={12} /></IconButton>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/snippet}

<div
	class={cx("flex flex-col gap-4 rounded-(--r-3) p-3", dropping && "outline-2 outline-dashed outline-accent", klass)}
	role="region"
	aria-label="Linked"
	data-linked-drop={ondrop ? "" : undefined}
	tabindex={onpaste ? -1 : undefined}
	{ondragover}
	{ondragleave}
	{ondrop}
	{onpaste}
>
	{#if subscribed !== undefined && onsubscribe}
		<header class="flex min-h-7 items-center justify-between gap-2" data-linked-subscription={subscribed ? "on" : "off"}>
			<p class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{subscribed ? (subscribedWhy ?? "You get its changes as unread") : "Not following"}</p>
			<Button variant="ghost" size="sm" onclick={() => onsubscribe(!subscribed)} data-linked-subscribe>
				<Icon name={subscribed ? "eye-off" : "bell"} size={14} />{subscribed ? "Unsubscribe" : "Subscribe"}
			</Button>
		</header>
	{/if}
	{@render rows("This links", outgoing, "Nothing mentioned yet.", false)}
	{@render rows("Links here", incoming, "Nothing links here yet.", false)}
	{@render rows("Attached", attached, canEdit ? "Drop anything here, or attach it." : "Nothing attached.", true)}
	{#if dropping}<p class="text-(length:--text-sm)/(--lh) text-info-text">Drop to attach</p>{/if}
	{#if comments}
		<section class="flex flex-col gap-1" aria-label="Comments">
			<h3 class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Comments</h3>
			{@render comments()}
		</section>
	{/if}
</div>
