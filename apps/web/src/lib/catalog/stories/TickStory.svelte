<script lang="ts">
	import { Checkbox, Toggle } from "@yard/shared/ui";
	let { kind = "checkbox", checked = true, label = "Notify me", disabled = false }: { kind?: "checkbox" | "toggle"; checked?: boolean; label?: string; disabled?: boolean } = $props();
	let current = $state<boolean | null>(null);
	const on = $derived(current ?? checked);
</script>

{#if kind === "toggle"}
	<span class="flex items-center gap-2 text-body"><Toggle checked={on} {label} {disabled} onchange={(v) => (current = v)} />{label}</span>
{:else}
	<Checkbox checked={on} {label} {disabled} onchange={(v) => (current = v)} />
{/if}
