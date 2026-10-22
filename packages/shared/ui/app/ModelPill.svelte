<script lang="ts">
	/**
	 * The agent and model a request runs with, as a pill that opens the picker: in a composer's toolbar, and in a
	 * dialog that asks for no text (a spec block's "Write spec").
	 */
	import Icon from "../Icon.svelte";

	interface Props {
		label: string;
		disabled?: boolean;
		/** The picker hanging from it is open. */
		open?: boolean;
		onpick: (anchor: HTMLElement) => void;
		[key: `data-${string}`]: string | boolean | undefined;
	}

	let { label, disabled = false, open, onpick, ...data }: Props = $props();
</script>

<button
	type="button"
	{disabled}
	aria-haspopup="dialog"
	aria-expanded={open}
	title="Choose the agent and model"
	{...data}
	onclick={(event) => onpick(event.currentTarget)}
	class="inline-flex h-8 min-w-0 max-w-[200px] items-center gap-1 truncate rounded-control border border-line bg-transparent px-2.5 text-small text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg"
>
	<span class="min-w-0 truncate">{label}</span><Icon name="chevron-down" size={12} class="flex-none" />
</button>
