<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** Whose chat is open. */
		owner: string;
		/** Sending answers to the agent's questions rather than a typed message. */
		answering?: boolean;
		busy?: boolean;
		oncancel: () => void;
		onconfirm: () => void;
	}

	let { owner, answering = false, busy = false, oncancel, onconfirm }: Props = $props();
</script>

<!-- Shown over the composer when someone chooses "Start my own chat" on another person's chat: the message goes to a
     new chat of the writer's own, which quotes this one as text, instead of carrying this one on. -->
<div role="alertdialog" aria-labelledby="chat-fork-title" aria-describedby="chat-fork-text" class="relative flex flex-col gap-[10px] rounded-panel border border-accent bg-surface p-[12px] shadow-overlay" data-chat-fork>
	<div class="flex flex-col gap-[4px]">
		<span id="chat-fork-title" class="text-small font-semibold text-fg">This is {owner}'s chat</span>
		<span id="chat-fork-text" class="text-small text-fg-muted">
			{answering ? "Your answers go" : "Your message goes"} to a new chat of your own, on your agent. {owner}'s messages so far are given to it as text, so it knows the context. Their agent session is not shared.
		</span>
	</div>
	<div class="flex flex-wrap items-center justify-end gap-[8px]">
		<Button variant="ghost" size="sm" disabled={busy} onclick={() => oncancel()}>Cancel</Button>
		<Button variant="primary" size="sm" class="!px-[12px]" loading={busy} onclick={() => onconfirm()}>Start my chat</Button>
	</div>
	<span class="absolute -bottom-[6px] right-[28px] h-[10px] w-[10px] rotate-45 border-b border-r border-accent bg-surface" aria-hidden="true"></span>
</div>
