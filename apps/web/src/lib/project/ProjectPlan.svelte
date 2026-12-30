<script lang="ts">
	/* Plan (D1): the request, the spec in the block editor while it is reviewed; after that the steps and criteria too, with skip and restore. */
	import { Avatar, Banner, ViewState } from "@yard/shared/ui";
	import PlanTab from "#lib/container/PlanTab.svelte";
	import ProjectProgress from "#lib/container/ProjectProgress.svelte";
	import SpecPane from "#lib/container/SpecPane.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { ProjectPage } from "./project.svelte.ts";

	interface Props {
		project: ProjectPage;
	}

	let { project }: Props = $props();
	const container = $derived(project.container!);
	const LINK = "min-h-6 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
	let width = $state(0); // ui-state: measured width
	const onanswer = () => project.showChat();
</script>

<div class="flex min-w-0 flex-col gap-4 px-5 pb-16 pt-4 max-sm:px-4" bind:clientWidth={width} data-spec-page={project.specPage ? container.status : undefined}>
	{#if project.offline}
		<Banner tone="amber">The computer is offline. This is the spec as it was last known; nothing can be started or changed until the computer is back.</Banner>
	{/if}
	{#if project.canEdit}
		<p class="m-0 flex flex-wrap items-center gap-x-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-plan-depth>
			Verification: {container.verificationDepth ?? `the workspace's (${project.session.workspace?.verificationDepth ?? "standard"})`}
			<button type="button" class={LINK} onclick={() => (project.depthDraft = container.verificationDepth ?? "")}>Change</button>
		</p>
	{/if}
	{#if project.savedLine}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-spec-saved>{project.savedLine}</p>{/if}
	{#if project.specPage && container.instructions.trim()}
		{@const long = container.instructions.length > 320}
		<div class="flex items-start gap-3 rounded-(--r-2) border border-line bg-bg-subtle px-3 py-2 text-(length:--text-sm)/(--lh)" data-spec-request>
			{#if container.createdBy}<span class="mt-0.5 flex flex-none"><Avatar name={container.createdBy.name} size={20} /></span>{/if}
			<div class="flex min-w-0 flex-1 flex-col gap-0.5">
				<span class="text-(--text-2)">{project.mine ? "Your request" : container.createdBy ? `${container.createdBy.name}'s request` : "The request"}, {relativeTime(container.createdAt)}</span>
				<span class={["whitespace-pre-wrap text-(length:--text-md)/(--lh) text-fg [overflow-wrap:anywhere]", long && !project.requestOpen && "line-clamp-3"]} data-spec-request-text>{container.instructions.trim()}</span>
				{#if long}<button type="button" class={[LINK, "self-start"]} aria-expanded={project.requestOpen} onclick={() => (project.requestOpen = !project.requestOpen)}>{project.requestOpen ? "Show less" : "Show all of it"}</button>{/if}
			</div>
			<span class="flex-none self-center whitespace-nowrap text-(--text-2) max-sm:hidden" data-spec-request-context>{project.attachedCount} attached</span>
		</div>
	{/if}
	{#if project.started}
		<PlanTab {container} criteria={project.criteria} outline={project.outline.criteria} columns={width >= 720} phone={project.phone} narrowAsk={project.criteriaNarrow} canEdit={project.canEdit && !project.offline} busy={project.containers.isBusy(container.id, "skip") || project.containers.isBusy(container.id, "restore")} {onanswer} onskip={(text, reason) => project.skipCriterion(text, reason)} onrestore={(text) => void project.restoreCriterion(text)} holding={project.holding} continuing={project.containers.isBusy(container.id, "start")} accepting={project.containers.isBusy(container.id, "accept")} acting={project.containers.isBusy(container.id)} oncontinue={() => void project.continueOnCriteria()} onaccept={() => void project.acceptCriteria()} />
	{/if}
	<ViewState viewState="ready" size="sm">
		{#snippet children()}
			<div id="spec" class="mx-auto w-full min-w-0 max-w-[72ch] text-reading" data-project-section="spec">
				<SpecPane session={project.session} view={project.view} {container} onfile={(path, repo) => project.peekFile(path, repo)} onscreens={project.showScreens} onprototype={project.openPrototype} />
			</div>
		{/snippet}
	</ViewState>
	{#if project.specPage}<div class="text-(length:--text-md)/(--lh)"><ProjectProgress {container} {onanswer} /></div>{/if}
</div>
