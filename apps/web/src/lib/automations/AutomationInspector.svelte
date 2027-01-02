<!--
	The selected automation (A57, round 3): Pane's `.p-deploy` beside the list with its flow chip, what it does, Run
	now, a test run, Edit and a ⋯ menu (Pause, Duplicate, Move…, Delete); its trigger, steps, the project it belongs
	to, owner, where it runs, who it posts to and its button (A61); its folder's files with Open folder; its last 14
	runs as Pane's run bars with their median, the newest listed. Stateless: the page passes `AutomationsState`'s
	selected automation, its runs, files and flow targets.
-->
<script lang="ts">
	import type { Snippet } from "svelte";
	import type { AutomationRun, AutomationSummary } from "@yard/shared/contract";
	import { automationToolName } from "@yard/shared/contract";
	import { formatBytes, plural, timeAgo } from "@yard/shared";
	import { goto } from "$app/navigation";
	import { Alert, Button, Icon, KeyValue, Menu, MenuDivider, MenuItem, Segmented, Skeleton, type KeyValueRow } from "@yard/shared/ui";
	import { HEALTH_LOOK, timeUntil } from "./health.ts";
	import { durationText, KIND_ICON, KIND_WORDS, runSeconds, triggerIcon, triggerText, type BundleFile, type RunBar } from "./automations.svelte.ts";

	interface Props {
		automation: AutomationSummary;
		runs: readonly AutomationRun[];
		runsLoading?: boolean;
		/** The last runs as bars, oldest first, and their median in seconds. */
		bars?: readonly RunBar[];
		median?: number | null;
		busy?: boolean;
		ownerName?: string | null;
		runnerName: string;
		/** The project it lives in (Belongs to); null for the org's own. */
		project?: { name: string; hue: number | null } | null;
		/** Who its notify steps post to (`#channel`, a person, `inbox`). */
		postsTo?: readonly string[];
		/** Its folder's files (null while read), and the folder as the project shows it. */
		files?: readonly BundleFile[] | null;
		folder?: string;
		filesHref?: string | null;
		onduplicate?: () => void;
		onremove?: () => void;
		/** The flow editor (A58), for an indexed automation. */
		editHref?: string | null;
		now?: number;
		onrun: () => void;
		ontest: () => void;
		ontoggle: (enabled: boolean) => void;
		onmove: () => void;
		onclose: () => void;
		/** The chat with the agent that writes it, in place of its overview while `showChat`. */
		chat?: Snippet;
		showChat?: boolean;
		onshowchat?: (on: boolean) => void;
		/** An agent's edits to it, as diff chips (A60). */
		changes?: Snippet;
		/** The secrets its steps still need, to give them a value. */
		needs?: Snippet;
		/** The item it was made in. */
		itemHref?: string | null;
		/** A run's own page (A66), so each run row opens its steps. */
		runHref?: (run: string) => string;
	}

	let p: Props = $props();

	// ui-state: the ⋯ menu's button while it is open
	let moreAnchor = $state<HTMLElement | null>(null);

	const RUN_LOOK: Record<AutomationRun["status"], { icon: "circle-check" | "circle-x" | "loader-circle" | "circle-pause" | "circle-dashed" | "octagon-alert"; tone: string; label: string }> = {
		passed: { icon: "circle-check", tone: "p-t-success", label: "Passed" },
		failed: { icon: "circle-x", tone: "p-t-danger", label: "Failed" },
		error: { icon: "octagon-alert", tone: "p-t-danger", label: "Error" },
		running: { icon: "loader-circle", tone: "p-t-info", label: "Running" },
		waiting: { icon: "circle-pause", tone: "p-t-warning", label: "Waiting" },
		stopped: { icon: "circle-dashed", tone: "", label: "Stopped" },
	};
	const STEP_ICON: Record<string, "terminal" | "bot" | "user-lock" | "hourglass" | "git-branch" | "bell" | "zap"> = { script: "terminal", agent: "bot", approval: "user-lock", wait: "hourglass", if: "git-branch", notify: "bell", action: "zap" };
	const STEP_KIND: Record<string, string> = { script: "k-script", agent: "k-agent", notify: "k-notify", action: "k-http", approval: "k-people", wait: "k-trigger", if: "k-format" };

	const a = $derived(p.automation);
	const rows = $derived<KeyValueRow[]>([
		{ key: "Trigger", value: a.triggers.length ? a.triggers.map((t) => triggerText({ triggers: [t] })).join(" · ") : "Manual only" },
		{ key: "Next run", value: a.enabled ? timeUntil(a.nextRunAt, p.now ?? Date.now()) || "—" : a.draft ? "Once it is on" : "Paused" },
		...(a.madeBy ? [{ key: "Made in", value: a.madeBy.key }] : []),
		{ key: "Kind", value: KIND_WORDS[a.kind] },
		...(p.project !== undefined ? [{ key: "Belongs to", value: p.project?.name ?? "Org-wide" }] : []),
		{ key: "Owner", value: p.ownerName ?? "—" },
		{ key: "Runs on", value: p.runnerName },
		...(p.postsTo?.length ? [{ key: "Posts to", value: p.postsTo.join(", ") }] : []),
		...(a.button ? [{ key: "Button", value: `${a.button.label}${a.button.palette ? " · in ⌘K" : ""}` }] : []),
		...(a.button?.agentTool ? [{ key: "Agent tool", value: automationToolName(a), mono: true }] : []),
	]);
	const dur = (r: AutomationRun) => {
		const s = runSeconds(r);
		return s == null ? "" : durationText(s);
	};
	/** A target's chip: a channel, the inbox, or a person. */
	const targetIcon = (t: string) => (t.startsWith("#") ? "hash" : t === "inbox" ? "inbox" : "user");
	/** The folder's files, `.meta/` (runs and state) folded into one hidden row. */
	const shownFiles = $derived((p.files ?? []).filter((f) => !f.dir && !f.path.startsWith(".meta/")).slice(0, 12));
	const hasMeta = $derived((p.files ?? []).some((f) => f.path.startsWith(".meta/")));

	function more(e: MouseEvent) {
		moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement);
	}
	function pick(run: (() => void) | undefined) {
		moreAnchor = null;
		run?.();
	}
