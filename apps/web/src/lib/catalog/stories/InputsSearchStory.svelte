<script lang="ts">
	import { SearchField, type SearchToken } from "@yard/shared/ui";

	let { value = "", tokens = true, shortcut = "⌘K", large = false, focus = false }: { value?: string; tokens?: boolean; shortcut?: string; large?: boolean; focus?: boolean } = $props();

	// ui-state: the story's own text and filters, so it can be typed in; a changed arg starts it over.
	let typed = $state<string | null>(null);
	// ui-state: the filters removed in the story.
	let removed = $state<string[]>([]);
	const all: SearchToken[] = [
		{ key: "status", value: "open" },
		{ key: "assignee", value: "Mira" },
	];
	const shown = $derived(tokens ? all.filter((t) => !removed.includes(t.key)) : []);
</script>

<SearchField value={typed ?? value} onchange={(v) => (typed = v)} tokens={shown} onremovetoken={(key) => (removed = [...removed, key])} shortcut={shortcut || undefined} size={large ? "lg" : "md"} show={focus ? "focus" : undefined} placeholder="Search issues" />
