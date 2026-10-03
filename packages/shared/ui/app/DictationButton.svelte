<script lang="ts">
	/* Starts and stops dictation into a composer. Not shown where the browser cannot listen. */
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		listening: boolean;
		supported: boolean;
		disabled?: boolean;
		onclick: () => void;
	}

	let { listening, supported, disabled = false, onclick }: Props = $props();
</script>

{#if supported}
	<button
		type="button"
		{disabled}
		aria-pressed={listening}
		aria-label={listening ? "Stop dictation" : "Dictate"}
		title={listening ? "Stop dictation" : "Dictate"}
		data-dictation={listening ? "on" : "off"}
		{onclick}
		class={cx(
			"relative flex-none rounded-[6px] border-none px-[6px] py-[4px] text-[12px] leading-none transition-colors duration-100",
			listening ? "bg-accent/16 text-accent" : "bg-transparent text-fg-3 hover:bg-white/4 hover:text-fg",
		)}
	>
		<Icon name="mic" size={14} />
		{#if listening}<span class="absolute right-[3px] top-[3px] h-[5px] w-[5px] animate-pulse rounded-full bg-accent"></span>{/if}
	</button>
{/if}
