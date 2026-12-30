<script lang="ts">
	/*
	 * Overview: the done work in one place. The report and the pictures (the same cards Changes had), the plan with how
	 * many criteria are met, what changed in git per worktree, and short Context and Crew cards. Each card links to the
	 * tab that has the whole of it; a card with nothing to show is not drawn.
	 */
	import { AgentLogo, Card, EmptyState, Icon, Status } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import { projectPlan } from "#lib/container/progress.ts";
	import { worktreeLine } from "#lib/container/project-page.ts";
	import ReportCard from "#lib/container/ReportCard.svelte";
	import ScreenshotsCard from "#lib/container/ScreenshotsCard.svelte";
	import { NeedsCard } from "@yard/shared/ui";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { connectUrl } from "#lib/runners/settings-param.ts";
	import { projectRemote } from "#lib/container/remote-runs.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import SubProjectsCard from "./SubProjectsCard.svelte";
	import type { ProjectPage } from "./project.svelte.ts";

	interface Props {
		project: ProjectPage;
	}

	let { project }: Props = $props();
	// The current worktree's files are read as on Changes.
	// svelte-ignore state_referenced_locally
	project.changes.follow();
	const container = $derived(project.container!);
	const changes = $derived(project.changes);
	const git = $derived(changes.git);
	const LINK = "inline-flex min-h-6 items-center border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
	const STATUS_TONE: Record<string, string> = { A: "text-ok-text", M: "text-warn-text", D: "text-danger-text", R: "text-accent-text", U: "text-ok-text" };

	const hasPlan = $derived(project.tabIds.includes("plan"));
	const criteria = $derived(project.criteria);
	const plan = $derived(projectPlan(container));
	const steps = $derived(plan?.steps.length ? plan.steps.map((step) => ({ text: step.text, done: step.status === "done" })) : project.outline.criteria.map((one) => ({ text: one.text, done: one.done })));
	const worktrees = $derived(changes.worktrees);
	const removed = $derived(changes.removed);
	const attachedRows = $derived(project.attachmentRows.filter((row) => !row.depth));
	const crew = $derived(project.crew);
	$effect(() => {
		if (container.id && !crew.loaded) void crew.load();
	});
	const changedRules = $derived(crew.rules.filter((rule) => rule.changed).length);
	const hasReport = $derived(!!container.reportAt);
	const shots = $derived(project.screenshots);
	const empty = $derived(!hasReport && !shots.length && !hasPlan && !worktrees.length && !removed.length && !attachedRows.length);
	const percent = $derived(criteria.total ? Math.round((criteria.done / criteria.total) * 100) : 0);
	// Remote runs (docs/runner.md → Remote runs): the project's need, the runner picked for it, and its runs.
	const remote = $derived(projectRemote(container.id));
	$effect(() => remote.watch());
	const needs = $derived(remote.needs);
</script>

