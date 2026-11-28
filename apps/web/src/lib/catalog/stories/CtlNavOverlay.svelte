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
	const ATTACH: NavItemTarget[] = [
		{ id: "context", title: "Your context", kind: "view", icon: "paperclip", group: "", detail: "" },
		{ id: "p1", title: "Resumable uploads", kind: "project", icon: "layers", group: "Projects" },
		...TARGETS.map((target) => ({ ...target, group: "Docs" })),
	];
	const isDoc = $derived(itemKind === "doc");
	const details = $derived(
		itemKind === "project"
			? { facts: [{ label: "Status", value: "Working" }, { label: "Plan", value: "step 3 of 5" }, { label: "Repositories", value: "northport/atlas" }, { label: "Started", value: "Sam, 2h ago" }] }
			: itemKind === "doc"
				? { summary: "How the board, references and tabs fit together, and what we drop from the first design.", facts: [{ label: "Created", value: "3d ago" }] }
				: { facts: [] },
	);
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
			references={6}
			summary={details.summary}
			facts={details.facts}
			href="#open-in-new-tab"
			attachTargets={ATTACH}
			onattach={(target) => (note = `attach to ${target.title}`)}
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
			variant="start"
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
