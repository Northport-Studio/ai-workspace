<script lang="ts">
	/*
	 * An edit an agent proposes to a doc: nothing changes in the doc until someone accepts. What goes and what comes in
	 * its place, Accept, Undo and Add to context. Stateless: the state comes in, what happens goes out.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "Edit to this doc", "Edit to Upload limits". */
		title: string;
		before: string;
		after: string;
		state: "proposed" | "accepted" | "undone";
		busy?: boolean;
		/** Who may not change the doc reads it, without the buttons. */
		canEdit?: boolean;
		onaccept?: () => void;
		onundo?: () => void;
		ondraft?: () => void;
	}

	let { title, before, after, state, busy = false, canEdit = true, onaccept, onundo, ondraft }: Props = $props();
	const WORD = { accepted: "Accepted", undone: "Undone", proposed: "" };
</script>

<div class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface" data-edit-proposal={state}>
	<div class="flex min-h-10 items-center gap-2 border-b border-line bg-bg-subtle px-3 text-small font-medium">
		<Icon name="pencil" size={14} class="flex-none" /><span class="min-w-0 flex-1 truncate">{title}</span>
		{#if WORD[state]}<span class="flex-none text-fg-muted" data-edit-state>{WORD[state]}</span>{/if}
	</div>
	<div class="whitespace-pre-wrap break-words px-3 py-2 text-small" data-edit-diff>
		{#if before}<del class="bg-danger-bg text-danger-text" data-edit-before>{before}</del>{" "}{/if}<ins class="bg-ok-bg text-fg no-underline" data-edit-after>{after}</ins>
	</div>
	{#if canEdit}
		<div class="flex flex-wrap items-center gap-1 border-t border-line px-3 py-2">
			{#if state === "proposed"}<span data-edit-accept><Button variant="secondary" size="sm" disabled={busy} onclick={onaccept}>Accept</Button></span>{/if}
			{#if state !== "undone"}<span data-edit-undo><Button variant="ghost" size="sm" disabled={busy} onclick={onundo}>Undo</Button></span>{/if}
			{#if ondraft}<span data-edit-draft><Button variant="ghost" size="sm" disabled={busy} onclick={ondraft}><Icon name="paperclip" size={14} />Add to context</Button></span>{/if}
		</div>
	{/if}
</div>
