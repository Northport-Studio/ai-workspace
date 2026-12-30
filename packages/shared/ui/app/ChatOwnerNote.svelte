<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** Whose chat is open; null when that person's account is gone. */
		owner: string | null;
		/** The summary is being written: the button says so and waits. */
		busy?: boolean;
		/** Nothing can be started now (the runner is offline): the button is off. */
		disabled?: boolean;
		/** "Summarize and continue in a new chat". Without it the note only says whose chat it is. */
		oncontinue?: () => void;
	}

	let { owner, busy = false, disabled = false, oncontinue }: Props = $props();
</script>

<!-- In place of the composer on a chat someone else owns: only its owner carries it on. Anyone else starts a chat of
     their own from a summary of it, written by their own agent. -->
<div class="flex flex-col gap-[8px]" role="note" data-chat-owner-note>
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
		{owner ? `This is ${owner}'s chat. Only they can continue it.` : "This chat's owner is gone. It can be read, not continued."}
	</p>
	{#if oncontinue}
		<Button variant="primary" size="md" full loading={busy} disabled={disabled || busy} onclick={() => oncontinue()}>{busy ? "Summarizing…" : "Summarize and continue in a new chat"}</Button>
	{/if}
</div>
