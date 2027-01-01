<script lang="ts">
	import { Checkbox, Switch, Toggle } from "@yard/shared/ui";
	/** Both controls take `label` as their accessible name only; the story draws the visible words next to them, as callers do. */
	let { kind = "checkbox", checked = true, mixed = false, label = "Notify me", disabled = false, focus = false, show = "" }: { kind?: "checkbox" | "toggle" | "switch"; checked?: boolean; mixed?: boolean; label?: string; disabled?: boolean; focus?: boolean; show?: "" | "hover" | "focus" } = $props();
	let current = $state<boolean | null>(null);
	const on = $derived(current ?? checked);
</script>

{#if kind === "switch"}
	<span class="flex items-center gap-2 text-(length:--text-md)/(--lh)"><Switch checked={on} {label} {disabled} show={show || (focus ? "focus" : undefined)} onchange={(v) => (current = v)} />{label}</span>
{:else if kind === "toggle"}
	<span class="flex items-center gap-2 text-(length:--text-md)/(--lh)"><Toggle checked={on} {label} {disabled} show={show || (focus ? "focus" : undefined)} onchange={(v) => (current = v)} />{label}</span>
{:else}
	<span class="flex items-center gap-2 text-(length:--text-md)/(--lh)"><Checkbox checked={on} mixed={current === null && mixed} {label} {disabled} show={focus ? "focus" : undefined} onchange={(v) => (current = v)} />{label}</span>
{/if}
