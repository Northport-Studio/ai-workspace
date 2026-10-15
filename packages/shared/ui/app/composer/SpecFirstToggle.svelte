<script lang="ts">
	/* Work mode's "Create a spec first": on, the project writes a plan to edit before any code. */
	import Toggle from "../../Toggle.svelte";
	import { specFirstLine } from "./work.ts";

	interface Props {
		checked: boolean;
		onchange: (checked: boolean) => void;
		/** The line saying what Off and On do; a narrow box leaves it out. */
		line?: boolean;
		disabled?: boolean;
	}

	let { checked, onchange, line = true, disabled = false }: Props = $props();
</script>

<span class="inline-flex min-w-0 items-center gap-2" data-composer-spec-first={checked ? "on" : "off"}>
	<Toggle {checked} {disabled} label="Create a spec first" {onchange} />
	<button type="button" class="flex-none border-none bg-transparent p-0 text-small font-semibold text-fg" {disabled} onclick={() => onchange(!checked)}>Create a spec first</button>
	{#if line}<span class="min-w-0 truncate text-small text-fg-muted" data-composer-spec-line>{specFirstLine(checked)}</span>{/if}
</span>
