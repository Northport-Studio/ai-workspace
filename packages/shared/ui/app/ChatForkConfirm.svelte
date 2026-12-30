<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** Whose chat is open. */
		owner: string;
		/** Sending answers to the agent's questions: they go to a new chat that starts from a summary of this one. */
		answering?: boolean;
		busy?: boolean;
		oncancel: () => void;
		onconfirm: () => void;
	}

	let { owner, answering = false, busy = false, oncancel, onconfirm }: Props = $props();
</script>

<!-- Shown over the composer area on another person's chat, which only its owner carries on. "Start my own chat from
     this one": a new chat of the writer's own that quotes this one as text, no summary. Answering the agent's questions:
     the answers go to a new chat of the writer's own that starts from a summary their agent writes. -->
<div role="alertdialog" aria-labelledby="chat-fork-title" aria-describedby="chat-fork-text" class="relative flex flex-col gap-[10px] rounded-(--r-3) border border-line-strong bg-(--panel) p-[12px] shadow-overlay" data-chat-fork>
	<div class="flex flex-col gap-[4px]">
		<span id="chat-fork-title" class="text-(length:--text-md)/(--lh) font-semibold text-fg">This is {owner}'s chat</span>
		<span id="chat-fork-text" class="text-(length:--text-md)/(--lh) text-(--text-2)">
			{#if answering}
				Only {owner} can continue this chat. Your answers go to a new chat of your own, on your agent, which first summarizes {owner}'s chat so it knows the context.
			{:else}
				A new chat of your own starts, on your agent. {owner}'s messages so far are given to it as text, without a summary. Their agent session is not shared.
			{/if}
		</span>
	</div>
	<div class="flex flex-wrap items-center justify-end gap-[8px]">
		<Button variant="ghost" size="sm" disabled={busy} onclick={() => oncancel()}>Cancel</Button>
		<Button variant="primary" size="sm" loading={busy} onclick={() => onconfirm()}>{answering ? "Summarize and continue" : "Start my chat"}</Button>
	</div>
	<span class="absolute -bottom-[6px] right-[28px] h-[10px] w-[10px] rotate-45 border-b border-r border-line-strong bg-(--panel)" aria-hidden="true"></span>
</div>
