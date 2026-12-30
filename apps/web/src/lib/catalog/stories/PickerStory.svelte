<script lang="ts">
	import { Picker, type PickerItem } from "@yard/shared/ui";
	import CanvasPickerStory from "./CanvasPickerStory.svelte";

	let {
		open = false,
		multi = false,
		search = false,
		items: kind = "models",
		inline = false,
		chosen: chosenArg = "opus",
		query: queryArg = "",
		loading = false,
		error = "",
		active: activeArg = "",
		busy = "",
		state: listState = "list",
	}: {
		open?: boolean;
		multi?: boolean;
		search?: boolean;
		items?: string;
		/** The list stands in place, as a page or a panel shows it, instead of hanging from its button. */
		inline?: boolean;
		/** What is chosen, comma-separated. */
		chosen?: string;
		/** Typed in the search: the story filters, as a host with `onquery` does. */
		query?: string;
		loading?: boolean;
		error?: string;
		/** The row the keys highlight (`activeId`): the caret stays in the search, arrows move it. */
		active?: string;
		/** The row being acted on (`busyId`): a branch checking out. */
		busy?: string;
		/** The canvas lists (`references`, `repositories`): which of their states. */
		state?: string;
	} = $props();

	const MODELS: PickerItem[] = [
		{ value: "opus", label: "Opus 5.5", provider: "claude", group: "Claude" },
		{ value: "sonnet", label: "Sonnet 5", provider: "claude", group: "Claude" },
		{ value: "gpt", label: "GPT-6.1", provider: "codex", group: "Codex" },
		{ value: "composer", label: "Composer 2", provider: "cursor", group: "Cursor" },
		{ value: "grok", label: "Grok 5", provider: "grok", hint: "Experimental", group: "Grok" },
	];
	const BRANCHES: PickerItem[] = [
		{ value: "main", label: "main", icon: "git-branch", mono: true, tags: ["default"] },
		{ value: "uploads", label: "project/resumable-uploads", icon: "git-branch", mono: true, hint: "3h ago · resumable uploads", tags: ["PR #176"] },
		{ value: "old", label: "legacy/uploads", icon: "git-branch", mono: true, disabled: true, hint: "Already merged" },
	];
	const AREAS = ["assets", "users", "billing", "search", "canvas", "settings", "auth", "monitors"];
	const FILES: PickerItem[] = AREAS.flatMap((area) =>
		["index.ts", "store.svelte.ts", "List.svelte", "Row.svelte", "api.ts"].map((name) => ({ value: `${area}/${name}`, label: `src/${area}/${name}`, icon: "file" as const, mono: true, group: area })),
	);
	const all = $derived(kind === "branches" ? BRANCHES : kind === "many" ? FILES : MODELS);
	const LABEL: Record<string, string> = { models: "Model", branches: "Branch", many: "File" };

	let chosen = $state<string[]>([]);
	let query = $state("");
	let activeId = $state("");
	let shown = $state(false);
	// The story's args seed what a host would keep; picking and typing change them from there.
	$effect(() => {
		chosen = chosenArg ? chosenArg.split(",").map((one) => one.trim()) : [];
	});
	$effect(() => {
		query = queryArg;
	});
	$effect(() => {
		activeId = activeArg;
	});
	$effect(() => {
		shown = open;
	});
	const needle = $derived(query.trim().toLowerCase());
	const items = $derived(loading || error ? [] : needle ? all.filter((item) => `${item.label} ${item.hint ?? ""}`.toLowerCase().includes(needle)) : all);
</script>

{#if kind === "references" || kind === "repositories"}
	<!-- The lists the canvas opens on Picker's rows (referenceRows, repoRows). -->
	<CanvasPickerStory {kind} state={listState} />
{:else}
<div class={inline ? "w-[300px] overflow-hidden rounded-(--r-3) border border-line bg-(--panel)" : "contents"}>
	<Picker
		{items}
		{multi}
		{search}
		{inline}
		{loading}
		label={LABEL[kind] ?? "Model"}
		value={multi ? chosen : (chosen[0] ?? null)}
		bind:open={shown}
		onchange={(_, values) => (chosen = values)}
		{query}
		onquery={(typed) => (query = typed)}
		count={search}
		empty={needle ? `No ${(LABEL[kind] ?? "item").toLowerCase()} matches “${query.trim()}”` : "Nothing here yet"}
		loadingText={kind === "branches" ? "Loading branches…" : kind === "many" ? "Loading files…" : "Loading models…"}
		error={error || null}
		busyId={busy || undefined}
		activeId={activeArg ? activeId : undefined}
		onactive={activeArg ? (value) => (activeId = value) : undefined}
		searchMono={kind !== "models"}
		placeholder={kind === "many" ? "Search files" : "Search"}
	/>
</div>
{/if}
