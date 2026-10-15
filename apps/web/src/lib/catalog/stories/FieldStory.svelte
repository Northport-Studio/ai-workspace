<script lang="ts">
	import { TextArea, TextField } from "@yard/shared/ui";
	let { kind = "field", value = "Asset library", error = "", ...rest }: { kind?: "field" | "area"; value?: string; label?: string; placeholder?: string; prefix?: string; hint?: string; error?: string; mono?: boolean; disabled?: boolean; size?: "sm" | "md" | "lg" } = $props();
	let current = $state<string | null>(null);
	const shown = $derived(current ?? value);
</script>

{#if kind === "area"}
	<TextArea value={shown} label={rest.label} placeholder={rest.placeholder} disabled={rest.disabled} oninput={(v) => (current = v)} />
{:else}
	<TextField {...rest} error={error || null} value={shown} oninput={(v) => (current = v)} />
{/if}