<div class="flex min-w-0 flex-col gap-4 p-5 max-sm:p-4" data-project-overview>
	{#if empty}
		<EmptyState title="Nothing to sum up yet">The report, the plan and what changed show here once the work has started.</EmptyState>
	{/if}

	{#if hasReport}
		<div id="report" data-overview-card="report"><ReportCard session={project.session} {container} base={project.base} /></div>
	{/if}

	{#if needs?.need}
		<div data-overview-card="needs">
			<NeedsCard
				label={needs.needLabel ?? ""}
				why={needs.need.why}
				metHere={needs.metHere}
				runners={needs.runners}
				chosenId={needs.chosen?.id ?? null}
				runs={remote.runs}
				canAct={project.canEdit && needs.canChoose}
				loaded={remote.loaded}
				busy={remote.busy}
				error={remote.error}
				openRun={remote.openRun}
				log={remote.log}
				fileUrl={project.srcOf}
				onchoose={(id, scope) => void remote.choose(id, scope)}
				scope={remote.scope}
				onscope={(scope) => (remote.scope = scope)}
				onconnectmachine={() => void goto(connectUrl(page.url.href, true, project.session.workspace?.id ?? null))}
				onprobe={(id) => void remote.probe(id)}
				oncancel={(id) => void remote.cancel(id)}
				ontogglelog={(id) => void remote.toggleLog(id)}
			/>
		</div>
	{/if}

	{#if shots.length}
		<div data-overview-card="screenshots"><ScreenshotsCard paths={shots} srcOf={project.srcOf} hrefOf={project.shotHref} /></div>
	{/if}

	{#if project.subProjects.children.length || project.canEdit}
		<SubProjectsCard
			subs={project.subProjects}
			branch={worktrees.find((repo) => repo.mode === "worktree")?.branch ?? null}
			canEdit={project.canEdit}
			hrefOf={(child) => project.session.containerHref(child.slug)}
			waitForChecks={!!project.session.workspace?.mergeQueueWaitForChecks}
			queueBusy={!!project.containers.busy?.startsWith("queue:")}
			onsettings={() => void openSettings("general")}
		/>
	{/if}

	<div class="grid min-w-0 grid-cols-2 gap-4 max-lg:grid-cols-1">
		{#if hasPlan}
			<Card page title="Plan" data={{ "data-overview-card": "plan" }}>
				{#snippet actions()}<a href={project.hrefFor("plan")} class={LINK} data-overview-open="plan">Open Plan</a>{/snippet}
				<div class="flex min-w-0 flex-col gap-3">
					{#if criteria.total}
						<div class="flex flex-col gap-1.5" data-overview-criteria={`${criteria.done}/${criteria.total}`}>
							<p class="m-0 text-(length:--text-sm)/(--lh) text-fg"><span class="font-bold">{criteria.done} of {criteria.total}</span> criteria met</p>
							<div class="h-1.5 overflow-hidden rounded-full bg-bg-subtle" role="progressbar" aria-label="Criteria met" aria-valuemin={0} aria-valuemax={criteria.total} aria-valuenow={criteria.done}>
								<div class="h-full rounded-full bg-ok" style:width={`${percent}%`}></div>
							</div>
						</div>
					{/if}
					{#if steps.length}
						<ol class="m-0 flex list-none flex-col gap-1 p-0" data-overview-steps>
							{#each steps.slice(0, 8) as step, index (index)}
								<li class="flex min-w-0 items-start gap-2 text-(length:--text-sm)/(--lh)">
									<Icon name={step.done ? "check-circle" : "circle"} size={16} class={step.done ? "mt-0.5 flex-none text-ok-text" : "mt-0.5 flex-none text-(--text-2)"} />
									<span class={["min-w-0", step.done ? "text-fg" : "text-(--text-2)"]}>{step.text}</span>
								</li>
							{/each}
						</ol>
						{#if steps.length > 8}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">And {plural(steps.length - 8, "more step")} on Plan.</p>{/if}
					{:else if !criteria.total}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No steps yet.</p>
					{/if}
				</div>
			</Card>
		{/if}

		{#if worktrees.length || removed.length}
			<Card page title="Git changes" data={{ "data-overview-card": "git" }}>
				{#snippet actions()}{#if worktrees.length}<a href={project.hrefFor("changes")} class={LINK} data-overview-open="changes">Open Changes</a>{/if}{/snippet}
				<div class="flex min-w-0 flex-col gap-4">
					{#each [...worktrees, ...removed] as repo (repo.linkId)}
						{@const line = worktreeLine(repo)}
						{@const files = git && changes.current?.linkId === repo.linkId && git.loaded ? git.files : null}
						<section class="flex min-w-0 flex-col gap-2" data-overview-repo={repo.slug}>
							<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
								<Icon name="git-branch" size={16} class="flex-none text-(--text-2)" />
								<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) font-bold text-fg">{repo.fullName}</span>
								<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{repo.branch} → {repo.base.replace(/^origin\//, "")}</span>
							</div>
							<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh)" data-overview-stats>
								<span class="font-mono"><span class="text-ok-text">+{repo.additions}</span> <span class="text-danger-text">−{repo.deletions}</span></span>
								{#if files}<span class="text-(--text-2)">{plural(files.length, "file")}</span>{/if}
								<span class="text-(--text-2)">{plural(repo.commits, "commit")}</span>
								{#if line.state}<Status label={line.state.label} tone={line.state.tone} />{/if}
								{#if repo.worktreeRemoved}<span class="text-(--text-2)">Worktree removed</span>{/if}
							</div>
							{#if files?.length}
								<ul class="m-0 flex list-none flex-col gap-0.5 p-0" data-overview-files>
									{#each files.slice(0, 6) as file (file.path)}
										<li class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh)">
											<span class={["w-3 flex-none font-mono font-semibold", STATUS_TONE[file.status] ?? "text-(--text-2)"]}>{file.status === "U" ? "A" : file.status}</span>
											<span class="min-w-0 flex-1 truncate font-mono" title={file.path}>{file.path.split("/").pop()}</span>
											<span class="flex-none font-mono tabular-nums"><span class="text-ok-text">+{file.additions}</span> <span class="text-danger-text">−{file.deletions}</span></span>
										</li>
									{/each}
								</ul>
								{#if files.length > 6}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">And {plural(files.length - 6, "more file")}.</p>{/if}
							{/if}
							<div class="flex flex-wrap items-center gap-3">
								{#if line.pr}<a href={line.pr.url} target="_blank" rel="noopener noreferrer" class={LINK} data-overview-pr={repo.pr?.state}>PR #{line.pr.number} {line.pr.label}</a>{:else if !repo.worktreeRemoved}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">No pull request</span>{/if}
								{#if !repo.worktreeRemoved && worktrees.length > 1}<button type="button" class={LINK} onclick={() => void project.showGit(repo.slug)}>Open in Changes</button>{/if}
							</div>
						</section>
					{/each}
				</div>
			</Card>
		{/if}

		{#if attachedRows.length}
			<Card page title={`Context · ${attachedRows.length}`} data={{ "data-overview-card": "context" }}>
				{#snippet actions()}<a href={project.hrefFor("context")} class={LINK} data-overview-open="context">Open Context</a>{/snippet}
				<ul class="m-0 flex list-none flex-col gap-1 p-0">
					{#each attachedRows.slice(0, 5) as row (row.key)}
						<li class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh)">
							<Icon name={row.ref?.kind === "doc" ? "file-text" : row.ref?.kind === "file" ? "file" : "paperclip"} size={16} class="flex-none text-(--text-2)" />
							<span class="min-w-0 flex-1 truncate">{row.label}</span>
							{#if row.ref?.kind === "doc"}<span class="flex-none text-(--text-2)">Doc</span>{/if}
						</li>
					{/each}
				</ul>
				{#if attachedRows.length > 5}<p class="m-0 mt-1 text-(length:--text-sm)/(--lh) text-(--text-2)">And {plural(attachedRows.length - 5, "more")}.</p>{/if}
			</Card>
		{/if}

		<Card page title="Crew" data={{ "data-overview-card": "crew" }}>
			{#snippet actions()}<a href={project.hrefFor("crew")} class={LINK} data-overview-open="crew">Open Crew</a>{/snippet}
			<div class="flex min-w-0 flex-col gap-1.5 text-(length:--text-sm)/(--lh)">
				{#if container.agent.provider}
					<p class="m-0 flex items-center gap-2"><AgentLogo provider={container.agent.provider} size={18} /><span class="min-w-0 truncate">Works on {container.agent.model ?? container.agent.provider}</span></p>
				{/if}
				{#if crew.running.length}<p class="m-0 text-fg">{plural(crew.running.length, "thread")} running now</p>{/if}
				{#if crew.loaded}<p class="m-0 text-(--text-2)" data-overview-rules>{plural(crew.shown.length, "rule")}{changedRules ? `, ${changedRules} changed for this project` : ", as the workspace has them"}</p>{/if}
			</div>
		</Card>
	</div>
</div>
