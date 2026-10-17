<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "Show terminal": the bottom panel (a phone's sheet) on the agent's terminal. Without it there is no button. */
		onshow?: () => void;
		/** "End session": the CLI is stopped to free the runner; the next message starts it again. Only the chat's owner gets it. */
		onend?: () => void;
		/** The session is ending: End waits. */
		ending?: boolean;
	}

	let { onshow, onend, ending = false }: Props = $props();
</script>

<!-- Above the composer while a chat's agent runs as its own CLI in a terminal session: what is sent here is typed into
     it, and closing the terminal leaves it running. Its owner ends it here; everyone else may watch it. -->
<div role="status" class="flex flex-wrap items-center gap-x-[10px] gap-y-[6px] rounded-panel border border-line bg-surface-hover py-[6px] pl-[10px] pr-[6px]" data-chat-terminal-banner>
	<span class="flex min-w-0 flex-[1_1_200px] items-start gap-[8px] text-small text-fg">
		<Icon name="terminal" size={16} class="mt-[2px] flex-none text-info-text" />
		<span class="min-w-0">Live in the terminal — messages here are typed into it, and it keeps running when the terminal is closed</span>
	</span>
	{#if onshow || onend}
		<span class="ml-auto flex flex-none items-center gap-[6px]">
			{#if onshow}<span data-chat-terminal-show><Button variant="secondary" size="sm" onclick={() => onshow()}>Show terminal</Button></span>{/if}
			{#if onend}<span data-chat-terminal-end><Button variant="ghost" size="sm" loading={ending} disabled={ending} onclick={() => onend()}>End session</Button></span>{/if}
		</span>
	{/if}
</div>
