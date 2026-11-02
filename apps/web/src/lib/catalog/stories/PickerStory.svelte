<script lang="ts">
	import { Picker, type PickerItem } from "@yard/shared/ui";

	let { open = false, multi = false, search = false, items: kind = "models" }: { open?: boolean; multi?: boolean; search?: boolean; items?: string } = $props();

	const MODELS: PickerItem[] = [
		{ value: "opus", label: "Opus 5.5", provider: "claude", group: "Claude" },
		{ value: "sonnet", label: "Sonnet 5", provider: "claude", group: "Claude" },
		{ value: "gpt", label: "GPT-6.1", provider: "codex", group: "Codex" },
		{ value: "composer", label: "Composer 2", provider: "cursor", group: "Cursor" },
		{ value: "grok", label: "Grok 5", provider: "grok", hint: "Experimental", group: "Grok" },
	];
	const BRANCHES: PickerItem[] = [
		{ value: "main", label: "main", icon: "branch", mono: true },
		{ value: "uploads", label: "project/resumable-uploads", icon: "branch", mono: true },
		{ value: "old", label: "legacy/uploads", icon: "branch", mono: true, disabled: true, hint: "Already merged" },
	];
	const items = $derived(kind === "branches" ? BRANCHES : MODELS);
	let chosen = $state<string[]>(["opus"]);
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
</script>

<Picker {items} {multi} {search} label={kind === "branches" ? "Branch" : "Model"} value={multi ? chosen : (chosen[0] ?? null)} bind:open={shown} onchange={(_, values) => (chosen = values)} />