</script>

<aside class="p-deploy" aria-label={a.title} data-automation-inspector={a.id}>
	<div class="p-thread-head">
		<Icon name={KIND_ICON[a.kind]} size="md" />{a.title}
		{#if a.health}<span class="p-c3 sub"><span class="p-dot-c" style:--c={HEALTH_LOOK[a.health].color} aria-hidden="true"></span>{HEALTH_LOOK[a.health].label}</span>{/if}
		<span class="close"><button type="button" class="p-ib" aria-label="Close" onclick={p.onclose}><Icon name="x" size="sm" /></button></span>
	</div>
	{#if p.chat}
		<div class="switch"><Segmented size="sm" label="Show" items={[{ value: "about", label: "Overview" }, { value: "chat", label: "Chat" }]} value={p.showChat ? "chat" : "about"} onchange={(v) => p.onshowchat?.(v === "chat")} /></div>
	{/if}
	{#if p.chat && p.showChat}
		{#if a.steps.length && a.draft}
			<div class="ready" data-automation-ready>
				<span class="p-c2">{a.problems.length ? "flow.yaml has a problem" : a.needs.length ? `It needs ${a.needs.join(", ")} before it can run` : "Read it, then turn it on"}</span>
				<Button size="sm" onclick={() => p.onshowchat?.(false)}>Review the draft</Button>
			</div>
		{/if}
		<div class="chat" data-automation-chat>{@render p.chat()}</div>
	{:else}
	<div class="p-deploy-body body">
		<div class="p-chips">
			<a class="p-chip" data-type="automation" href={p.filesHref ?? undefined} title={a.path}><Icon name="workflow" size="sm" /><span class="p-mono p-ell">{a.slug}.flow</span></a>
			{#if a.draft}<span class="p-badge outline">Draft · off</span>{:else}<span class="p-badge {a.enabled ? 'success' : ''}">{a.enabled ? "On" : "Paused"}</span>{/if}
		</div>
		{#if a.description}<p class="p-c2 desc">{a.description}</p>{/if}
		{#if p.changes}{@render p.changes()}{/if}
		{#if !a.indexed}
			<Alert tone="info" title="Not moved to the new engine yet">It runs the old way until then; Run now and Pause come with the move.</Alert>
		{/if}
		{#if a.problems.length}
			<Alert tone="danger" title={a.draft ? "flow.yaml has a problem" : "Something is wrong with its folder"}>
				<ul class="problems" data-automation-problems>{#each a.problems as problem (problem)}<li>{problem}</li>{/each}</ul>
			</Alert>
		{/if}
		{#if a.draft && !a.steps.length && !a.problems.length}
			<Alert tone="info" title="Nothing in it yet">{p.chat ? "An agent is writing it: its chat says how far it is." : "Ask an agent to write it, or open the flow and add steps."}</Alert>
		{/if}
		{#if p.needs}{@render p.needs()}{/if}
		{#if a.lastError && !a.draft}<Alert tone="danger" title="Its last run failed">{a.lastError}</Alert>{/if}

		<div class="p-hstack gap-2 wrap" data-automation-actions>
			{#if a.draft}
				<Button variant="primary" size="sm" icon="circle-play" disabled={p.busy || !!a.problems.length || !a.steps.length} onclick={() => p.ontoggle(true)} data-automation-turn-on>Turn on</Button>
			{:else}
				<Button variant="primary" size="sm" icon="play" disabled={p.busy || !a.indexed} onclick={p.onrun} data-automation-run-now>{a.inputs.length ? "Run now…" : "Run now"}</Button>
				<Button variant="ghost" size="sm" icon="flask-conical" disabled={p.busy || !a.indexed} onclick={p.ontest} title="Notify steps post only to you">Test run</Button>
			{/if}
			{#if p.editHref && a.indexed}<Button variant="ghost" size="sm" icon="pencil" href={p.editHref} data-automation-edit>{a.draft ? "Review the flow" : "Edit"}</Button>{/if}
			<button type="button" class="p-ib sm" aria-label="More for {a.title}" title="More" aria-haspopup="menu" aria-expanded={!!moreAnchor} onclick={more} data-automation-more><Icon name="ellipsis" size="sm" /></button>
		</div>
		{#if moreAnchor}
			<Menu anchor={moreAnchor} placement="bottom-end" label="More for {a.title}" onclose={() => (moreAnchor = null)}>
				{#if !a.draft}<MenuItem icon={a.enabled ? "circle-pause" : "circle-play"} disabled={p.busy || !a.indexed} onselect={() => pick(() => p.ontoggle(!a.enabled))}>{a.enabled ? "Pause" : "Resume"}</MenuItem>{/if}
				{#if p.onduplicate}<MenuItem icon="copy" disabled={p.busy || !a.indexed} onselect={() => pick(p.onduplicate)}>Duplicate</MenuItem>{/if}
				<MenuItem icon="arrow-right-left" disabled={p.busy || !a.indexed} onselect={() => pick(p.onmove)}>Move to another runner…</MenuItem>
				{#if p.filesHref}<MenuItem icon="folder-open" onselect={() => pick(() => p.filesHref && void goto(p.filesHref))}>Show in Files</MenuItem>{/if}
				{#if p.onremove}
					<MenuDivider />
					<MenuItem icon="trash-2" tone="danger" disabled={p.busy || !a.indexed} onselect={() => pick(p.onremove)}>Delete</MenuItem>
				{/if}
			</Menu>
		{/if}

		<KeyValue {rows} keyWidth={96}>
			{#snippet value(row)}
				{#if row.key === "Belongs to"}
					<span class="p-proj"><span class="p-pdot {p.project ? `p-hue${p.project.hue ?? 1}` : 'all'}" aria-hidden="true"></span>{row.value}</span>{#if !p.project}<span class="p-c3"> not tied to a project</span>{/if}
				{:else if row.key === "Made in" && p.itemHref}
					<a class="p-chip" data-type="issue" href={p.itemHref} title={a.madeBy?.title}><span class="p-chip-id">{row.value}</span></a>
				{:else if row.key === "Posts to"}
					<span class="targets">{#each p.postsTo ?? [] as t (t)}<span class="p-chip" data-type={t.startsWith("#") ? "channel" : t === "inbox" ? "inbox" : "person"}><Icon name={targetIcon(t)} size="sm" /><span class="p-chip-title">{t.replace(/^#/, "")}</span></span>{/each}</span>
				{:else if row.key === "Trigger"}
					<span class="p-trig"><Icon name={triggerIcon(a)} size="sm" />{row.value}</span>
				{:else}
					<span class:p-mono={row.mono}>{row.value}</span>
				{/if}
			{/snippet}
		</KeyValue>

		<section class="p-vstack gap-2">
			<h3 class="p-field-label">Steps</h3>
			<div class="p-pipe strip" data-automation-steps>
				<div class="p-pstep">
					<span class="p-kind k-trigger"><Icon name={triggerIcon(a)} size="sm" /></span>
					<span class="p-pstep-title">Trigger</span>
					<span class="p-pstep-sub">{triggerText(a)}</span>
				</div>
				{#each a.steps as step (step.id)}
					<div class="p-pstep">
						<span class="p-kind {STEP_KIND[step.type] ?? ''}"><Icon name={STEP_ICON[step.type] ?? "zap"} size="sm" /></span>
						<span class="p-pstep-title">{step.name}</span>
						<span class="p-pstep-sub p-mono">{step.type}</span>
					</div>
				{/each}
			</div>
		</section>

		{#if p.files !== undefined && a.indexed}
			<section class="p-vstack gap-1" data-automation-files>
				<div class="p-hstack between">
					<h3 class="p-field-label">Files</h3>
					{#if p.filesHref}<Button variant="ghost" size="sm" icon="folder-tree" href={p.filesHref}>Open folder</Button>{/if}
				</div>
				<div class="p-c3 p-sm p-mono p-ell">{p.folder ?? a.path}/</div>
				{#if p.files === null}
					<Skeleton width="100%" height="56px" />
				{:else if !shownFiles.length}
					<p class="p-c3 p-sm">Its folder could not be read; its computer may be away.</p>
				{:else}
					<div class="p-tree tree">
						{#each shownFiles as f (f.path)}
							<div class="p-row" style="--lvl:0"><span class="p-tw"></span><Icon name="file-code" size="sm" /><span class="p-row-title">{f.path}</span><span class="p-row-meta">{f.path === "flow.yaml" ? `${plural(a.steps.length, "step")} · ` : ""}{formatBytes(f.size)}</span></div>
						{/each}
						{#if hasMeta}<div class="p-row is-meta" style="--lvl:0"><span class="p-tw"></span><Icon name="eye-off" size="sm" /><span class="p-row-title">.meta/ runs, state.json</span><span class="p-row-meta">hidden</span></div>{/if}
					</div>
				{/if}
			</section>
		{/if}

		<section class="p-vstack gap-2">
			<div class="p-hstack between">
				<h3 class="p-field-label">{(p.bars?.length ?? 0) > 1 ? `Last ${p.bars?.length} runs` : "Last run"}</h3>
				{#if p.median != null}<span class="p-c3 p-sm" data-automation-median>median {durationText(p.median)}</span>{/if}
			</div>
			{#if p.runsLoading && !p.runs.length}
				<Skeleton width="100%" height="44px" />
			{:else if !p.runs.length}
				<p class="p-c3">{a.indexed ? "It has not run yet." : "Its runs are on its old page."}</p>
			{:else}
				<!-- One bar compares nothing: it would only fill the width. -->
				{#if p.bars && p.bars.length > 1}
					<div class="p-runbars" role="img" aria-label="How long each of the last runs took; red failed, amber slow" data-automation-bars>
						{#each p.bars as b (b.id)}<i class="{b.tone} {b.cur ? 'cur' : ''}" style:--h="{b.h}%"></i>{/each}
					</div>
				{/if}
				<ul class="p-steps" data-automation-runs>
					{#each p.runs.slice(0, 5) as r (r.id)}
						{@const look = RUN_LOOK[r.status]}
						<li class="p-step">
							<span class="p-step-ic {look.tone}"><Icon name={look.icon} size="sm" /></span>
							<span class="p-step-text">{#if p.runHref}<a class="run-link" href={p.runHref(r.id)} data-automation-run={r.id}>{look.label}{r.test ? " · test" : ""}</a>{:else}{look.label}{r.test ? " · test" : ""}{/if}<span class="p-c3"> · {r.trigger}</span>{#if r.error}<span class="p-c p-t-danger">{r.error}</span>{/if}</span>
							<span class="p-step-time">{timeAgo(r.startedAt, { now: p.now })}{dur(r) ? ` · ${dur(r)}` : ""}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
	{/if}
</aside>

<style>
	.run-link {
		color: inherit;
		text-decoration: none;
	}
	.run-link:hover {
		text-decoration: underline;
	}
	.switch {
		padding: 8px 12px 0;
	}
	.ready {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
	}
	.chat {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 320px;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.sub {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.wrap {
		flex-wrap: wrap;
	}
	.desc {
		margin: 0;
	}
	.problems {
		margin: 0;
		padding-left: 16px;
		overflow-wrap: anywhere;
	}
	.strip {
		gap: 4px;
	}
	.between {
		justify-content: space-between;
	}
	.tree {
		margin: 0 -6px;
	}
	.targets {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	h3 {
		margin: 0;
	}
</style>
