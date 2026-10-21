<script lang="ts">
	/*
	 * A finished project, opened from "Done" in the sidebar: the sections of its page, read-only. Its worktrees and
	 * its box are gone; its spec, the blocks it linked and what it made are read from the workspace's archive
	 * (`GET /v1/containers/{id}/archive`), its criteria, its report and pull requests from the project itself. "Reopen" in the
	 * header brings it back.
	 */
	import { untrack } from "svelte";
	import type { ContainerArchive } from "@yard/shared/contract";
	import { applyMarkdownToFragment } from "@yard/shared/doc";
	import { Button, CriteriaProgress, Icon, IconButton, ListSection, Menu, MenuItem, ProjectRow, ProjectSpecSummary, SpecPanel, Spinner, Status, Tag } from "@yard/shared/ui";
	import * as Y from "yjs";
	import { api, unwrap } from "#lib/api.ts";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import { personColor } from "#lib/editor/caret.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import ReportCard from "./ReportCard.svelte";
	import { BLOCK_KIND, contextCount, criteriaCount, isMade, moreLine, pinnedLine, planSteps, specOutline, SUMMARY_CRITERIA, worktreeLine } from "./project-page.ts";

	interface Props {
		session: WorkspaceSession;
		/** The closed project. */
		container: ContainerDto;
		/** The workspace's address. */
		base: string;
	}

	let { session, container: current, base }: Props = $props();

	// Reopened, the project stops being a closed one while this view is still being taken down: it keeps the last one it had.
	let last = untrack(() => current);
	const container = $derived.by(() => {
		if (current) last = current;
		return last;
	});

	const containers = $derived(session.containerState!);
	const canEdit = $derived(session.canEdit);

	// ── The archive ─────────────────────────────────────────────────────
	let archive = $state.raw<ContainerArchive | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	async function load() {
		loading = true;
		error = null;
		try {
			archive = await unwrap(api.GET("/v1/containers/{id}/archive", { params: { path: { id: container.id } } }));
		} catch (err) {
			const code = (err as { code?: string }).code;
			error = code === "runner_offline" ? "The archive is on the runner, which is offline. It can be read again when the runner is back." : code === "archive_not_found" ? "This project's files are no longer in the archive." : errorText(err);
		} finally {
			loading = false;
		}
	}
	// Read once, and again when the runner comes back.
	$effect(() => {
		void session.runnerOnline;
		untrack(() => void load());
	});

	const outline = $derived(specOutline(archive?.spec ?? ""));
	const shown = $derived(outline.criteria.slice(0, SUMMARY_CRITERIA));
	const done = $derived(outline.criteria.length ? outline.criteria.filter((item) => item.done).length : container.criteria.done);
	const total = $derived(outline.criteria.length || container.criteria.total);
	const blocks = $derived(archive?.blocks ?? []);
	const made = $derived(blocks.filter((block) => isMade(block.type)));
	const pinned = $derived(blocks.filter((block) => block.pinned && !isMade(block.type)));
	const linked = $derived(blocks.filter((block) => !block.pinned && !isMade(block.type) && block.type !== "repo"));
	let pinnedOpen = $state(false);

	let folded = $state.raw<ReadonlySet<string>>(new Set());
	function fold(id: string) {
		const next = new Set(folded);
		if (!next.delete(id)) next.add(id);
		folded = next;
	}

	// ── The spec, opened to read ────────────────────────────────────────
	let specOpen = $state(false);
	/** The archived text as a document of its own: nothing is connected, nothing can be typed. */
	const specFragment = $derived.by(() => {
		const text = archive?.spec ?? "";
		return untrack(() => {
			const fragment = new Y.Doc().getXmlFragment("spec");
			if (text.trim()) applyMarkdownToFragment(fragment, text, "archive");
			return fragment;
		});
	});
	let pageWidth = $state(0);
	const SPEC_WIDTH = 760;

	// ── Reopen ──────────────────────────────────────────────────────────
	async function reopen() {
		if (await containers.reopen(container.id)) session.toast(`Reopened "${container.title}". Its worktrees are checked out again.`);
		else session.toast(containers.error ?? "The project could not be reopened.", "error");
	}
	let menuAnchor = $state<HTMLElement | null>(null);
	const repos = $derived(container.repos);
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key === "Escape" && specOpen && !event.defaultPrevented && !document.querySelector("[role='dialog'][aria-modal='true'], [role='menu']")) specOpen = false;
	}}
