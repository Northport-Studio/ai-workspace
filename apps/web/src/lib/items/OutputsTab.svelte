<script lang="ts">
	/*
	 * What the item made: its branches and pull requests, the files it wrote, and (W13, with `view`) the agent's report,
	 * its screenshots in sets with the compare dialog, its recordings with comments at times in them, and how its last
	 * tests went. "Capture" takes a screenshot or records the page in the item's box. Stateless: `ItemOutputsView`
	 * (outputs.svelte.ts) holds it.
	 */
	import type { ItemOutputs } from "@yard/shared/contract";
	import { Button, CapturePopover, EmptyState, GroupHead, Icon, OutputCompare, OutputReport, OutputScreenshots, RecordingCard, TestSummary } from "@yard/shared/ui";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { downloadUrl } from "#lib/files/download.ts";
	import type { RunCardTests } from "#lib/runs/run-card.ts";
	import { timeAgo } from "@yard/shared";
	import { VIEWPORTS, type ItemOutputsView } from "./outputs.svelte.ts";

	interface Props {
		outputs: ItemOutputs | null;
		/** Opens a file the item wrote (in Files). */
		fileHref?: (path: string) => string | null;
		/** The report, pictures and recordings of the item's project; null for an item without one. */
		view?: ItemOutputsView | null;
		tests?: RunCardTests | null;
		/** Screenshots, recordings and comments can be made. */
		canEdit?: boolean;
		/** A report's follow-up made into an item. */
		onfollowup?: (title: string, detail: string) => void;
	}

	let { outputs, fileHref, view = null, tests = null, canEdit = false, onfollowup }: Props = $props();

	let captureAt = $state<HTMLElement | null>(null); // ui-state: the Capture button the popover hangs from, while open

	const media = $derived(!!view && (view.sets.length > 0 || view.recordings.length > 0 || view.reportState !== "none"));
	const empty = $derived(!media && !tests && (!outputs || (!outputs.branches.length && !outputs.files.length && !outputs.reportAt)));
	const reportHtml = $derived(view?.reportParts ? renderMarkdown(view.reportParts.body, {}) : null);
	const viewports = VIEWPORTS.map((v) => ({ value: v.value, label: v.label }));
</script>

<div class="outputs" data-item-outputs>
	{#if view && canEdit}
		<div class="bar">
			<Button size="sm" variant="secondary" icon="image" haspopup expanded={!!captureAt} onclick={(e: MouseEvent) => (captureAt = captureAt ? null : (e.currentTarget as HTMLElement))}>Capture</Button>
		</div>
	{/if}
	{#if empty}
		<EmptyState title="Nothing made yet" icon="package">Branches, pull requests, files, screenshots and recordings the work makes show here.</EmptyState>
	{:else}
		{#if view && view.reportState !== "none"}
			<OutputReport
				title={view.reportParts?.title ?? "Report"}
				html={reportHtml}
				at={outputs?.reportAt ? timeAgo(outputs.reportAt, { round: Math.round }) : null}
				state={view.reportState === "error" ? "error" : view.reportState === "loading" ? "loading" : "read"}
				folded={view.folded}
				long={view.longReport}
				ontoggle={view.toggleReport}
				followUps={(view.reportParts?.followUps ?? []).map((f) => ({ text: f.title }))}
				onfollowup={onfollowup && view.reportParts ? (i) => { const f = view.reportParts?.followUps[i]; if (f) onfollowup(f.title, f.detail); } : undefined}
				onretry={() => void view.load()}
			/>
		{/if}
		{#if tests}
			<section class="p-card" aria-label="Tests">
				<header class="p-card-head"><Icon name="flask-conical" size={14} /><b>Tests</b></header>
				<div class="p-card-body"><TestSummary passed={tests.passed} failed={tests.failed} skipped={tests.skipped} command={tests.command} /></div>
			</section>
		{/if}
		{#if view}
			<OutputScreenshots sets={view.sets} all={view.allShots} onall={view.toggleShots} onopen={(set) => view.compare(set)} />
			{#each view.recordings as rec (rec.path)}
				<div class="rec">
					<RecordingCard src={rec.src} title={rec.title} comments={rec.comments} canComment={canEdit} busy={view.commenting} oncomment={(at, text) => void view.comment(rec.path, at, text)} href={fileHref?.(rec.path) ?? null} />
					<div class="bar"><Button size="sm" variant="ghost" icon="download" href={downloadUrl(rec.src)} label="Download {rec.title}" data-download={rec.path}>Download</Button></div>
				</div>
			{/each}
		{/if}
		{#if outputs?.branches.length}
			<section>
				<GroupHead label="Branches" count={outputs.branches.length} />
				{#each outputs.branches as branch (branch.repo + branch.branch)}
					<div class="p-row out">
						<Icon name="git-branch" class="p-i" />
						<span class="p-mono">{branch.repo}</span>
						<span class="p-c2 p-mono ell">{branch.branch}</span>
						{#if branch.prUrl}<a class="p-link" href={branch.prUrl} target="_blank" rel="noreferrer">Pull request <Icon name="external-link" class="p-i" /></a>{/if}
					</div>
				{/each}
			</section>
		{/if}
		{#if outputs?.files.length}
			<section>
				<GroupHead label="Files" count={outputs.files.length} />
				{#each outputs.files as path (path)}
					{@const href = fileHref?.(path) ?? null}
					<div class="p-row out">
						<Icon name="file-text" class="p-i" />
						{#if href}<a class="p-link p-mono ell" {href}>{path}</a>{:else}<span class="p-mono ell">{path}</span>{/if}
					</div>
				{/each}
			</section>
		{/if}
		{#if outputs?.reportAt && !view}
			<p class="p-c3">Report written {timeAgo(outputs.reportAt, { round: Math.round })}.</p>
		{/if}
	{/if}
</div>

{#if view?.comparing}
	<OutputCompare title={view.comparing.title} shots={view.comparing.shots} hrefOf={(p) => fileHref?.(p) ?? null} onclose={() => view.compare(null)} />
{/if}
{#if view}
	<CapturePopover
		form={view.form}
		{viewports}
		anchor={captureAt}
		onurl={(url) => view.setForm({ url })}
		onviewport={(viewport) => view.setForm({ viewport })}
		onfullpage={(fullPage) => view.setForm({ fullPage })}
		onseconds={(seconds) => view.setForm({ seconds })}
		oncapture={(kind) => void view.capture(kind).then((ok) => ok && !view.form.warnings.length && (captureAt = null))}
		onclose={() => (captureAt = null)}
	/>
{/if}

<style>
	.outputs {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		max-width: 860px;
		padding: var(--s3);
	}
	.bar {
		display: flex;
		justify-content: flex-end;
	}
	.rec {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
	}
	.out {
		gap: var(--s1);
	}
	.ell {
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
