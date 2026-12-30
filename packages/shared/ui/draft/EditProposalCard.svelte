<script lang="ts">
	/*
	 * An agent's edits to a doc from one request, in the order it made them. Applied ones ("Edited this doc") have
	 * Undo; proposed ones change nothing until Accept (or Accept all, for several). Once nothing waits for a decision
	 * the card is one line, with Undo, and opens to show what changed. Stateless: the state comes in, what happens goes out.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	type State = "proposed" | "accepted" | "applied" | "undone";
	interface Edit {
		id: string;
		before: string;
		after: string;
		state: State;
	}

	interface Props {
		/** The doc, as the title says it: "this doc", "Upload limits". */
		doc: string;
		/** In the order the agent made them. */
		edits: Edit[];
		/** The id of the edit being decided, or "all". */
		busy?: string | null;
		/** Who may not change the doc reads it, without the buttons. */
		canEdit?: boolean;
		onaccept?: (id: string) => void;
		onacceptall?: () => void;
		onundo?: (id: string) => void;
		/** Undo on the card's line: these edits taken back, newest first. Without it, each goes to `onundo`. */
		onundoall?: (ids: string[]) => void;
		ondraft?: (id: string) => void;
	}

	let { doc, edits, busy = null, canEdit = true, onaccept, onacceptall, onundo, onundoall, ondraft }: Props = $props();

	const open = $derived(edits.filter((edit) => edit.state === "proposed"));
	const live = $derived(edits.filter((edit) => edit.state === "accepted" || edit.state === "applied"));
	const undone = $derived(edits.filter((edit) => edit.state === "undone").length);
	const many = $derived(edits.length > 1);
	const title = $derived(open.length ? (many ? `${edits.length} edits to ${doc}` : `Edit to ${doc}`) : many ? `Edited ${doc} (${edits.length} changes)` : `Edited ${doc}`);
	const word = $derived(open.length ? "" : undone === edits.length ? "Undone" : undone ? `${undone} of ${edits.length} undone` : edits.some((edit) => edit.state === "accepted") ? "Accepted" : "");
	/** What the card as a whole is: proposed while anything waits, undone when all is, else how it landed. */
	const overall = $derived<State>(open.length ? "proposed" : undone === edits.length ? "undone" : (live[0]?.state ?? "applied"));
	/** Decided cards are one line until opened. */
	let opened = $state(false);
	const expanded = $derived(open.length > 0 || opened);
	const working = $derived(busy !== null);

	/** Takes the request back: its edits in the doc, newest first. */
	function undoAll() {
		const ids = [...live].reverse().map((edit) => edit.id);
		if (onundoall) onundoall(ids);
		else for (const id of ids) onundo?.(id);
	}
</script>

<div class="flex min-w-0 flex-col overflow-hidden p-card" data-edit-proposal={overall} data-edit-count={edits.length}>
	<div class="flex min-h-10 items-center gap-2 bg-bg-subtle px-3 text-(length:--text-sm)/(--lh) font-medium" class:border-b={expanded} class:border-line={expanded}>
		{#if open.length}
			<Icon name="pencil" size={14} class="flex-none" /><span class="min-w-0 flex-1 truncate" data-edit-title>{title}</span>
		{:else}
			<button type="button" class="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={opened} onclick={() => (opened = !opened)} data-edit-toggle>
				<Icon name={opened ? "chevron-down" : "chevron-right"} size={14} class="flex-none text-(--text-2)" />
				<Icon name="pencil" size={14} class="flex-none" /><span class="min-w-0 flex-1 truncate" data-edit-title>{title}</span>
			</button>
		{/if}
		{#if word}<span class="flex-none text-(--text-2)" data-edit-state>{word}</span>{/if}
		{#if canEdit && !open.length && live.length}
			<span class="flex-none" data-edit-undo><Button variant="ghost" size="sm" disabled={working} onclick={undoAll}>Undo</Button></span>
		{/if}
	</div>
	{#if expanded}
		{#each edits as edit, index (edit.id)}
			<div class="flex min-w-0 flex-col" class:border-t={index > 0} class:border-line={index > 0} data-edit-item={edit.state}>
				<div class="whitespace-pre-wrap break-words px-3 py-2 text-(length:--text-sm)/(--lh)" class:opacity-60={edit.state === "undone"} data-edit-diff>
					{#if edit.before}<del class="bg-danger-bg text-danger-text" data-edit-before>{edit.before}</del>{" "}{/if}{#if edit.after}<ins class="bg-ok-bg text-fg no-underline" data-edit-after>{edit.after}</ins>{/if}
				</div>
				{#if canEdit && edit.state === "proposed"}
					<div class="flex flex-wrap items-center gap-1 px-3 pb-2">
						<span data-edit-accept><Button variant="secondary" size="sm" disabled={working} onclick={() => onaccept?.(edit.id)}>Accept</Button></span>
						<span data-edit-decline><Button variant="ghost" size="sm" disabled={working} onclick={() => onundo?.(edit.id)}>{many ? "Decline" : "Undo"}</Button></span>
						{#if ondraft}<span data-edit-draft><Button variant="ghost" size="sm" disabled={working} onclick={() => ondraft(edit.id)}><Icon name="paperclip" size={14} />Add to context</Button></span>{/if}
					</div>
				{:else if canEdit && many && (edit.state === "accepted" || edit.state === "applied")}
					<div class="flex flex-wrap items-center gap-1 px-3 pb-2">
						<span data-edit-undo-one><Button variant="ghost" size="sm" disabled={working} onclick={() => onundo?.(edit.id)}>Undo this one</Button></span>
					</div>
				{/if}
			</div>
		{/each}
		{#if canEdit && open.length > 1 && onacceptall}
			<div class="flex flex-wrap items-center gap-1 border-t border-line px-3 py-2">
				<span data-edit-accept-all><Button variant="secondary" size="sm" disabled={working} onclick={onacceptall}>Accept all</Button></span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">In the order they were made</span>
			</div>
		{/if}
	{/if}
</div>
