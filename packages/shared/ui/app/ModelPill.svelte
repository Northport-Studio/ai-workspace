<script lang="ts">
	/**
	 * The agent and model a request runs with, as a pill that opens the picker: in a composer's toolbar, and in a
	 * dialog that asks for no text (a spec block's "Write spec").
	 */
	import Icon from "../Icon.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";

	interface Props {
		/** The model. */
		label: string;
		/** The agent: its logo comes before the model's name. */
		provider?: string | null;
		disabled?: boolean;
		/** The picker hanging from it is open. */
		open?: boolean;
		onpick: (anchor: HTMLElement) => void;
		[key: `data-${string}`]: string | boolean | undefined;
	}

	let { label, provider, disabled = false, open, onpick, ...data }: Props = $props();
</script>

<button
	type="button"
	{disabled}
	aria-haspopup="dialog"
	aria-expanded={open}
	title="Choose the agent and model"
	{...data}
	onclick={(event) => onpick(event.currentTarget)}
	class="inline-flex h-8 min-w-0 max-w-[200px] items-center gap-1.5 truncate rounded-(--r-2) border border-line-strong bg-transparent px-2.5 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg"
>
	{#if provider}<AgentLogo {provider} size={16} />{/if}<span class="min-w-0 truncate font-medium text-fg">{label}</span><Icon name="chevron-down" size={12} class="flex-none" />
</button>
