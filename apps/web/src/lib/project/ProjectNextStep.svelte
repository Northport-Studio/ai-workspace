<script lang="ts">
	import ConflictNotice from "./ConflictNotice.svelte";
	import OpenCriteria from "./OpenCriteria.svelte";
	import SetupFailureDetails from "./SetupFailureDetails.svelte";

	/*
	 * The next step of a project, in its header: why it waits in plain words, the only primary button it has, and what
	 * goes with it behind its chevron (conflict and open-criteria cards, the links after a done project's step), a
	 * failure under the header, and the dialogs its steps confirm with.
	 */
	import { Banner, ConfirmDialog, GitOperationDialog, NextStepBar, QueueMergeDialog, Button, Icon } from "@yard/shared/ui";
	import { NextStepSystem } from "./next-step.svelte.ts";
	import type { ProjectPage } from "./project.svelte.ts";

	interface Props {
		project: ProjectPage;
	}

	let { project }: Props = $props();
	// svelte-ignore state_referenced_locally
	const step = new NextStepSystem({ session: () => project.session, view: () => project.view, container: () => project.container!, ongit: (repo) => void project.showGit(repo), onanswer: () => project.showChat(), oncriteria: () => project.showCriteria(), prototype: () => project.screens.proto });
	const container = $derived(project.container!);
	const bar = $derived(step.bar);
	const changes = $derived(project.changes);
	const setupDetail = $derived(bar.state === "setup-failed" ? (container.errorDetail ?? null) : null);
	const hasDetails = $derived(!!setupDetail || (bar.state === "done" && (project.canEdit || step.conflicting.length > 0 || step.openCount > 0)) || (project.canEdit && changes.canFollowUp && project.tab === "changes"));
	/** Offline, nothing moves it on: the step says it waits ("Merge waits for the runner"). */
	const blocked = $derived.by(() => {
		const main = bar.actions.find((action) => action.primary) ?? bar.actions[0];
		return project.offline && main ? `${main.label} waits for the computer` : undefined;
	});
	/** The open-criteria card behind the chevron has Continue working and Accept as is: the main step does not repeat them as variants. */
	const actions = $derived(bar.state === "done" && step.openCount > 0 ? bar.actions.map((action) => (action.id === "criteria" ? { ...action, more: undefined } : action)) : bar.actions);
	const LINK = "min-h-6 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline decoration-line-strong underline-offset-2 hover:text-fg disabled:opacity-55 max-sm:min-h-11";
</script>

