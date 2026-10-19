<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "Show terminal": the bottom panel (a phone's sheet) on the agent's terminal. Without it the row only says where the agent runs. */
		onshow?: () => void;
		/** "End session": the CLI is stopped to free the runner; the next message starts it again. Only the chat's owner gets it. */
		onend?: () => void;
		/** The session is ending: End waits. */
		ending?: boolean;
	}

	let { onshow, onend, ending = false }: Props = $props();
</script>

<!-- Above the composer while a chat's agent runs as its own CLI in a terminal session: a button to the terminal, and
     End for its owner. The chat reads as any other; how sending works is not spelled out here. -->
<div role="status" aria-label="The agent runs in a terminal" class="flex flex-wrap items-center gap-[6px]" data-chat-terminal-banner>
	{#if onshow}
		<span data-chat-terminal-show>
			<Button variant="secondary" size="sm" onclick={() => onshow()}><Icon name="terminal" size={16} class="text-fg-muted" />Show terminal</Button>
		</span>
	{:else}
		<span class="flex items-center gap-[6px] text-small text-fg-muted"><Icon name="terminal" size={16} />Running in a terminal</span>
	{/if}
	{#if onend}<span data-chat-terminal-end><Button variant="ghost" size="sm" loading={ending} disabled={ending} onclick={() => onend()}>End session</Button></span>{/if}
</div>
