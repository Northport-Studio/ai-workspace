<script lang="ts">
	/* Starts and stops dictation into a composer. Not shown where the browser cannot listen. */
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		listening: boolean;
		supported: boolean;
		/** A recording is being turned into text. */
		busy?: boolean;
		disabled?: boolean;
		onclick: () => void;
	}

	let { listening, supported, busy = false, disabled = false, onclick }: Props = $props();
</script>

{#if supported}
	<button
		type="button"
		disabled={disabled || busy}
		aria-pressed={listening}
		aria-busy={busy || undefined}
		aria-label={busy ? "Transcribing" : listening ? "Stop dictation" : "Dictate"}
		title={busy ? "Transcribing…" : listening ? "Stop dictation" : "Dictate"}
		data-dictation={busy ? "busy" : listening ? "on" : "off"}
		{onclick}
		class={cx(
			"relative flex-none rounded-control border-none px-[6px] py-[4px] text-small leading-none transition-colors duration-100",
			listening ? "bg-accent-subtle text-accent-text" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
		)}
	>
		{#if busy}<Spinner size={14} />{:else}<Icon name="mic" size={14} />{/if}
		{#if listening}<span class="absolute right-[3px] top-[3px] h-[5px] w-[5px] rounded-full bg-accent"></span>{/if}
	</button>
{/if}
