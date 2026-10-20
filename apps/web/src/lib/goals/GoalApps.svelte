<script lang="ts">
	/* The Apps tab of a goal: the apps of its repositories, and the changes its agents propose. */
	import { AppConfigDiff, AppRow, Banner, Button, Icon, Spinner, Status } from "@yard/shared/ui";
	import type { GoalDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { appDetail, appUrls, applyAllLabel, diffItems, GoalAppsState, proposedBy } from "./goal-apps.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		base: string;
		canEdit: boolean;
		/** How many apps it lists, for the tab's count. */
		oncount?: (n: number) => void;
	}

	let { session, goal, base, canEdit, oncount }: Props = $props();

	const view = $derived(new GoalAppsState(goal.id));
	// Read again whenever the goal changes (an agent proposed, someone applied).
	$effect(() => {
		void goal.updatedAt;
		void goal.appChanges;
		void view.load();
	});
	$effect(() => {
		if (view.data) oncount?.(view.data.apps.length);
	});

	const data = $derived(view.data);
	const repoText = $derived(data?.repos.length ? data.repos.join(", ") : goal.repos.map((r) => r.slug).join(", ") || "its repositories");
	const proposals = $derived(view.proposals);
	const fail = (message: string) => session.toast(message, "error");
	const appsHref = $derived(`${base}/apps`);
</script>

<div class="flex min-w-0 flex-col gap-4" data-goal-apps data-goal-apps-loaded={view.loaded}>
	<Banner tone="info">
		The goal agent reads the apps of <span class="font-mono">{repoText}</span> (without secret values) and changes them as the stack grows. On “Ask me”, every change waits for you here.
	</Banner>

	{#if !view.loaded}
		<div class="flex items-center gap-2 text-small text-fg-muted"><Spinner size={16} />Reading the apps…</div>
	{:else if view.error && !data}
		<Banner tone="red">{view.error}</Banner>
	{/if}

	{#if proposals.length}
		<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" data-goal-app-proposals={proposals.length}>
			<header class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line py-2 pl-4 pr-2">
				<h2 class="m-0 min-w-0 flex-1 text-body font-semibold text-fg">{proposedBy(proposals)}</h2>
				<span class="text-small text-fg-muted">{proposals.length} {proposals.length === 1 ? "change" : "changes"}</span>
				{#if canEdit}
					<Button variant="secondary" size="sm" disabled={!!view.busy} loading={view.busy === "reject-all"} onclick={() => void view.rejectAll(fail)}>Reject</Button>
					<Button variant="primary" size="sm" disabled={!!view.busy} loading={view.busy === "all"} onclick={() => void view.applyAll(fail)}>{applyAllLabel(proposals.length)}</Button>
				{/if}
			</header>
			<div class="p-4">
				<AppConfigDiff
					items={diffItems(proposals)}
					busy={view.busy}
					onapply={canEdit ? (id) => void view.apply(id, fail) : undefined}
					onreject={canEdit ? (id) => void view.reject(id, fail) : undefined}
				/>
			</div>
		</section>
	{/if}

	{#if data}
		{#each data.secretsNeeded as secret (`${secret.app}/${secret.name}`)}
			<div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border border-warn bg-warn-bg py-2 pl-4 pr-2" data-goal-secret={secret.name}>
				<Icon name="alert" size={16} class="flex-none text-warn-text" />
				<span class="min-w-0 flex-1 text-body text-fg"><span class="font-mono font-semibold">{secret.name}</span> needs a value · the app can't start without it <span class="text-small text-fg-muted">({secret.app})</span></span>
				<Button variant="secondary" size="sm" href={appsHref}>Set it</Button>
			</div>
		{/each}

		<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" data-goal-app-list={data.apps.length}>
			<header class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line py-2 pl-4 pr-2">
				<span class="min-w-0 flex-1 text-small text-fg">
					Apps of <span class="font-semibold">{repoText}</span>{#if data.runsOn}
						on {data.runsOn.name}{#if data.runsOn.domain}&nbsp;<span class="font-mono text-fg-muted">*.{data.runsOn.domain}</span>{/if}{/if}
				</span>
				{#if data.runsOn}<Status variant="plain" label={data.runsOn.online ? "Online" : "Offline"} tone={data.runsOn.online ? "ok" : "danger"} />{/if}
				<Button variant="secondary" size="sm" href={appsHref}>Open Apps</Button>
			</header>
			<div class="flex flex-col gap-3 p-4">
				{#each data.apps as app (`${app.repo}/${app.name}`)}
					<AppRow
						name={app.name}
						repo={app.repo}
						kind={app.spec.kind}
						detail={appDetail(app)}
						state={app.instance?.state ?? null}
						error={app.instance?.error}
						urls={appUrls(app)}
						source={app.source}
						overrides={app.overrides}
						missing={app.missing}
						noWorktree={app.noWorktree}
						envIssues={app.envIssues}
						readOnly
					/>
				{:else}
					<p class="m-0 text-body text-fg-muted">No apps yet. The goal agent proposes them here once the stack needs one.</p>
				{/each}
			</div>
		</section>
	{/if}
</div>
