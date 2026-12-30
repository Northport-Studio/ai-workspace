<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "Show terminal": the bottom panel (a phone's sheet) on the agent's terminal. Without it the row only says where the agent runs. */
		onshow?: () => void;
		/** "End session": the CLI is stopped to free the runner; the next message starts it again. Only the chat's owner gets it. While pending, "Don't open". */
		onend?: () => void;
		/** The session is ending: End waits. */
		ending?: boolean;
		/** "Open in terminal" was asked while a turn runs: the session opens once the turn is over, carrying the conversation on. */
		pending?: boolean;
	}

	let { onshow, onend, ending = false, pending = false }: Props = $props();
</script>

<!-- Above the composer while a chat's agent runs as its own CLI in a terminal session: a button to the terminal, and
     End for its owner. The chat reads as any other; how sending works is not spelled out here. While the terminal
     waits for the running turn, one line says it opens when the turn is done. -->
{#if pending}
	<div role="status" aria-label="The terminal opens after this turn" class="flex flex-wrap items-center gap-[6px]" data-chat-terminal-banner data-chat-terminal-pending>
		<span class="flex items-center gap-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Icon name="square-terminal" size={16} />Terminal opens after this turn</span>
		{#if onend}<span data-chat-terminal-end><Button variant="ghost" size="sm" loading={ending} disabled={ending} onclick={() => onend()}>Don't open</Button></span>{/if}
	</div>
{:else}
	<div role="status" aria-label="The agent runs in a terminal" class="flex flex-wrap items-center gap-[6px]" data-chat-terminal-banner>
		{#if onshow}
			<span data-chat-terminal-show>
				<Button variant="secondary" size="sm" onclick={() => onshow()}><Icon name="square-terminal" size={16} class="text-(--text-2)" />Show terminal</Button>
			</span>
		{:else}
			<span class="flex items-center gap-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Icon name="square-terminal" size={16} />Running in a terminal</span>
		{/if}
		{#if onend}<span data-chat-terminal-end><Button variant="ghost" size="sm" loading={ending} disabled={ending} onclick={() => onend()}>End session</Button></span>{/if}
	</div>
{/if}
