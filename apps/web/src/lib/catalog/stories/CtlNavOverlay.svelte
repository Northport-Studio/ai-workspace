<script lang="ts">
	import { Button, Composer, NavItemMenu, type ComposerChip, type NavItemTarget, type WorkMode } from "@yard/shared/ui";

	let {
		kind = "NavItemMenu",
		open = false,
		itemKind = "doc",
		composerOpen = true,
		text = "",
		mode = "work",
		specFirst = false,
		model = "Opus 5.5 · High",
		listening = false,
	}: { kind?: string; open?: boolean; itemKind?: string; composerOpen?: boolean; text?: string; mode?: string; specFirst?: boolean; model?: string; listening?: boolean } = $props();

	let shown = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	let note = $state("nothing yet");
	let value = $state("");
	let currentMode = $state<WorkMode>("work");
	let spec = $state(false);
	let chips = $state.raw<ComposerChip[]>([]);
	$effect(() => {
		shown = open;
	});
	$effect(() => {
		value = text;
	});
	$effect(() => {
		currentMode = mode as WorkMode;
	});
	$effect(() => {
		spec = specFirst;
	});
	$effect(() => {
		chips = [
			{ id: "dev", label: "Development", kind: "board", icon: "board" },
			{ id: "atlas", label: "northport/atlas", kind: "Repository", icon: "repo" },
		];
	});

	const TARGETS: NavItemTarget[] = [
		{ id: "d1", title: "Rethinking the board", kind: "doc", icon: "file-text", group: "Open now" },
		{ id: "d2", title: "Design 1: How to work", kind: "doc", icon: "file-text", group: "On Development" },
		{ id: "d3", title: "Design 3: References and tabs", kind: "doc", icon: "file-text", group: "On Development" },
	];
	const isDoc = $derived(itemKind === "doc");
	const icons = { doc: "file-text", prototype: "monitor", project: "layers", research: "search" } as const;
</script>

{#if kind === "NavItemMenu"}
	<span bind:this={anchor} class="inline-flex"><Button variant="secondary" onclick={() => (shown = !shown)}>Open the menu of a {itemKind}</Button></span>
	<p class="mt-3 text-small text-fg-muted">last: {note}</p>
	{#if shown}
		<NavItemMenu
			{anchor}
			kind={itemKind as "doc"}
			title="Design 2: Avoid and craft"
			icon={icons[itemKind as "doc"] ?? "file-text"}
			board="Development"
			references={6}
			onclose={() => (shown = false)}
			onstartwork={() => (note = "start work")}
			onnewchat={() => (note = "new chat")}
			onopenbeside={() => (note = "open beside")}
			onaddtocomposer={composerOpen ? () => (note = "add to the composer") : undefined}
			onmention={() => (note = "mention")}
			targets={isDoc ? TARGETS : undefined}
			onreference={(target) => (note = `reference in ${target.title}`)}
			oncopylink={() => (note = "copy link")}
			onrename={() => (note = "rename")}
			onduplicate={isDoc ? () => (note = "duplicate") : undefined}
			ontick={isDoc ? () => (note = "tick") : undefined}
			onarchive={() => (note = "archive")}
			ondelete={() => (note = "delete")}
		/>
	{/if}
{:else}
	<div class="w-full max-w-[880px]">
		<Composer
			variant="work"
			{value}
			placeholder="Describe it. Paste, write, drop files, or @ a doc or repo."
			attachments={[]}
			oninput={(v) => (value = v)}
			onsend={() => (note = `started as ${currentMode}`)}
			onattach={(files) => (note = `attach ${files.length}`)}
			onremoveattachment={() => {}}
			mode={currentMode}
			onmode={(m) => (currentMode = m)}
			specFirst={spec}
			onspecfirst={(on) => (spec = on)}
			target={{ value: "dev", options: [{ id: "dev", label: "New project in Development" }, { id: "mkt", label: "New project in Marketing" }], onchange: (id) => (note = `target ${id}`) }}
			{chips}
			onremovechip={(id) => (chips = chips.filter((chip) => chip.id !== id))}
			onaddchip={() => (note = "add context")}
			modelLabel={model}
			onpickmodel={() => (note = "pick model")}
			dictation={{ listening, supported: true, ontoggle: () => (note = "dictate") }}
		/>
		<p class="mt-2 text-small text-fg-muted">last: {note}</p>
	</div>
{/if}
