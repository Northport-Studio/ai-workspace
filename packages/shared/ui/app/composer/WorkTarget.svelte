<script lang="ts" module>
	/** Where started work lands: "New project in <board>". */
	export interface WorkTargetOption {
		id: string;
		label: string;
	}
</script>

<script lang="ts">
	/* The work composer's target: the board a new project is made under. */
	import Icon from "../../Icon.svelte";
	import Menu from "../../controls/Menu.svelte";
	import MenuItem from "../../controls/MenuItem.svelte";

	interface Props {
		value: string | null;
		options: WorkTargetOption[];
		onchange: (id: string) => void;
		disabled?: boolean;
	}

	let { value, options, onchange, disabled = false }: Props = $props();
	let anchor = $state<HTMLElement | null>(null);
	const current = $derived(options.find((option) => option.id === value) ?? options[0]);
</script>

{#if current}
	<button
		type="button"
		aria-haspopup="menu"
		aria-expanded={!!anchor}
		disabled={disabled || options.length < 2}
		title="Where the project is made"
		class="inline-flex h-9 min-w-0 max-w-full flex-none items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-small text-fg enabled:hover:bg-surface-hover disabled:cursor-default"
		data-composer-target={current.id}
		onclick={(event) => (anchor = anchor ? null : event.currentTarget)}
	>
		<Icon name="layers" size={14} class="flex-none text-fg-muted" /><span class="min-w-0 truncate">{current.label}</span>{#if options.length > 1}<Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />{/if}
	</button>
	{#if anchor}
		<Menu {anchor} placement="top-end" width={280} label="Where the project is made" onclose={() => (anchor = null)}>
			{#each options as option (option.id)}
				<MenuItem onselect={() => ((anchor = null), onchange(option.id))}>
					{#snippet leading()}<Icon name={option.id === current.id ? "check" : "layers"} size={16} class="flex-none text-fg-muted" />{/snippet}
					<span data-composer-target-option={option.id}>{option.label}</span>
				</MenuItem>
			{/each}
		</Menu>
	{/if}
{/if}
