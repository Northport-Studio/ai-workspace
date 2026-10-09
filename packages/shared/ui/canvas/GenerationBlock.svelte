<script lang="ts">
	/*
	 * A connected service's generation while it runs, on the canvas: which service, the prompt, and a spinner. When
	 * it failed, the service's reason instead, in red. The image or video takes its place once it is there.
	 */
	import Spinner from "../Spinner.svelte";

	interface Props {
		/** The service's name, e.g. `Luma`. */
		provider: string;
		prompt: string;
		/** Why it failed; unset while it runs. */
		error?: string | null;
	}

	let { provider, prompt, error = null }: Props = $props();
</script>

<div class="flex h-full flex-col gap-[7px] rounded-panel border border-line bg-surface p-[8px] leading-[normal]" data-generation={error ? "failed" : "running"}>
	<div class="placeholder-stripes relative grid min-h-[72px] flex-1 place-items-center overflow-hidden rounded-control px-[12px] py-[10px]">
		{#if error}
			<span class="text-center text-small text-danger-text" data-generation-error>{error}</span>
		{:else}
			<span class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner size={10} />Generating with {provider}…</span>
		{/if}
	</div>
	<span class="flex flex-none flex-col gap-[2px]">
		<span class="font-mono text-small text-fg-muted">{provider}{error ? " · failed" : ""}</span>
		<span class="line-clamp-2 text-small text-fg">{prompt}</span>
	</span>
</div>
