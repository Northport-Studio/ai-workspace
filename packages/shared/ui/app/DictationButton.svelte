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
		data-tip={busy ? "Transcribing…" : listening ? "Stop dictation" : "Dictate"}
		data-dictation={busy ? "busy" : listening ? "on" : "off"}
		{onclick}
		class={cx(
			"inline-grid size-8 flex-none place-items-center rounded-control border-none transition-colors duration-150",
			listening ? "bg-accent-subtle text-accent-text" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
		)}
	>
		{#if busy}<Spinner size={16} />{:else}<Icon name="mic" size={16} />{/if}
	</button>
{/if}
