<script lang="ts">
	import type { ReviewGroup } from "@yard/shared/contract";
	import { BeforeDeployCard, ChangeDetailPanel, EverythingElse, ReadFirstList, ReviewHeadline, ReviewKind, ReviewLedger, ReviewMeaning, StructureDiff, WhatChangedCard, type StructureMode } from "@yard/shared/ui";
	import { demoDigest, demoExplanations } from "../review-demo.ts";

	let {
		kind = "ReviewKind",
		label = "Behaviour changed",
		tone = "",
		newFiles = 4,
		copied = false,
		mode = "structure",
		view = "meaning",
		meaning = "snapshot",
		openRow = true,
		readOne = true,
		groupOpen = "folded",
		inline = false,
		selectedRow = true,
	}: {
		kind?: string;
		label?: string;
		tone?: string;
		newFiles?: number;
		copied?: boolean;
		mode?: string;
		view?: string;
		meaning?: string;
		openRow?: boolean;
		readOne?: boolean;
		groupOpen?: string;
		inline?: boolean;
		selectedRow?: boolean;
	} = $props();

	const changes = demoDigest.changes;
	const readFirst = changes.filter((c) => c.group === "readFirst").slice(0, 4);
	const resolve = changes.find((c) => c.kind.startsWith("Extracted"))!;
	const snapshot = changes.find((c) => c.meaning?.type === "snapshot")!;
	const lockfile = changes.find((c) => c.meaning?.type === "lockfile")!;
	const renames = changes.find((c) => c.meaning?.type === "renames")!;

	let reads = $state<Record<string, string>>({});
	$effect(() => {
		reads = readOne ? { [resolve.id]: "2026-10-14T10:00:00Z" } : {};
	});
	let open = $state<string | null>(null);
	$effect(() => {
		open = openRow ? resolve.id : null;
	});
	let selected = $state<string | null>(null);
	$effect(() => {
		selected = selectedRow ? resolve.id : null;
	});
	let structure = $state<StructureMode>("structure");
	$effect(() => {
		structure = mode as StructureMode;
	});
	let groups = $state<ReviewGroup[]>([]);
	$effect(() => {
		groups = groupOpen ? [groupOpen as ReviewGroup] : [];
	});
	let openFold = $state<string | null>(snapshot.id);
	let detailView = $state<"meaning" | "lines">("meaning");
	$effect(() => {
		detailView = view as "meaning" | "lines";
	});
	let isCopied = $state(false);
	$effect(() => {
		isCopied = copied;
	});
	const read = (id: string, value: boolean) => {
		const next = { ...reads };
		if (value) next[id] = new Date().toISOString();
		else delete next[id];
		reads = next;
	};
	const shown = $derived(meaning === "lockfile" ? lockfile : meaning === "renames" ? renames : snapshot);
</script>

<div class="w-full max-w-[1000px]">
	{#if kind === "ReviewKind"}
		<ReviewKind {label} tone={(tone || undefined) as "ok"} />
	{:else if kind === "ReviewHeadline"}
		<ReviewHeadline stats={demoDigest.stats} {newFiles} />
	{:else if kind === "WhatChangedCard"}
		<WhatChangedCard explanations={demoExplanations} onchange={() => {}} />
	{:else if kind === "BeforeDeployCard"}
		<BeforeDeployCard items={demoDigest.setup} copied={isCopied} oncopy={() => (isCopied = true)} />
	{:else if kind === "StructureDiff"}
		<StructureDiff hunks={resolve.hunks} mode={structure} onmode={(m) => (structure = m)} />
	{:else if kind === "ReadFirstList"}
		<ReadFirstList changes={readFirst} sentences={demoExplanations.perChange} {reads} {open} ontoggle={(id) => (open = open === id ? null : id)} onread={read}>
			{#snippet detail(change)}<ChangeDetailPanel {change} inline read={!!reads[change.id]} mode={structure} onmode={(m) => (structure = m)} onread={(v) => read(change.id, v)} onask={() => {}} onplain={() => {}} />{/snippet}
		</ReadFirstList>
	{:else if kind === "EverythingElse"}
		<EverythingElse {changes} open={groups} ontoggle={(g) => (groups = groups.includes(g) ? groups.filter((x) => x !== g) : [...groups, g])} openChange={openFold} onchange={(id) => (openFold = openFold === id ? null : id)}>
			{#snippet detail(change)}<ChangeDetailPanel {change} inline read={false} mode={structure} onmode={(m) => (structure = m)} view={detailView} onview={(v) => (detailView = v)} onplain={() => {}} />{/snippet}
		</EverythingElse>
	{:else if kind === "ReviewMeaning"}
		<ReviewMeaning meaning={shown.meaning!} proof={meaning === "renames" ? null : shown.proof} />
	{:else if kind === "ReviewLedger"}
		<ReviewLedger {changes} sentences={demoExplanations.perChange} {reads} {selected} onselect={(id) => (selected = id)} onread={read} onsetup={() => {}} />
	{:else}
		<ChangeDetailPanel change={resolve} sentence={demoExplanations.perChange[resolve.id]} {inline} read={!!reads[resolve.id]} mode={structure} onmode={(m) => (structure = m)} onread={(v) => read(resolve.id, v)} onask={() => {}} onplain={() => {}} onclose={() => {}} />
	{/if}
</div>
