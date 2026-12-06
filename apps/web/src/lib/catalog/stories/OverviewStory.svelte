<script lang="ts">
	import { OverviewTiles, PinnedGrid, ResourceCards, type MissingPinCard, type PinnedCard, type ResourceCard } from "@yard/shared/ui";

	interface Props {
		part?: "tiles" | "pinned" | "cards";
		empty?: boolean;
		canEdit?: boolean;
		/** The tiles, or Home's one line of links. */
		variant?: "tiles" | "line";
		/** Home's This week: values and details instead of counts. */
		stats?: boolean;
	}
	let { part = "pinned", empty = false, canEdit = true, variant = "tiles", stats = false }: Props = $props();
	let note = $state("nothing yet");

	const PINNED: PinnedCard[] = [
		{ key: "project:c1", title: "Feedback batch", detail: "Project · Working", icon: "layers", href: "#c1", ref: { kind: "project", id: "c1", label: "Feedback batch" } },
		{ key: "prototype:p1", title: "Combine nav prototype", detail: "Prototype · Round 2", icon: "square-dashed", href: "#p1", ref: { kind: "prototype", id: "p1", label: "Combine nav prototype" } },
		{ key: "repo:r1@pr:445", title: "#445 Right-click context menu", detail: "Pull request · atlas", icon: "pull-request", href: "#r1", ref: { kind: "repo", id: "r1", repoId: "r1", label: "Right-click context menu", ref: { type: "pr", name: "445", number: 445 } } },
		{ key: "doc:d1", title: "Release notes", detail: "Doc", icon: "file-text", href: "#d1", ref: { kind: "doc", id: "d1", label: "Release notes" } },
	];
	let removed = $state<string[]>([]);
	const pinned = $derived(empty ? [] : PINNED.filter((card) => !removed.includes(card.key)));
	const MISSING: MissingPinCard[] = [{ key: "block:b9", title: "Launch checklist", detail: "Can't be found", ref: { kind: "block", id: "b9", label: "Launch checklist" } }];
	const missing = $derived(empty ? [] : MISSING.filter((card) => !removed.includes(card.key)));
	const CARDS: ResourceCard[] = [
		{ id: "docs", label: "Docs", icon: "file-text", count: 12, rows: [{ key: "d1", title: "Release notes", detail: "Created yesterday", icon: "file-text", href: "#d1", ref: { kind: "doc", id: "d1", label: "Release notes" } }, { key: "d2", title: "Onboarding copy", detail: "Created Oct 30", icon: "file-text", href: "#d2", ref: { kind: "doc", id: "d2", label: "Onboarding copy" } }], all: { onselect: () => (note = "all docs") } },
		{ id: "repos", label: "Repositories", icon: "repo", count: 2, rows: [{ key: "r1", title: "northport/atlas", detail: "main · 4 open PRs · pushed 11 hours ago", icon: "repo", href: "#r1", ref: { kind: "repo", id: "r1", label: "atlas" } }], all: { href: "#repos" } },
		{ id: "files", label: "Files", icon: "folder", count: 18, rows: [{ key: "uploads/", title: "uploads/", detail: "Images and files people attached · 3", icon: "folder", href: "#uploads" }, { key: "u1", title: "uploads/hero-shot.png", icon: "image", href: "#u1" }], all: { href: "#files" } },
		{ id: "sheets", label: "Sheets", icon: "grid", count: 0, rows: [], empty: "No sheets yet" },
	];
</script>

<div class="flex w-full max-w-[1040px] flex-col gap-3 bg-bg p-4" data-overview-note={note}>
	{#if part === "tiles"}
		{#if stats}
			<OverviewTiles {variant} tiles={[{ id: "lines", count: 1514, value: "+1,204 −310", label: "lines changed", detail: "in 3 projects this week" }, { id: "time-to-done", count: 4, value: "2.5 days", label: "start to done", detail: "median of 4 projects, last 30 days" }, { id: "criteria", count: 17, value: "68%", label: "criteria met", detail: "17 of 25 in open projects" }, { id: "docs", count: 2, label: "docs written", detail: "this week" }]} onnavigate={(href) => (note = href)} />
		{:else}
			<OverviewTiles {variant} tiles={[{ id: "needs_you", count: empty ? 0 : 2, label: "need you", href: "#needs", tone: "warn" }, { id: "working", count: 3, label: "working", href: "#working" }, { id: "ready", count: 1, label: "ready to review", href: "#ready" }]} onnavigate={(href) => (note = href)} />
		{/if}
	{:else if part === "pinned"}
		<PinnedGrid items={pinned} {missing} {canEdit} onnavigate={(href) => (note = href)} ondrop={(refs, at) => (note = `pin ${refs.length} at ${at}`)} onunpin={(card) => (removed = [...removed, card.key])} />
	{:else}
		<ResourceCards cards={empty ? CARDS.map((card) => ({ ...card, count: 0, rows: [] })) : CARDS} onnavigate={(href) => (note = href)} />
	{/if}
</div>
