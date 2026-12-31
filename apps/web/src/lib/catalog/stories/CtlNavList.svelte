<script lang="ts">
	import { IconButton, Icon, ListRow, ListSection, ProjectStateCard, type BoardView } from "@yard/shared/ui";

	let {
		kind = "ListRow",
		view = "canvas",
		compact = false,
		rowKind = "Spec",
		selected = false,
		depth = 0,
		expanded = false,
		mono = false,
		stateLabel = "Draft",
		detail = "",
		meta = "Alex, just now",
		rowTitle = "Add bulk select to the asset library",
		label = "Notes and files",
		count = 2,
		open = true,
		barState = "running",
		step = "Reading apps/api/src/auth/session.ts",
		blocks = 6,
		error = "The computer went offline while the agent was reading the repository.",
		title = "Merge queue API rate limit",
		status = "Needs input",
		statusTone = "warn",
		additions = 0,
		deletions = 0,
		action = "Answer",
		prominent = false,
		projectState = "Working",
	}: {
		kind?: string;
		view?: string;
		compact?: boolean;
		rowKind?: string;
		selected?: boolean;
		depth?: number;
		expanded?: boolean;
		mono?: boolean;
		stateLabel?: string;
		detail?: string;
		meta?: string;
		rowTitle?: string;
		label?: string;
		count?: number;
		open?: boolean;
		barState?: string;
		step?: string;
		blocks?: number;
		error?: string;
		title?: string;
		status?: string;
		statusTone?: string;
		additions?: number;
		deletions?: number;
		action?: string;
		prominent?: boolean;
		projectState?: string;
	} = $props();

	let current = $state<BoardView>("canvas");
	let isOpen = $state(true);
	$effect(() => {
		current = view as BoardView;
	});
	$effect(() => {
		isOpen = open;
	});

	const tone = $derived(statusTone as "ok");
	const card = $derived({
		title: "Collapsible sidebar and resizable panels",
		status: { label: projectState, tone: (projectState === "Done" ? "ok" : projectState === "Needs input" ? "warn" : "info") as "ok" },
		repo: { name: "ai-workspace", branch: "ctr/collapsible-sidebar" },
		steps: [
			{ text: "Read WorkspaceNav.svelte and the layout", state: "done" as const },
			{ text: "Add the rail and its toggle", state: "done" as const },
			{ text: "Add the resize handle", state: "active" as const },
			{ text: "Keep the width per person", state: "todo" as const },
			{ text: "Tests and a screenshot", state: "todo" as const },
		],
		agent: "Claude Code",
		additions: 214,
		deletions: 38,
		checks: { label: "Not run", tone: "neutral" as const },
		update: { when: "1m ago", text: "Rail and toggle work; adding a drag handle on the sidebar's right edge." },
		started: { by: "Henrik", when: "14m ago" },
	});
</script>

{#if kind === "ListRow"}
	<div role="tree" aria-label="Rows of a list" class="flex w-full {compact ? 'w-[260px]' : 'max-w-[640px]'} flex-col rounded-(--r-3) border border-line bg-(--panel)">
		<ListRow
			item={{ id: "row", title: rowTitle, kind: rowKind || undefined, mono, detail: detail || undefined, meta: compact ? undefined : meta || undefined, state: stateLabel ? { label: stateLabel, tone: "neutral" } : undefined, icon: compact ? "file-text" : undefined }}
			{selected}
			{depth}
			{compact}
			expanded={expanded ? true : undefined}
		/>
	</div>
{:else if kind === "ListSection"}
	<div class="w-full max-w-[560px]">
		<ListSection {label} {count} open={isOpen} ontoggle={() => (isOpen = !isOpen)} tree>
			<ListRow item={{ id: "a", title: "How we ship", kind: "Note", meta: "Alex, last week" }} />
			<ListRow item={{ id: "b", title: "brand-guidelines.pdf", kind: "File", meta: "Sam, 3 weeks ago" }} />
		</ListSection>
	</div>
{:else if kind === "ProjectStateCard"}
	<div class="w-[340px] overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel) shadow-overlay">
		<ProjectStateCard {...card} onopen={() => {}} />
	</div>
{/if}