/>

<header class="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-bg px-4 py-2 md:min-h-14 md:px-6" data-project-header>
	<div class="flex min-w-0 items-center gap-2 max-sm:basis-full sm:shrink">
		<h1 class="m-0 min-w-0 truncate text-h3 font-bold" title={container.title} data-project-title>{container.title}</h1>
		<Tag>Project</Tag>
	</div>
	<span class="flex flex-none" data-status-pill="closed"><Status label={container.closedAt ? `Finished ${relativeTime(container.closedAt)}` : "Finished"} tone="neutral" /></span>
	<span class="flex-1"></span>
	{#if canEdit}
		<span class="flex flex-none items-center gap-2">
			<Button variant="primary" loading={containers.isBusy(container.id, "reopen")} disabled={!session.runnerOnline} title={session.runnerOnline ? undefined : "It can be reopened when the runner is back online."} onclick={() => void reopen()}>Reopen</Button>
			<IconButton label="More" variant="outline" size={viewport.phone ? 44 : 32} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton>
		</span>
	{/if}
</header>

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={pageWidth} data-container-state="closed">
	<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-scroll data-project-page="closed">
		<div class="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-5 pb-16 pt-5 max-sm:px-4 max-sm:pt-4">
			<p class="m-0 text-body text-fg-muted" data-closed-note>
				This project is finished. Its worktrees and its box were removed; its spec, its context and what it made are kept to read.
				{canEdit ? "Reopening checks its worktrees out again." : session.runnerOnline ? "Someone who can edit this workspace can reopen it." : "It can be reopened when the runner is back online."}
				<a href={base} class="text-accent-text underline underline-offset-2">Back to the workspace</a>
			</p>

			<ReportCard {session} {container} {base} />

			<div id="spec" data-project-section="spec">
				<ListSection label="Spec" count={criteriaCount(done, total)} open={!folded.has("spec")} ontoggle={() => fold("spec")}>
					<ProjectSpecSummary
						title={outline.title || container.title}
						goal={outline.goal}
						criteria={shown}
						more={moreLine({ criteria: outline.criteria.length, shown: shown.length, steps: planSteps(container) })}
						{loading}
						{error}
						empty="The spec was empty when the project was finished."
						onopen={archive?.spec?.trim() ? () => (specOpen = true) : undefined}
					>
						{#if total > 0 && !error}<div class="pt-2" data-criteria={`${done}/${total}`}><CriteriaProgress {done} {total} ticks={container.criteria.ticks} lastCheck={container.criteria.lastCheck} /></div>{/if}
						{#if error}<div class="pt-1"><Button variant="secondary" size="sm" onclick={() => void load()}>Try again</Button></div>{/if}
					</ProjectSpecSummary>
				</ListSection>
			</div>

			<div id="worktrees" data-project-section="worktrees">
				<ListSection label="Worktrees" count={repos.length ? "Removed" : "No repository"} open={!folded.has("worktrees")} ontoggle={() => fold("worktrees")}>
					{#each repos as repo (repo.slug)}
						{@const line = worktreeLine({ ...repo, worktreeRemoved: repo.mode === "worktree" })}
						<ProjectRow icon={repo.mode === "readonly" ? "lock" : "branch"} title={repo.fullName} mono sub={line.sub} meta={[line.changes, repo.mode === "worktree" && !line.pr ? "No pull request" : ""].filter(Boolean)} muted data={{ "data-worktree-row": repo.slug }}>
							{#if line.pr}<a href={line.pr.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-accent-text underline underline-offset-2 max-sm:min-h-11" data-worktree-pr={repo.pr?.state}>#{line.pr.number}, {line.pr.label.toLowerCase()}</a>{/if}
						</ProjectRow>
					{:else}
						<p class="m-0 px-4 py-3 text-body text-fg-muted" data-worktrees-state="empty">No repository was attached: the agent worked in the project's own files.</p>
					{/each}
				</ListSection>
			</div>

			<div id="context" data-project-section="context">
				<ListSection label="Context" count={archive ? contextCount(linked.length, pinned.length) : ""} open={!folded.has("context")} ontoggle={() => fold("context")}>
					{#if loading}
						<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-context-state="loading"><Spinner size={14} />Reading the archive.</p>
					{:else if error}
						<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="error">{error}</p>
					{:else}
						{#each linked as block (block.id)}
							<ProjectRow kind={BLOCK_KIND[block.type] ?? "Block"} title={block.title || "Untitled"} mono={block.type === "code" || block.type === "file"} meta={block.detail ? [block.detail] : []} data={{ "data-context-block": block.id }} />
						{/each}
						{#if pinned.length > 0}
							<ProjectRow icon="pin" title="From Pinned" expanded={pinnedOpen} ontoggle={() => (pinnedOpen = !pinnedOpen)} meta={[pinnedLine(pinned.length, pinned.filter((block) => block.excluded).length)]} data={{ "data-context-pinned": String(pinned.length) }} />
							{#if pinnedOpen}
								{#each pinned as block (block.id)}
									<ProjectRow depth={1} kind={BLOCK_KIND[block.type] ?? "Block"} title={block.title || "Untitled"} mono={block.type === "code" || block.type === "file" || block.type === "repo"} muted={block.excluded} meta={block.excluded ? ["Left out of this project"] : []} data={{ "data-context-pin": block.id }} />
								{/each}
							{/if}
						{/if}
						{#if linked.length + pinned.length === 0}
							<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="empty">Nothing was linked to this project.</p>
						{/if}
					{/if}
				</ListSection>
			</div>

			{#if made.length > 0}
				<div id="made" data-project-section="made" data-made={made.length}>
					<ListSection label="Made by this project" count={made.length} open={!folded.has("made")} ontoggle={() => fold("made")}>
						{#each made as block (block.id)}
							<ProjectRow kind={BLOCK_KIND[block.type] ?? "Block"} title={block.title || "Untitled"} meta={[block.type === "prototype" ? "Kept in the project's files" : "Merged into the workspace"]} data={{ "data-made-block": block.id }} />
						{/each}
					</ListSection>
				</div>
			{/if}
		</div>
	</div>
	{#if specOpen}
		{@const side = pageWidth >= SPEC_WIDTH + 480}
		<div class={["absolute inset-y-0 right-0 z-30 flex", !side && "left-0"]} style={side ? `width:${SPEC_WIDTH}px` : undefined} data-spec-opened="spec">
			<SpecPanel variant={side ? "side" : "full"} project={{ label: "Finished", tone: "neutral" }} where="As it was when the project was finished" class="min-w-0 flex-1" onclose={() => (specOpen = false)}>
				{#key specFragment}
					<div class="max-w-[72ch] pl-5 text-reading" data-spec-editor data-spec-source="archive">
						<RichEditor label="Spec" fragment={specFragment} provider={null} user={{ name: session.user.name, color: personColor(session.user.id) }} editable={false} blocks={false} placeholder="This spec is empty." />
					</div>
				{/key}
			</SpecPanel>
		</div>
	{/if}
</div>

{#if menuAnchor}
	<Menu anchor={menuAnchor} placement="bottom-end" width={220} label="Project menu" onclose={() => (menuAnchor = null)}>
		<MenuItem tone="danger" disabled={containers.isBusy(container.id)} onselect={() => session.deleteContainer(container.id, container.slug)}>Delete forever…</MenuItem>
	</Menu>
{/if}
