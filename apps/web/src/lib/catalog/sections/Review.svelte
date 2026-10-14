<script lang="ts">
	import type { ReviewGroup } from "@yard/shared/contract";
	import { BeforeDeployCard, ChangeDetailPanel, EverythingElse, ReadFirstList, ReviewHeadline, ReviewKind, ReviewLedger, ReviewMeaning, StructureDiff, WhatChangedCard, type StructureMode } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";
	import { demoDigest, demoExplanations } from "../review-demo.ts";

	const changes = demoDigest.changes;
	const readFirst = changes.filter((c) => c.group === "readFirst").slice(0, 4);
	const resolve = changes.find((c) => c.kind.startsWith("Extracted"))!;
	const snapshot = changes.find((c) => c.meaning?.type === "snapshot")!;
	const lockfile = changes.find((c) => c.meaning?.type === "lockfile")!;
	const renames = changes.find((c) => c.meaning?.type === "renames")!;

	let reads = $state<Record<string, string>>({ [resolve.id]: "2026-10-14T10:00:00Z" });
	let open = $state<string | null>(resolve.id);
	let mode = $state<StructureMode>("structure");
	let groups = $state<ReviewGroup[]>(["folded"]);
	let openFold = $state<string | null>(snapshot.id);
	let selected = $state<string | null>(resolve.id);
	let view = $state<"meaning" | "lines">("meaning");
	let copied = $state(false);
	const read = (id: string, value: boolean) => {
		const next = { ...reads };
		if (value) next[id] = new Date().toISOString();
		else delete next[id];
		reads = next;
	};
</script>

<Demo name="ReviewKind" note="a change's kind, a setup tag or a proof as a word on a tinted chip: the colour only repeats the word">
	{#each ["Behaviour changed", "Extracted, 1 condition added", "Moved", "Same edit ×35", "Generated", "Breaking"] as label (label)}<ReviewKind {label} />{/each}
	<ReviewKind label="Proof holds" tone="ok" />
</Demo>

<Demo name="ReviewHeadline" note="the review brief's first line: lines changed, lines to read closely, the parsers used and the files read as lines" column>
	<ReviewHeadline stats={demoDigest.stats} newFiles={4} />
</Demo>

<Demo name="WhatChangedCard" note="the agent's bullets, each pointing at change ids; hidden when the agent has not written them" column>
	<WhatChangedCard explanations={demoExplanations} onchange={() => {}} />
</Demo>

<Demo name="BeforeDeployCard" note="migrations, env added and removed, cron, routes, versions and inputs, each with its paths and a snippet to copy" column>
	{#snippet children(theme)}
		<BeforeDeployCard items={demoDigest.setup} {copied} oncopy={theme === "light" ? () => (copied = true) : undefined} />
	{/snippet}
</Demo>

<Demo name="StructureDiff" note="Structure (renames shaded, unchanged runs collapsed), Lines and Side by side, with a legend in words" column>
	<StructureDiff hunks={resolve.hunks} {mode} onmode={(m) => (mode = m)} />
</Demo>

<Demo name="ReadFirstList" note="changes to existing code, riskiest first: a tick per row (only the reviewer sets it), the kind, one sentence, the path and the reach; a row opens in place" column>
	<ReadFirstList changes={readFirst} sentences={demoExplanations.perChange} {reads} {open} ontoggle={(id) => (open = open === id ? null : id)} onread={read}>
		{#snippet detail(change)}<ChangeDetailPanel {change} inline read={!!reads[change.id]} {mode} onmode={(m) => (mode = m)} onread={(v) => read(change.id, v)} onask={() => {}} onplain={() => {}} />{/snippet}
	</ReadFirstList>
</Demo>

<Demo name="EverythingElse" note="the rest by group, with a bar of line counts whose legend is written out; the folded group opens to each fold's reader view and proof" column>
	<EverythingElse {changes} open={groups} ontoggle={(g) => (groups = groups.includes(g) ? groups.filter((x) => x !== g) : [...groups, g])} openChange={openFold} onchange={(id) => (openFold = openFold === id ? null : id)}>
		{#snippet detail(change)}<ChangeDetailPanel {change} inline read={false} {mode} onmode={(m) => (mode = m)} {view} onview={(v) => (view = v)} onplain={() => {}} />{/snippet}
	</EverythingElse>
</Demo>

<Demo name="ReviewMeaning" note="files read by meaning: a Drizzle snapshot as tables, a lockfile as packages, renamed Terraform inputs with what paired them" column>
	<ReviewMeaning meaning={snapshot.meaning!} proof={snapshot.proof} />
	<ReviewMeaning meaning={lockfile.meaning!} proof={lockfile.proof} />
	<ReviewMeaning meaning={renames.meaning!} proof={null} />
</Demo>

<Demo name="ReviewLedger" note="every change as a row grouped by what it needs; folded rows show a stack instead of a tick; below 900px the rows stack" column>
	<ReviewLedger {changes} sentences={demoExplanations.perChange} {reads} {selected} onselect={(id) => (selected = id)} onread={read} onsetup={() => {}} />
</Demo>

<Demo name="ChangeDetailPanel" note="a selected row beside the ledger: kind, path, explanation, structure diff, who calls it and how that was measured, and the actions" column>
	<ChangeDetailPanel change={resolve} sentence={demoExplanations.perChange[resolve.id]} read={!!reads[resolve.id]} {mode} onmode={(m) => (mode = m)} onread={(v) => read(resolve.id, v)} onask={() => {}} onplain={() => {}} onclose={() => {}} />
</Demo>
