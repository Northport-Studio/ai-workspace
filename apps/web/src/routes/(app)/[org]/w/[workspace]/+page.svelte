<script lang="ts">
	/*
	 * Home: what needs doing (the start box, on the workspace's one draft: it stays while the person moves around), then
	 * where they left off: what waits for them, their open tabs and what they opened lately. The getting-started guide
	 * stands under the start box while it is open. Old links with `?doc=`, `?sheet=` or `?canvas=` go to their pages.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { GoalSteps, Icon, Spinner, WorkRow } from "@yard/shared/ui";
	import { containerProgress, statusCriteria, type ContainerDto } from "#lib/state/containers.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import GettingStarted from "#lib/workspace/GettingStarted.svelte";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { investigationHref, investigationsOf } from "#lib/workspace/investigations.ts";
	import { libraryHref } from "#lib/library/screen.svelte.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { prototypeHref } from "#lib/workspace/nav-items.svelte.ts";
	import { MAIN_SHEET } from "#lib/workspace/places.ts";
	import { FREQUENT_AT, listFor } from "#lib/workspace/recent.ts";
	import { goalDocIds } from "#lib/workspace/goal-docs.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { projectGroup, projectStatus } from "#lib/workspace/project-groups.ts";
	import StartBox from "#lib/workspace/StartBox.svelte";
	import BindPrompt from "#lib/crew/BindPrompt.svelte";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => {
		const query = page.url.searchParams;
		const doc = query.get("doc");
		const sheet = query.get("sheet");
		const canvas = query.get("canvas");
		if (!doc && !sheet && !canvas) return;
		const rest = new URLSearchParams(page.url.search);
		rest.delete("doc");
		if (!doc) rest.delete("sheet");
		const text = rest.size ? `?${rest}` : "";
		untrack(() => void goto(doc ? `${base}/docs/${encodeURIComponent(doc)}${text}` : `${base}/canvases/${encodeURIComponent(sheet ?? MAIN_SHEET)}${text}`, { replaceState: true }));
	});
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("home")));

	const draft = $derived(session.work);
	// New project from another page: the start box is what it came for.
	$effect(() => {
		const current = draft;
		const field = current?.inline[0];
		if (current?.dock === "open" && field)
			untrack(() => {
				current.close();
				field.focus();
			});
	});
	const PLACEHOLDER = "Describe it, paste an error, or drag in anything you are reading.";
	const guide = $derived(!!session.quickStart);

	const store = $derived(session.containerState);
	const loading = $derived(!store?.loaded);
	const byNewest = (a: ContainerDto, b: ContainerDto) => b.updatedAt.localeCompare(a.updatedAt);
	const needsYou = $derived(session.containers.filter((container) => ["needs_you", "review"].includes(projectGroup(container))).sort((a, b) => Number(projectGroup(b) === "needs_you") - Number(projectGroup(a) === "needs_you") || byNewest(a, b)));
	const working = $derived(session.containers.filter((container) => projectGroup(container) === "running").sort(byNewest));
	const investigations = $derived(investigationsOf(session.sheets).filter((item) => item.state === "running"));
	const inProgress = $derived(working.length + investigations.length);

	function needsDetail(container: ContainerDto): string | undefined {
		if (projectGroup(container) === "review") {
			const criteria = statusCriteria(container);
			return criteria.total > 0 ? `${criteria.done} of ${criteria.total} criteria done` : undefined;
		}
		return container.agentState === "awaiting_input" ? "The agent asks a question" : (container.error ?? undefined);
	}
	function workDetail(container: ContainerDto): string | undefined {
		const progress = containerProgress(container);
		if (progress && progress.total > 0) return `${progress.done} of ${progress.total} steps done`;
		return container.status === "creating" ? (container.flow === "spec" ? "Writing the spec" : "Setting up") : undefined;
	}
	/**
	 * What this person opened lately in this workspace (their account's list, so never another person's), each one
	 * still there: a doc or prototype of the workspace, a project, an investigation. A file is kept as it was opened.
	 */
	const recent = $derived.by(() => {
		const sheets = session.sheets;
		if (!sheets?.loaded || !session.containerState?.loaded) return [];
		const { library } = sheets;
		// A goal's goal.md is not a doc of its own here: its goal's page shows it.
		const goalDocs = goalDocIds(session.goals?.items);
		const rows: { key: string; icon: "file-text" | "monitor" | "layers" | "search" | "folder"; kind: string; title: string; href: string; at: string; often: boolean }[] = [];
		for (const item of listFor(preferences.value.recent ?? [], workspace.id)) {
			const common = { key: `${item.kind}:${item.id}`, title: item.title, at: item.at, often: item.count >= FREQUENT_AT };
			if (item.kind === "doc") {
				const doc = library.docs.find((d) => d.id === item.id);
				if (doc && !doc.archived && !goalDocs.has(doc.id)) rows.push({ ...common, title: doc.title, icon: "file-text", kind: "Doc", href: libraryHref(base, doc.sheetId, { doc: item.id }) });
			} else if (item.kind === "prototype") {
				const proto = library.prototypes.find((p) => p.id === item.id);
				if (proto && !proto.archived) rows.push({ ...common, title: proto.title, icon: "monitor", kind: "Prototype", href: prototypeHref(base, proto.sheetId, item.id) });
			} else if (item.kind === "project") {
				const container = session.containers.find((c) => c.id === item.id);
				if (container) rows.push({ ...common, title: container.title, icon: "layers", kind: "Project", href: `${base}/c/${container.slug}` });
			} else if (item.kind === "research") {
				const found = investigationsOf(sheets).find((i) => i.sheetId === item.id);
				if (found) rows.push({ ...common, title: found.title, icon: "search", kind: "Research project", href: investigationHref(base, found, sheets) });
			} else {
				rows.push({ ...common, icon: "folder", kind: "File", href: `${base}/files?path=${encodeURIComponent(item.id)}` });
			}
		}
		return rows.slice(0, 8);
	});
	const open = (container: ContainerDto) => session.openContainer(container.id, container.slug);
