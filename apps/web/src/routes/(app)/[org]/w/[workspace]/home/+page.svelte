<script lang="ts">
	/*
	 * Home: what do you want to work on (the work composer, on the workspace's one draft: what is written here is what
	 * the dock shows elsewhere), then what needs you and what is in progress. While the getting-started guide is open,
	 * Home is the guide.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Icon, IconButton, Spinner, WorkRow } from "@yard/shared/ui";
	import { containerProgress, statusCriteria, type ContainerDto } from "#lib/state/containers.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import GettingStarted from "#lib/workspace/GettingStarted.svelte";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { investigationsOf } from "#lib/workspace/investigations.ts";
	import { tabHref } from "#lib/workspace/places.ts";
	import { projectGroup, projectStatus } from "#lib/workspace/project-groups.ts";
	import WorkComposer from "#lib/workspace/WorkComposer.svelte";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("home")));

	const draft = $derived(session.work);
	const PLACEHOLDER = "Fix the overlap in the sign-in dialog. Plan the onboarding flow. Find out why sign-in is slow.";
	// While the guide is open (neither hidden nor complete), Home is the guide; a row of it brings the composer up over it.
	const guide = $derived(!!session.quickStart);
	let asking = $state(false);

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
	const open = (container: ContainerDto) => session.openContainer(container.id, container.slug);
</script>

<svelte:head><title>Home · {workspace.name} · Yard</title></svelte:head>

{#snippet heading(title: string, count: number)}
	<div class="flex min-h-9 items-center gap-2 pb-2"><h2 class="m-0 flex-1 text-body font-bold">{title}</h2>{#if count > 0}<span class="flex-none text-small font-normal text-fg-muted" data-home-count>{count}</span>{/if}</div>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="home">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[880px] flex-col gap-6 px-8 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			{#if guide}
				{#if asking}
					<section class="flex flex-col gap-3" aria-label="What do you want to work on?" data-home-ask>
						<div class="flex items-center gap-2">
							<h2 class="m-0 min-w-0 flex-1 text-h3 font-bold">What do you want to work on?</h2>
							<IconButton label="Close" size={32} onclick={() => (asking = false)}><Icon name="close" size={16} /></IconButton>
						</div>
						{#if draft}<WorkComposer {draft} inline placeholder={PLACEHOLDER} autofocus rows={3} onescape={() => (asking = false)} />{/if}
					</section>
				{/if}
				<GettingStarted
					{session}
					onrequest={(kind) => {
						if (draft) {
							draft.mode = kind === "spec" ? "work" : kind;
							draft.specFirst = kind === "spec";
						}
						asking = true;
					}}
					oninvite={() => (shareRequest.open = true)}
				/>
			{:else}
				<h1 class="m-0 text-h1 font-bold">What do you want to work on?</h1>
				{#if draft}<WorkComposer {draft} inline placeholder={PLACEHOLDER} rows={3} />{/if}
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
									<WorkRow title={item.title} href={tabHref(base, item.sheetId)} status={{ label: "Investigating", tone: "info" }} detail={`Posts to a tab of the board ${item.board}`} action="Open" onopen={() => void goto(tabHref(base, item.sheetId))} />
								</div>
							{/each}
						</div>
					{/if}
				</section>
			{/if}
		</div>
	</div>
</div>