{#snippet details()}
	{#if setupDetail}
		<SetupFailureDetails detail={setupDetail} expanded={step.setupDetailOpen} ontoggle={(open) => (step.setupDetailOpen = open)} copied={step.setupDetailCopied} oncopy={() => void step.copySetupDetail()} />
	{/if}
	{#if bar.state === "done" && (step.conflicting.length > 0 || step.openCount > 0)}
		<div class="flex flex-col gap-2">
			{#each step.conflicting as repo (repo.slug)}
				<ConflictNotice
					title={`${repo.slug} #${repo.pr!.number} conflicts with ${step.baseName(repo.base)}`}
					files={step.conflictFiles[step.conflictKey(repo)] ?? []}
					loading={step.conflictFiles[step.conflictKey(repo)] == null}
					resolving={step.resolvingRepo === repo.slug}
					busy={step.gitBusy === "resolve"}
					manualBusy={step.gitBusy === "manual"}
					onmanual={() => void step.resolveByHand(repo)}
					expanded={step.cardExpanded(`conflict:${repo.slug}`)}
					ontoggle={step.cardToggle(`conflict:${repo.slug}`)}
					onresolve={() => void step.resolve(repo)}
				/>
			{/each}
			{#if step.openCount > 0}
				<OpenCriteria
					open={step.openCount}
					total={step.ranked ? container.criteria.breakdown!.priorities.must.total : container.criteria.total}
					unit={step.ranked ? "must-haves" : "criteria"}
					items={step.ranked ? container.criteria.open.filter((item) => (item.priority ?? "must") === "must") : container.criteria.open}
					drafts={step.prs.filter((item) => item.state === "open" && item.draft).length}
					busy={step.busy}
					continuing={project.containers.isBusy(container.id, "start")}
					accepting={project.containers.isBusy(container.id, "accept")}
					expanded={step.cardExpanded("criteria")}
					ontoggle={step.cardToggle("criteria")}
					onreview={() => project.showCriteria()}
					oncontinue={() => void project.continueOnCriteria()}
					onaccept={() => void project.acceptCriteria()}
				/>
			{/if}
		</div>
	{/if}
	{#if project.canEdit && changes.canFollowUp && project.tab === "changes"}
		<span class="flex" data-follow-up><Button variant="secondary" size="sm" loading={changes.busy === "follow-up"} disabled={project.offline} onclick={() => void changes.followUp()}><Icon name="plus" size={16} />Follow-up worktree</Button></span>
	{/if}
	{#if bar.state === "done" && project.canEdit}
		<div class="flex flex-wrap items-center gap-x-3.5 gap-y-1" data-next-links>
			{#each step.prs as item (item.slug)}
				<a href={item.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2) underline decoration-line-strong underline-offset-2 hover:text-fg max-sm:min-h-11" data-pr-link={item.state}>{item.slug} #{item.number}{item.state === "merged" ? ", merged" : item.draft ? ", draft" : ""}</a>
			{/each}
			<span class="flex-1"></span>
			<button type="button" class={LINK} data-done-new-project onclick={() => step.newProject()}>Start a new project…</button>
			{#if step.openCount === 0}<button type="button" class={LINK} disabled={step.busy} onclick={() => void step.continueWork()}>Continue working</button>{/if}
		</div>
	{/if}
{/snippet}

{#if bar.actions.length || bar.text || bar.head || step.failure || (bar.where && project.canEdit)}
	<div class="contents" data-spec-actions data-spec-footer={container.status} data-next-state={bar.state}>
		{#if step.failure}
			<div class="order-last basis-full" data-next-failure>
				<Banner tone="red">
					{step.failure.text}
					{#if step.failure.code === "github_not_connected"}<a href="/account#github" class="underline hover:text-fg">Connect GitHub under Account</a>{/if}
					{#if step.failure.code === "agent_not_connected"}<a href="/account#agents" class="underline hover:text-fg">Connect an agent under Account</a>{/if}
				</Banner>
			</div>
		{/if}
		<NextStepBar
			where={bar.where}
			head={bar.head}
			text={bar.text}
			note={bar.note}
			working={bar.working}
			failing={bar.failing}
			tone={bar.tone}
			{actions}
			busy={step.busy || !!step.gitBusy || project.offline}
			header
			{blocked}
			onaction={(id) => step.action(id)}
			details={hasDetails ? details : undefined}
			attention={!!setupDetail || (bar.state === "done" && (step.conflicting.length > 0 || step.openCount > 0))}
			data={{ "data-working-bar": bar.state === "working" ? container.status : undefined, "data-working-agent": bar.state === "working" ? container.agentState : undefined, "data-working-line": bar.state === "watching" && bar.working ? container.agentState : undefined, "data-done-bar": bar.state === "done" ? step.done.kind : undefined, "data-spec-foot": bar.state === "draft" ? "" : undefined, "data-spec-stopped": bar.state === "stopped" || bar.state === "finished" || bar.state === "signed-out" || bar.state === "signed-in-again" ? bar.state : undefined, "data-setup-failed": bar.state === "setup-failed" ? "" : undefined }}
		/>
	</div>
{/if}

{#if step.finishingRepo}
	{@const repo = step.finishingRepo}
	<GitOperationDialog repo={repo.slug} operation={step.operationName(repo.operation)} files={repo.conflicted} busy={step.gitBusy === "manual" ? null : step.gitBusy} onresolve={() => void step.resolve(repo)} onmanual={repo.operation === "merge" && repo.conflicted.length ? () => step.openManual(repo) : undefined} onabort={() => void step.abort(repo)} onclose={() => (step.finishing = null)} />
{/if}

{#if step.confirmQueue}
	<QueueMergeDialog titles={[container.title]} waitForChecks={!!project.session.workspace?.mergeQueueWaitForChecks} busy={project.containers.isBusy(container.id, "queue")} onconfirm={(options) => void step.queue(options)} oncancel={() => (step.confirmQueue = false)} onsettings={() => step.queueSettings()} />
{/if}

{#if step.confirmPrs}
	<ConfirmDialog
		title="Open draft pull requests?"
		body={`${step.criteriaWords}. Pull requests open as drafts, with these criteria listed first; Yard marks them ready for review once the criteria are ticked or accepted.`}
		confirmLabel="Open draft PRs"
		onconfirm={() => {
			step.confirmPrs = false;
			void step.act(() => project.containers.openPrs(container.id, { allowOpenCriteria: true }), "Draft pull requests opened");
		}}
		oncancel={() => (step.confirmPrs = false)}
	/>
{/if}

{#if step.confirmMerge}
	{@const count = step.prs.filter((item) => item.state === "open").length}
	{@const andClose = step.confirmMerge === "merge-close"}
	<ConfirmDialog
		title={andClose ? `Merge ${count} pull request(s) and finish the project?` : `Merge ${count} pull request(s)?`}
		body={`Squashes ${container.repos.find((repo) => repo.pr?.state === "open")?.branch ?? "the project's branch"} into its base branch on GitHub, as you.${andClose ? "\nThen the project is finished: its worktrees and its box are removed, and it is listed under Done." : ""}`}
		confirmLabel={andClose ? "Merge and finish" : "Merge PRs"}
		onconfirm={() => step.confirmedMerge()}
		oncancel={() => (step.confirmMerge = null)}
	/>
{/if}
