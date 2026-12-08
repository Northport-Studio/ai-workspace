<script lang="ts" module>
	export type ReviewTab = "brief" | "structure" | "diff";
	export const REVIEW_TABS: ReviewTab[] = ["brief", "structure", "diff"];
</script>

<script lang="ts">
	import DiffFile from "#lib/code/DiffFile.svelte";

	/*
	 * The review of a finished project, under its stage tracker: the Review brief (direction A), Changes by structure
	 * (the ledger, direction B, with C's views by kind) and the Plain diff, one tab away. The analysis comes from the
	 * runner and says how it measured; the agent only explains. Ticks are the reviewer's own clicks and keys.
	 */
	import type { ReviewChange, ReviewGroup } from "@yard/shared/contract";
	import { Banner, BeforeDeployCard, Button, ChangeDetailPanel, DiffLines, EverythingElse, Icon, ReadFirstList, ReviewHeadline, ReviewLedger, Segmented, Select, Spinner, Tabs, WhatChangedCard, type StructureMode } from "@yard/shared/ui";
	import { goto } from "$app/navigation";
	import "#lib/code/highlight.css";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { PlainDiff } from "./plain-diff.svelte.ts";
	import { type ReviewDigestState, type ReviewFilter } from "./review-digest.svelte.ts";

	interface Props {
		container: ContainerDto;
		review: ReviewDigestState;
		tab: ReviewTab;
		/** The address of a tab: kept in the URL (`?review=`). */
		hrefOf: (tab: ReviewTab) => string;
		/** Puts a change (or, with null, the whole pull request) as a chip in the Agent composer. */
		onask?: (change: ReviewChange | null) => void;
		/** Switches the digest back off (it is opt-in). */
		onturnoff?: () => void;
	}

	let { container, review, tab, hrefOf, onask, onturnoff }: Props = $props();

	const digest = $derived(review.digest);
	const current = $derived(review.state);
	const repo = $derived(current?.repos.find((r) => r.slug === current.repo) ?? null);

	// What is opened, per tab. None of it is a tick.
	let openRow = $state<string | null>(null); // ui-state: the row opened
	let openGroups = $state<ReviewGroup[]>([]); // ui-state: the groups opened
	let openFold = $state<string | null>(null); // ui-state: the fold opened
	let selected = $state<string | null>(null); // ui-state: the change selected
	let mode = $state<StructureMode>("structure"); // ui-state: the structure mode picked
	let view = $state<"meaning" | "lines">("meaning"); // ui-state: the view picked
	let copied = $state(false); // ui-state: "Copied" shows for a moment
	let width = $state(1200); // ui-state: measured width

	// The plain diff of the digest's range, read once per range.
	let plain = $state<PlainDiff | null>(null);
	let plainKey = "";
	$effect(() => {
		if (!digest || !repo) return;
		const key = `${repo.slug}:${digest.baseSha}..${digest.headSha}`;
		if (plain && `${plainKey}` === key) return;
		plainKey = key;
		const next = new PlainDiff(container.workspaceId, container.slug, repo.slug, digest.baseSha, digest.headSha);
		plain = next;
		void next.load();
	});

	const readFirst = $derived(review.inGroup("readFirst"));
	const selectedChange = $derived(review.changes.find((c) => c.id === selected) ?? null);
	const beside = $derived(width >= 1100);
	const newFiles = $derived(plain?.files.filter((f) => f.status === "A").length);
	const noGrammar = $derived(digest?.stats.unparsed.filter((u) => u.reason === "noGrammar" || u.reason === "parseError") ?? []);
	const tabs = $derived([
		{ value: "brief", label: "Review brief", href: hrefOf("brief") },
		{ value: "structure", label: "Changes by structure", count: digest ? `${digest.stats.files} ${digest.stats.files === 1 ? "file" : "files"}` : undefined, href: hrefOf("structure") },
		{ value: "diff", label: "Plain diff", count: plain && !plain.loading ? `+${plain.additions.toLocaleString("en-US")} −${plain.deletions.toLocaleString("en-US")}` : undefined, href: hrefOf("diff") },
	]);
	const FILTERS: { value: ReviewFilter; label: string }[] = [
		{ value: "all", label: "Everything" },
		{ value: "readFirst", label: "Read first" },
		{ value: "newCode", label: "New" },
		{ value: "setup", label: "Setup" },
		{ value: "tests", label: "Tests" },
		{ value: "folded", label: "Folded" },
	];

	async function copyChecklist() {
		const title = `Before you deploy ${repo?.name ?? ""}${repo?.prNumber ? ` #${repo.prNumber}` : ""}`.trim();
		copied = await copyText(review.checklist(title));
		setTimeout(() => (copied = false), 2000);
	}

	function showPlain(change: ReviewChange) {
		plain?.reveal(change.paths[0]!);
		void goto(`${hrefOf("diff")}#plain-${encodeURIComponent(change.paths[0]!)}`);
	}

	/** j/k move between rows, Enter opens, x ticks: the ledger's keys. Not while typing. */
	function keys(event: KeyboardEvent) {
		if (tab !== "structure" || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest("input, textarea, select, [contenteditable=true], [role=textbox]")) return;
		const rows = review.filtered;
		if (!rows.length) return;
		const at = rows.findIndex((c) => c.id === selected);
		if (event.key === "j" || event.key === "k") {
			event.preventDefault();
			const next = rows[Math.min(rows.length - 1, Math.max(0, at < 0 ? 0 : at + (event.key === "j" ? 1 : -1)))]!;
			selected = next.id;
			document.querySelector(`[data-ledger-row="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: "nearest" });
		} else if (event.key === "Enter" && at >= 0 && !target?.closest("button, a")) {
			event.preventDefault();
			document.querySelector("[data-change-detail]")?.scrollIntoView({ block: "nearest" });
		} else if (event.key === "x" && at >= 0) {
			event.preventDefault();
			void review.setRead(rows[at]!.id, !review.reads[rows[at]!.id]);
		}
	}
</script>

<svelte:window onkeydown={keys} />

{#snippet detail(change: ReviewChange, inline: boolean)}
	<ChangeDetailPanel
		{change}
		{inline}
		sentence={review.sentences[change.id]}
		read={!!review.reads[change.id]}
		{mode}
		onmode={(m) => (mode = m)}
		{view}
		onview={(v) => (view = v)}
		onread={(v) => void review.setRead(change.id, v)}
		onask={onask ? () => onask(change) : undefined}
		onplain={() => showPlain(change)}
		onclose={inline ? undefined : () => (selected = null)}
	/>
{/snippet}

<section class="flex min-w-0 flex-col gap-4" aria-label="Review" data-review-section={tab} bind:clientWidth={width}>
	<div class="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2 border-b border-line">
		<Tabs variant="underline" label="Review" items={tabs} value={tab} class="min-w-0 flex-1" />
		{#if onturnoff}<Button size="sm" variant="secondary" class="mb-1.5" onclick={onturnoff}>Turn off digest</Button>{/if}
		{#if current && current.repos.length > 1}
			<Select size="sm" label="Repository" hideLabel value={current.repo} options={current.repos.map((r) => ({ value: r.slug, label: r.name }))} class="mb-1.5 w-[220px] max-w-full" onchange={(v) => void review.pick(v)} />
		{/if}
	</div>

	{#if review.error && !current}
		<Banner tone="red">The review cannot be read right now: {review.error}</Banner>
	{:else if current?.status === "failed" && !digest}
		<Banner tone="amber">The digest could not be computed{current.error ? `: ${current.error}` : "."} The plain diff is in Git.</Banner>
	{:else if review.pending && tab !== "diff"}
		<p class="m-0 flex items-center gap-2 rounded-panel border border-line bg-surface px-4 py-3 text-body text-fg-muted" role="status" data-review-pending>
			<Spinner size={14} />Reading the pull request by structure on the computer. This takes a moment for a large one.
		</p>
	{/if}
	{#if current?.error && digest}<Banner tone="amber">{current.error} This is the digest of {digest.headSha.slice(0, 7)}.</Banner>{/if}

	{#if digest && tab === "brief"}
		<ReviewHeadline stats={digest.stats} {newFiles} truncated={digest.truncated} />
		{#if current?.explanations}<WhatChangedCard explanations={current.explanations} onchange={(id) => (openRow = id)} />
		{:else if current?.explaining}<p class="m-0 flex items-center gap-2 text-small text-fg-muted" role="status" data-review-explaining><Spinner size={12} />The agent is writing what changed. The analysis below does not wait for it.</p>{/if}
		<BeforeDeployCard items={digest.setup} {copied} oncopy={() => void copyChecklist()} />
		<ReadFirstList changes={readFirst} sentences={review.sentences} reads={review.reads} open={openRow} ontoggle={(id) => (openRow = openRow === id ? null : id)} onread={(id, v) => void review.setRead(id, v)}>
			{#snippet detail(change)}{@render detailInline(change)}{/snippet}
		</ReadFirstList>
		<EverythingElse changes={review.changes} open={openGroups} ontoggle={(g) => (openGroups = openGroups.includes(g) ? openGroups.filter((x) => x !== g) : [...openGroups, g])} openChange={openFold} onchange={(id) => (openFold = openFold === id ? null : id)}>
			{#snippet detail(change)}{@render detailInline(change)}{/snippet}
		</EverythingElse>
		<p class="m-0 flex items-center gap-2 text-small text-fg-muted"><Icon name="code" size={14} />The plain git diff is always one tab away, and every fold opens to its lines.</p>
	{:else if digest && tab === "structure"}
		{@const s = digest.stats}
		<dl class="m-0 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-review-stats>
			{#each [["Changed", `${s.linesChanged.toLocaleString("en-US")} lines`], ["To read closely", `${s.linesToRead.toLocaleString("en-US")} lines`], ["Before you deploy", `${s.setupSteps} ${s.setupSteps === 1 ? "step" : "steps"}`], ["Folded with proof", `${s.foldedLines.toLocaleString("en-US")} lines`], ...(s.movedOrRepeated ? [["Moved or repeated, estimated", `${s.movedOrRepeated.toLocaleString("en-US")} lines`]] : [])] as [label, value] (label)}
				<div class="flex min-w-0 flex-col rounded-panel border border-line bg-surface px-3 py-2"><dt class="text-small text-fg-muted">{label}</dt><dd class="m-0 text-body font-semibold text-fg">{value}</dd></div>
			{/each}
		</dl>
		{#if noGrammar.length}
			<Banner tone="info"><span data-review-no-grammar>Read as lines, never folded: {noGrammar.slice(0, 4).map((u) => `${u.path} (${u.reason === "noGrammar" ? "no grammar" : "parse error"})`).join(", ")}{noGrammar.length > 4 ? `, and ${noGrammar.length - 4} more` : ""}.</span></Banner>
		{/if}
		<div class="flex min-w-0 flex-wrap items-center gap-3">
			<div class="max-w-full overflow-x-auto"><Segmented label="Show" value={review.filter} onchange={(v) => (review.filter = v as ReviewFilter)} items={FILTERS.map((f) => ({ value: f.value, label: `${f.label} ${review.count(f.value)}` }))} /></div>
			<span class="ml-auto flex items-center gap-2 text-small text-fg-muted" data-review-progress={review.readCount}>
				You've read {review.readCount} of {review.tickable.length}
				<span class="h-2 w-24 overflow-hidden rounded-full bg-bg-subtle" role="progressbar" aria-label="Read" aria-valuemin={0} aria-valuemax={review.tickable.length} aria-valuenow={review.readCount}><span class="block h-full bg-accent" style="width:{(review.readCount / Math.max(1, review.tickable.length)) * 100}%"></span></span>
			</span>
			{#if onask}<Button size="sm" variant="secondary" onclick={() => onask(null)}><Icon name="chat" size={14} />Ask the agent</Button>{/if}
		</div>
		<div class={["grid min-w-0 items-start gap-4", selectedChange && beside ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "grid-cols-1"]}>
			<ReviewLedger changes={review.filtered} sentences={review.sentences} reads={review.reads} {selected} narrow={!!selectedChange && beside} onselect={(id) => (selected = selected === id ? null : id)} onread={(id, v) => void review.setRead(id, v)} onsetup={() => void goto(`${hrefOf("brief")}#before-deploy`)} />
			{#if selectedChange}<div class={beside ? "sticky top-4" : ""}>{@render detail(selectedChange, false)}</div>{/if}
		</div>
		<p class="m-0 text-small text-fg-muted">Keys: j and k move, Enter opens, x marks read. Answers point at code. Nothing is marked read or approved for you.</p>
	{:else if tab === "diff"}
		{#if !plain}
			<p class="m-0 text-body text-fg-muted">{review.pending ? "The plain diff opens once the range is known." : "No range to show."}</p>
		{:else if plain.loading}
			<p class="m-0 flex items-center gap-2 text-body text-fg-muted" role="status"><Spinner size={14} />Loading the diff.</p>
		{:else if plain.error}
			<Banner tone="red">{plain.error}</Banner>
		{:else}
			<p class="m-0 text-small text-fg-muted" data-plain-range>git diff {plain.baseSha.slice(0, 7)} {plain.headSha.slice(0, 7)}: {plain.files.length} {plain.files.length === 1 ? "file" : "files"}</p>
			<div class="flex min-w-0 flex-col gap-2" data-plain-diff>
				{#each plain.files as file (file.path)}
					{@const body = plain.diffs.get(file.path)}
					<div id="plain-{encodeURIComponent(file.path)}" class="min-w-0" data-plain-file={file.path}>
						<DiffFile path={file.path} status={file.status === "U" ? "A" : file.status} additions={file.additions} deletions={file.deletions} open={plain.open.has(file.path)} loading={body?.loading ?? false} ontoggle={() => plain!.toggle(file.path)}>
							{#if body?.error}<p class="m-0 px-3 py-2.5 text-small text-danger-text">{body.error}</p>
							{:else if file.binary}<p class="m-0 px-3 py-2.5 text-small text-fg-muted">Binary file</p>
							{:else if body && !body.loading}<DiffLines lines={body.lines} numbers />{#if body.truncated}<p class="m-0 border-t border-line px-3 py-2 text-small text-fg-muted">Large diff: only its first part is shown.</p>{/if}{/if}
						</DiffFile>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</section>

{#snippet detailInline(change: ReviewChange)}{@render detail(change, true)}{/snippet}