</script>

<svelte:head><title>Home · {workspace.name} · Yard</title></svelte:head>

{#snippet heading(title: string, count: number)}
	<div class="flex min-h-9 items-center gap-2 pb-2"><h2 class="m-0 flex-1 text-body font-bold">{title}</h2>{#if count > 0}<span class="flex-none text-small font-normal text-fg-muted" data-home-count>{count}</span>{/if}</div>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="home">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-8 pb-16 pt-[72px] max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<h1 class="m-0 text-h1 font-bold">What needs doing?</h1>
			{#if draft}
				{#if session.canEdit}<BindPrompt workspaceId={session.workspace!.id} agent={draft.agent} toast={(text, tone) => session.toast(text, tone)} />{/if}
				<StartBox {draft} inline plain placeholder={PLACEHOLDER} rows={3} />
			{/if}
			<!-- Goal mode: what a goal goes through, right under the composer. -->
			{#if draft?.mode === "goal"}<GoalSteps />{/if}
			{#if guide}
				<GettingStarted
					{session}
					onrequest={(kind) => {
						if (draft) {
							draft.mode = kind === "spec" ? "work" : kind;
							draft.specFirst = kind === "spec";
							draft.inline[0]?.focus();
						}
					}}
					oninvite={() => (shareRequest.open = true)}
				/>
			{/if}

			{#if !guide && recent.length > 0}
				<section class="flex flex-col" aria-label="Pick up where you left off" data-home-section="recent">
					{@render heading("Pick up where you left off", 0)}
					<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0">
						{#each recent as row (row.key)}
							<li data-home-recent={row.key}>
								<a href={row.href} class="flex min-h-11 items-center gap-3 px-4 py-2 text-body text-fg no-underline hover:bg-surface-hover" onclick={(event) => { if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.button)) { event.preventDefault(); void goto(row.href); } }}>
									<Icon name={row.icon} size={16} class="flex-none text-fg-muted" />
									<span class="min-w-0 flex-1 truncate">{row.title}</span>
									{#if row.often}<span class="flex-none text-small text-fg-muted" title="Opened often in the last 30 days">often</span>{/if}
									<span class="flex-none text-small text-fg-muted">{row.kind}</span>
									<span class="w-20 flex-none text-right text-small text-fg-muted">{relativeTime(row.at)}</span>
								</a>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{#if guide}
				<!-- The guide stands alone until it is hidden or done. -->
			{:else if loading}
				<p class="m-0 flex items-center gap-2 text-body text-fg-muted" role="status" data-home-state="loading"><Spinner size={14} />Loading what is under way.</p>
			{:else if needsYou.length > 0 || inProgress > 0}
				<section class="flex flex-col" aria-label="Needs you" data-home-section="needs-you">
					{@render heading("Needs you", needsYou.length)}
					{#if needsYou.length === 0}
						<p class="m-0 rounded-panel border border-dashed border-line-strong px-4 py-3 text-body text-fg-muted" data-home-state="empty">Nothing waits for you.</p>
					{:else}
						<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
							{#each needsYou as container (container.id)}
								{@const review = projectGroup(container) === "review"}
								<div class="contents" data-home-row={container.slug} data-home-action={review ? "review" : "answer"}>
									<WorkRow title={container.title} href="{base}/c/{container.slug}" status={projectStatus(container)} detail={needsDetail(container)} additions={review ? container.additions : 0} deletions={review ? container.deletions : 0} action={review ? "Review" : "Answer"} prominent onopen={() => open(container)} />
								</div>
							{/each}
						</div>
					{/if}
				</section>

				<section class="flex flex-col" aria-label="In progress" data-home-section="in-progress">
					{@render heading("In progress", inProgress)}
					{#if inProgress === 0}
						<p class="m-0 rounded-panel border border-dashed border-line-strong px-4 py-3 text-body text-fg-muted" data-home-state="empty">Nothing is running right now.</p>
					{:else}
						<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
							{#each working as container (container.id)}
								<div class="contents" data-home-row={container.slug} data-home-action="open">
									<WorkRow title={container.title} href="{base}/c/{container.slug}" status={projectStatus(container)} detail={workDetail(container)} additions={container.additions} deletions={container.deletions} action="Open" onopen={() => open(container)} />
								</div>
							{/each}
							{#each investigations as item (item.sheetId)}
								<div class="contents" data-home-investigation={item.sheetId}>
									<WorkRow title={item.title} href={investigationHref(base, item, session.sheets)} status={{ label: "Working", tone: "info" }} detail={item.docId ? "Answers in its own doc" : "Posts to a canvas of its own"} action="Open" onopen={() => void goto(investigationHref(base, item, session.sheets))} />
								</div>
							{/each}
						</div>
					{/if}
				</section>
			{/if}
		</div>
	</div>
</div>
