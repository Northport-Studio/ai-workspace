<script lang="ts">
	import { Checkbox, Toggle } from "@yard/shared/ui";
	let { kind = "checkbox", checked = true, mixed = false, label = "Notify me", disabled = false, focus = false }: { kind?: "checkbox" | "toggle"; checked?: boolean; mixed?: boolean; label?: string; disabled?: boolean; focus?: boolean } = $props();
	let current = $state<boolean | null>(null);
	const on = $derived(current ?? checked);
</script>

{#if kind === "toggle"}
	<span class="flex items-center gap-2 text-(length:--text-md)/(--lh)"><Toggle checked={on} {label} {disabled} onchange={(v) => (current = v)} />{label}</span>
{:else}
	<Checkbox checked={on} mixed={current === null && mixed} {label} {disabled} show={focus ? "focus" : undefined} onchange={(v) => (current = v)} />
{/if}
