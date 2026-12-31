<script lang="ts">
	/* Projects: the open ones with what can be done to each, and the closed ones: reopen, delete one, or delete them all. */
	import { untrack } from "svelte";
	import { Banner, Button, ConfirmDialog, EmptyState, Select, SettingRow, SettingsSection, Status, TextField, containerStatusInfo, worktreePrs } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { statusCriteria, statusShip } from "#lib/container/progress.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { bytes } from "./format.ts";
	import { CHECKOUT_CHOICES, RETENTION_CHOICES, type ProjectsSettings } from "./projects.svelte.ts";
	import type { ResourcesState } from "./resources.svelte.ts";


	interface Props {
		session: WorkspaceSession;
		projects: ProjectsSettings;
		resources: ResourcesState;
	}

	let { session, projects, resources }: Props = $props();

	// The closed list and the sizes are read again each time the tab is opened.
	$effect(() => untrack(() => projects.refresh()));

	const size = (slug: string) => {
		const measured = resources.sizeOf(slug);
		return measured === null ? undefined : bytes(measured);
	};
	const archived = $derived(resources.usage?.disk.archivedBytes ?? null);
	/** What has to be typed before every closed project is deleted. */
	const PHRASE = "delete closed projects";
	let typed = $state(""); // ui-state: the confirmation phrase being typed

</script>

<SettingsSection title="Checkout" description="How a new project gets each repository it changes. Each project keeps the choice it was made with.">
	<div class="flex flex-col gap-[6px]" data-checkout-mode={projects.checkoutMode}>
		<span class="text-(length:--text-md)/(--lh) text-fg">Checkout</span>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">
			{projects.checkoutMode === "direct"
				? "The project works in repos/<repo> itself, on the workspace branch: no files are copied. One project holds a repository at a time, and a person pushes its commits."
				: "Each project gets a worktree of its own on ctr/<slug>, from the repository's clone. Best when several projects change the same repository."}
		</span>
		<Select label="Checkout" hideLabel full value={projects.checkoutMode} options={CHECKOUT_CHOICES} disabled={!session.isOwner || projects.savingCheckout} onchange={(value) => void projects.setCheckout(value)} />
	</div>
</SettingsSection>

<SettingsSection title={`Open projects (${projects.open.length})`} description="Each project has its own container. Stopping the agent leaves the project as it is; closing archives it and removes its container.">
	<div class="flex min-w-0 flex-col gap-[6px]" data-open-projects>
		{#each projects.open as container (container.id)}
			{@const info = containerStatusInfo(container.status, { direct: container.flow === "direct", settingUp: !!container.setup, agentState: container.agentState, criteria: statusCriteria(container), ship: statusShip(container), prs: worktreePrs(container.repos) })}
			<div data-open-project={container.slug}>
				<SettingRow variant="list" label={container.title} description={projects.agentText(container)} value={size(container.slug)} busy={projects.isBusy(container.id)}>
					{#snippet lead()}<span title={container.error ?? undefined} data-status-pill={info.kind}><Status tone={info.tone} label={info.label} /></span>{/snippet}
					{#snippet actions()}
						{#if projects.canEdit}
							{#if container.agentState === "running" || container.agentState === "background"}<Button variant="secondary" size="sm" disabled={projects.isBusy(container.id)} onclick={() => projects.stop(container)}>Stop agent</Button>{/if}
							<Button variant="secondary" size="sm" disabled={projects.isBusy(container.id)} onclick={() => session.closeContainer(container.id, container.slug)}>Close</Button>
						{/if}
					{/snippet}
				</SettingRow>
			</div>
		{:else}
			<EmptyState>No open projects. "Write spec" on the canvas starts one.</EmptyState>
		{/each}
	</div>
</SettingsSection>

<SettingsSection title={`Closed projects (${projects.closed.length})`} description="Closed projects are archived: their spec, canvas, chat and files are kept and they can be reopened until they are deleted. Deleting one removes it for good.">
	{#snippet aside()}
		{#if archived !== null && projects.closed.length > 0}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-closed-size>{bytes(archived)} on disk</span>{/if}
	{/snippet}
	<div class="flex flex-col gap-[6px]" data-closed-retention={projects.retentionDays ?? "never"}>
		<span class="text-(length:--text-md)/(--lh) text-fg">Delete closed projects automatically</span>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Counted from when each project was closed. Branches that were pushed and pull requests stay on GitHub.</span>
		<Select label="Delete closed projects automatically" hideLabel full value={projects.retentionDays === null ? "never" : String(projects.retentionDays)} options={RETENTION_CHOICES} disabled={!session.isOwner || projects.savingRetention} onchange={(value) => void projects.setRetention(value)} />
	</div>
	<div class="flex min-w-0 flex-col gap-[6px]" data-closed-projects data-count={projects.closed.length}>
		{#each projects.closed as container (container.id)}
			<div data-closed-project={container.slug}>
				<SettingRow variant="list" label={container.title} description={[`Closed ${relativeTime(container.closedAt)}`, projects.deletesIn(container)].filter(Boolean).join(" · ")} value={size(container.slug)} busy={projects.isBusy(container.id)}>
					{#snippet actions()}
						{#if projects.canEdit}
							<Button variant="secondary" size="sm" disabled={projects.isBusy(container.id)} onclick={() => projects.reopen(container)}>Reopen</Button>
							<Button variant="danger" size="sm" disabled={projects.isBusy(container.id)} onclick={() => session.deleteContainer(container.id, container.slug)}>Delete forever</Button>
						{/if}
					{/snippet}
				</SettingRow>
			</div>
		{:else}
			<EmptyState>No closed projects. A project you close lands here and can be reopened.</EmptyState>
		{/each}
	</div>
	{#if session.isOwner && projects.closed.length > 0}
		<div class="flex flex-wrap items-center gap-[12px] rounded-(--r-3) border border-danger px-[12px] py-[10px]" data-purge>
			<div class="flex min-w-0 flex-1 basis-[200px] flex-col gap-[2px]">
				<span class="text-(length:--text-md)/(--lh) font-medium text-danger-text">Delete all closed projects</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{projects.canPurge ? "Removes every closed project and its files for good. Open projects are not touched." : "Needs the computer to be online."}</span>
			</div>
			<Button variant="danger" size="sm" disabled={!projects.canPurge} onclick={() => ((typed = ""), (projects.purgeError = null), (projects.confirmingPurge = true))}>Delete all…</Button>
		</div>
	{/if}
</SettingsSection>


{#if projects.confirmingPurge}
	{@const count = projects.closed.length}
	<ConfirmDialog
		title={`Delete ${count === 1 ? "1 closed project" : `all ${count} closed projects`}?`}
		body={`This cannot be undone: their specs, canvases, chats and files are removed from the computer${archived ? ` (${bytes(archived)})` : ""}. Branches that were pushed and pull requests stay on GitHub.`}
		confirmLabel="Delete forever"
		tone="danger"
		busy={projects.purging}
		confirmDisabled={typed.trim().toLowerCase() !== PHRASE}
		onconfirm={() => projects.purge()}
		oncancel={() => (projects.confirmingPurge = false)}
		data-dialog="purge-closed"
	>
		<TextField label={`Type "${PHRASE}" to confirm`} name="confirm-purge" value={typed} size="sm" oninput={(value) => (typed = value)} onenter={() => typed.trim().toLowerCase() === PHRASE && projects.purge()} />
		{#if projects.purgeError}<Banner tone="red">{projects.purgeError}</Banner>{/if}
	</ConfirmDialog>
{/if}
