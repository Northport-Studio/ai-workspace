<script lang="ts">
	import { Button, NavItemMenu, type NavItemTarget } from "@yard/shared/ui";

	let { open = false, itemKind = "doc", composerOpen = true }: { kind?: string; open?: boolean; itemKind?: string; composerOpen?: boolean } = $props();

	let shown = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	let note = $state("nothing yet");
	$effect(() => {
		shown = open;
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

<span bind:this={anchor} class="inline-flex"><Button variant="secondary" onclick={() => (shown = !shown)}>Open the menu of a {itemKind}</Button></span>
<p class="mt-3 text-(length:--text-sm)/(--lh) text-(--text-2)">last: {note}</p>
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
