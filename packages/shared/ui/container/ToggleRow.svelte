<script lang="ts">
	import Toggle from "../Toggle.svelte";

	interface Props {
		title: string;
		description?: string;
		checked: boolean;
		disabled?: boolean;
		onchange: (checked: boolean) => void;
	}

	let { title, description, checked, disabled = false, onchange }: Props = $props();
</script>

<div class="flex min-h-11 items-center gap-3 rounded-panel bg-bg-subtle px-3 py-2.5">
	<div class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class="text-body text-fg">{title}</span>
		{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
	</div>
	<Toggle {checked} label={title} {disabled} {onchange} />
</div>
