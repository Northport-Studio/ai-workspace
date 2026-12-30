<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** Descriptions of the unsaved changes, listed with commas. */
		changes: string[];
		/** Commit message typed so far. */
		message: string;
		busy?: boolean;
		/** Why it cannot be saved right now (the runner is offline): Save is disabled and this is said instead. */
		blocked?: string;
		oninput: (value: string) => void;
		onsave: () => void;
	}

	let { changes, message, busy = false, blocked, oninput, onsave }: Props = $props();
</script>

<div class="flex flex-col gap-2 whitespace-normal">
	<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Save to history, {changes.length} {changes.length === 1 ? "change" : "changes"}</span>
	<span class="break-words text-(length:--text-sm)/(--lh) text-fg">{changes.join(", ")}</span>
	<input
		value={message}
		placeholder="Describe this change (optional)"
		aria-label="Change description"
		disabled={busy}
		oninput={(e) => oninput(e.currentTarget.value)}
		onkeydown={(e) => {
			if (e.key === "Enter" && !e.isComposing && !blocked) onsave();
		}}
		class="h-9 rounded-(--r-2) border border-line-strong bg-(--panel) px-2.5 text-(length:--text-md)/(--lh) text-fg transition-colors duration-150 placeholder:text-(--text-2)"
	/>
	<div class="flex items-center justify-between gap-2.5">
		{#if blocked}
			<span class="min-w-0 text-(length:--text-sm)/(--lh) text-warn-text" data-save-blocked>{blocked}</span>
		{:else}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Autosaves 20s after you stop editing</span>
		{/if}
		<Button variant="primary" size="sm" disabled={!!blocked} loading={busy} title={blocked} onclick={() => onsave()}>Save</Button>
	</div>
</div>
