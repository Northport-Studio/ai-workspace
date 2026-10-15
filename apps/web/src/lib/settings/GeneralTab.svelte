<script lang="ts">
	/* General: what the workspace is called, the model its agents start with, what happens to worktrees, what runs by itself, and archiving it. */
	import { LOOKALIKE_NAME_WARNING, looksLikeDomain } from "@yard/shared";
	import { Avatar, Button, ConfirmDialog, DangerRow, Icon, Menu, MenuItem, Popover, RepoPicker, Select, SettingsSection, TextField, ToggleRow } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { WorkspaceLogo } from "./logo.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { SettingsForm } from "./form.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		form: SettingsForm;
		/** Enter in the name field: save. */
		onsave: () => void;
		onarchived: () => void;
	}

	let { session, form, onsave, onarchived }: Props = $props();

	const workspace = $derived(session.workspace!);
	const canManage = $derived(session.isOwner);
	const remote = $derived(form.remoteShown);
	// The organization settings dialog, on Repositories, over this one.
	const reposHref = $derived(orgSettingsUrl(page.url.href, "repositories"));
	/** The "Choose repository" button, which the list hangs from. */
	let remoteAnchor = $state<HTMLElement | null>(null);

	// The logo: anyone who may edit the workspace may change it.
	const canLogo = $derived(session.canEdit);
	// One instance for the dialog's life: built in a `$derived`, a new one (with its own state) came with every read of the
	// workspace, and was created while the dialog rendered. A move to another workspace closes the dialog anyway.
	// svelte-ignore state_referenced_locally
	const logo = new WorkspaceLogo(workspace.id, () => void session.refresh());
	let githubAnchor = $state<HTMLElement | null>(null);
	let githubOpen = $state(false);
	let picker = $state<HTMLInputElement>();
	const logoNote = $derived(
		workspace.logoSource === "github" ? `From ${workspace.logoRef ?? "GitHub"} on GitHub` : workspace.logoSource === "file" ? `From ${workspace.logoRef ?? "a file"}` : workspace.logoSource === "upload" ? "Uploaded" : "Its initials, until a logo is set",
	);

	async function openGithub() {
		githubOpen = !githubOpen;
		if (githubOpen) await logo.loadRepos();
	}

	/** The workspace's verification depth, as each agent is told it. */
	const VERIFICATION_DEPTHS = [
		{ value: "quick", label: "Quick: fast checks and the tests next to the change" },
		{ value: "standard", label: "Standard: also the wider checks the repository asks for, once (default)" },
		{ value: "thorough", label: "Thorough: also the slow suites that cover the change" },
	];
</script>

<SettingsSection title="Workspace" description={canManage ? undefined : "Organization owners and admins can change these."}>
	<TextField
		label="Name"
		name="workspace-name"
		value={form.name}
		hint={looksLikeDomain(form.name) ? LOOKALIKE_NAME_WARNING : undefined}
		disabled={!canManage}
		oninput={(value) => (form.name = value)}
		onenter={onsave}
	/>
</SettingsSection>

<SettingsSection title="Logo" description="Shown next to the workspace's name in the header, the switcher and the list of workspaces. A picture in Files can be used too: “Use as workspace logo” in its menu.">
	<div class="flex flex-wrap items-center gap-[12px]" data-workspace-logo>
		<Avatar name={workspace.name} seed={workspace.id} src={workspace.logo} square size={44} />
		<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
			<span class="truncate text-body text-fg">{workspace.logo ? "Logo" : "No logo"}</span>
			<span class="truncate text-small text-fg-muted">{logoNote}</span>
		</div>
		{#if canLogo}
			<span bind:this={githubAnchor} class="contents"><Button variant="secondary" size="sm" loading={logo.busy === "github"} onclick={() => void openGithub()}>Choose from GitHub</Button></span>
			<Button variant="secondary" size="sm" loading={logo.busy === "upload"} onclick={() => picker?.click()}>Upload…</Button>
			{#if workspace.logo}<Button variant="ghost" size="sm" loading={logo.busy === "clear"} onclick={() => void logo.clear()}>Remove</Button>{/if}
			<input
				bind:this={picker}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/gif"
				class="hidden"
				onchange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = "";
					if (file) void logo.upload(file);
				}}
			/>
		{/if}
	</div>
	{#if logo.error}<span class="text-small text-danger-text" role="alert">{logo.error}</span>{/if}
	{#if githubOpen && githubAnchor}
		<Menu anchor={githubAnchor} placement="bottom-end" label="Take the logo from a repository's owner" onclose={() => (githubOpen = false)}>
			{#each logo.repos as repo (repo.id)}
				<MenuItem onselect={() => void logo.fromGithub(repo.id)}><span class="font-mono text-small">{repo.fullName}</span></MenuItem>
			{:else}
				<MenuItem disabled onselect={() => {}}>No repository in this workspace yet</MenuItem>
			{/each}
		</Menu>
	{/if}
</SettingsSection>

<SettingsSection title="Agents" description="What project agents and chats start with when a person has not picked a model.">
	<div class="flex flex-col gap-[8px]" role="group" aria-label="Default model for agents" data-default-agent>
		<Select label="Default model" hideLabel full value={form.modelValue} options={form.modelChoices} placeholder="No default, each person picks" disabled={!canManage} onchange={(value) => form.pickModel(value)} />
		{#if form.effortChoices.length > 0}
			<Select label="Default effort" hideLabel full value={form.agentDefaults.defaultEffort ?? ""} options={form.effortChoices} disabled={!canManage} onchange={(value) => form.pickEffort(value)} />
		{/if}
	</div>
	{#if form.pinnableAgents.length > 0}
		<div class="flex flex-col gap-[8px]" data-workspace-accounts>
			<span class="text-body text-fg-muted">Just for you: which of your own accounts runs here. A pinned account runs only in the workspaces it is pinned to.</span>
			{#each form.pinnableAgents as agent (agent.provider)}
				<div class="flex flex-col gap-[6px]">
					<span class="truncate text-small font-medium text-fg">{agent.name}</span>
					<Select label="Your {agent.name} account here" hideLabel full value={form.pinnedValue(agent.provider)} options={form.accountChoices(agent.provider)} disabled={form.pinning} onchange={(value) => void form.pinAccount(agent.provider, value)} />
				</div>
			{/each}
		</div>
	{/if}
	<div class="flex flex-col gap-[6px]" data-verification-depth>
		<span class="text-body text-fg">How far agents verify their work</span>
		<span class="text-small text-fg-muted">Told to every agent of this workspace; a project can set its own from its menu. Slow runs are always scoped to what changed, and never hold up finishing.</span>
		<Select label="Verification depth" hideLabel full value={form.verificationDepth} options={VERIFICATION_DEPTHS} disabled={!canManage} onchange={(value) => (form.verificationDepth = value as typeof form.verificationDepth)} />
	</div>
	<ToggleRow
		title="Delete project worktrees when done"
		description="When its pull request is merged, or when you mark the project done. Checkouts with unpushed work are kept; branches stay on the remote."
		checked={form.deleteWorktrees}
		disabled={!canManage}
		onchange={(checked) => (form.deleteWorktrees = checked)}
	/>
</SettingsSection>

<SettingsSection title="Automation" description="What Yard does by itself in this workspace's projects. Each step runs as the person whose agent turn just ended, with their GitHub account.">
	<div class="flex flex-col gap-[14px]" data-automation>
		<ToggleRow
			title="Approve specs automatically"
			description="When the agent has written a project's spec and has no questions, work starts at once, without anyone pressing Work."
			checked={form.autoApproveSpec}
			disabled={!canManage}
			onchange={(checked) => (form.autoApproveSpec = checked)}
		/>
		<ToggleRow
			title="Push automatically"
			description="When the agent finishes, its branches are pushed to GitHub. Anything it left uncommitted is committed first."
			checked={form.autoPush}
			disabled={!canManage}
			onchange={(checked) => form.setAutoPush(checked)}
		/>
		<ToggleRow
			title="Open pull requests automatically"
			description="After the push, each repository gets a pull request listing its commits. Pull requests of one project link to each other."
			checked={form.autoOpenPr}
			disabled={!canManage}
			onchange={(checked) => form.setAutoOpenPr(checked)}
		/>
		<div data-pr-project-context>
			<ToggleRow
				title="Say where pull requests come from"
				description="Pull requests opened from Yard also link to their project, include the agent's summary from the chat, and the spec. Off: they describe only the change."
				checked={form.prProjectContext}
				disabled={!canManage}
				onchange={(checked) => (form.prProjectContext = checked)}
			/>
		</div>
		<ToggleRow
			title="Carry on interrupted work when the runner is back"
			description="When the runner goes offline while an agent is working, its turn carries on where it left off once the runner reconnects, once per reconnect. Off: the chat waits for its owner to press Resume."
			checked={form.autoResume}
			disabled={!canManage}
			onchange={(checked) => (form.autoResume = checked)}
		/>
		<div data-merge-queue-checks>
			<ToggleRow
				title="Merge queue: wait for CI checks before merging"
				description="Off: Yard merges as soon as GitHub allows it. On: every check run and commit status of a pull request must pass first; a failing check, or checks still running after 60 minutes, stop that project and the queue goes on."
				checked={form.mergeQueueWaitForChecks}
				disabled={!canManage}
				onchange={(checked) => (form.mergeQueueWaitForChecks = checked)}
			/>
		</div>
	</div>
</SettingsSection>

<SettingsSection
	title="History remote"
	description={canManage
		? "Push every commit of this workspace's history to a GitHub repository of your organization, as a backup or to read it elsewhere. Optional."
		: "Where this workspace's history is pushed. Only the workspace's owner can change it."}
>
	<div class="flex flex-col gap-[6px]" data-history-remote={remote?.kind ?? "none"}>
		<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-panel border border-line bg-surface px-[12px] py-[10px]">
			{#if remote}
				<Icon name={remote.kind === "github" ? "github" : "link"} size={16} class="flex-none text-fg-muted" />
				<div class="flex min-w-0 flex-1 basis-[180px] flex-col gap-[2px]">
					{#if remote.kind === "github"}
						<span class="truncate font-mono text-small text-fg" data-history-remote-name>{remote.name}</span>
						<span class="text-small text-fg-muted">Commits go to the branch <span class="font-mono">yard/{workspace.slug}</span>.</span>
					{:else}
						<span class="text-body text-fg">Custom remote</span>
						<span class="truncate font-mono text-small text-fg-muted" title={remote.url} data-history-remote-name>{remote.url}</span>
					{/if}
				</div>
				{#if canManage}<Button variant="secondary" size="sm" onclick={() => form.removeRemote()}>Remove</Button>{/if}
			{:else}
				<div class="flex min-w-0 flex-1 basis-[180px] flex-col gap-[2px]">
					<span class="text-body text-fg">No repository chosen</span>
					<span class="text-small text-fg-muted">History stays in Yard only.</span>
				</div>
				{#if canManage && form.repos.availableLoaded && form.remoteChoices.length === 0 && !form.repos.availableError}
					<a href={reposHref} class="flex-none text-small text-accent-text hover:underline" data-history-remote-connect>{form.repos.needsGithub ? "Connect GitHub" : "Set up GitHub"} in Repositories</a>
				{:else if canManage}
					<span bind:this={remoteAnchor} class="flex-none">
						<Button variant="secondary" size="sm" onclick={() => (form.remotePicking ? (form.remotePicking = false) : form.openRemotePicker())}>Choose repository</Button>
					</span>
				{/if}
			{/if}
		</div>
		{#if remote?.kind === "custom"}
			<span class="text-small text-fg-muted">Set before repositories were picked from GitHub. It keeps working; once removed, only a repository of the organization's GitHub connection can be chosen.</span>
		{:else if canManage && !remote && form.repos.availableError}
			<span class="text-small text-danger-text">{form.repos.availableError}</span>
		{/if}
	</div>
</SettingsSection>

{#if form.storage.storage?.bucket}
	{@const st = form.storage.storage}
	{@const move = st.migration}
	<SettingsSection title="Storage">
		<div class="flex flex-col gap-[8px] text-body text-fg-muted" data-workspace-storage>
			<span>Files are kept in <strong class="font-medium text-fg">{st.bucket?.name}</strong>. Changing the organization's buckets does not move them.</span>
			{#if move && (move.state === "copying" || move.state === "catchup")}
				<span data-storage-move="running">Moving to {st.choices.find((c) => c.id === move.toBucketId)?.name ?? "another bucket"}: {move.copied} of {move.total} files copied{move.state === "catchup" ? ", copying the last changes" : ""}…</span>
			{:else if move?.state === "failed"}
				<span class="text-danger-text" data-storage-move="failed">The last move failed and the files stayed where they were: {move.error}</span>
			{/if}
			{#if st.choices.length && !form.storage.moving}
				<div class="flex flex-wrap items-center gap-[8px]">
					<span>Move them to</span>
					{#each st.choices as choice (choice.id)}
						<button type="button" class="h-8 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg hover:bg-surface-hover" disabled={form.storage.busy} onclick={() => void form.storage.move(choice.id)}>{choice.name}</button>
					{/each}
				</div>
				<span class="text-small text-fg-muted">The files are copied, then the workspace switches over; a move takes at least a quarter of an hour, and uploads pause for about two minutes at the end. The old copy is kept.</span>
			{/if}
			{#if form.storage.error}<span class="text-danger-text">{form.storage.error}</span>{/if}
		</div>
	</SettingsSection>
{/if}

{#if canManage}
	<SettingsSection title="Danger zone">
		<DangerRow title="Archive workspace" description="Stops the runtime; files are kept for the retention period" actionLabel="Archive" onaction={() => (form.confirmingArchive = true)} />
	</SettingsSection>
{/if}

{#if form.confirmingArchive}
	<ConfirmDialog
		title={`Archive "${workspace.name}"?`}
		body="The runtime stops and the workspace leaves the list. Its files are kept in storage for the organization's retention period."
		confirmLabel="Archive workspace"
		tone="danger"
		busy={form.archiving}
		onconfirm={async () => (await form.archive()) && onarchived()}
		oncancel={() => (form.confirmingArchive = false)}
	/>
{/if}

{#if form.remotePicking}
	<Popover anchor={remoteAnchor} placement="bottom-end" width={348} padding={0} gap={8} label="Choose a repository for the history" onclose={() => (form.remotePicking = false)}>
		<RepoPicker
			items={form.remoteItems}
			query={form.remoteQuery}
			loading={!form.repos.availableLoaded}
			activeId={form.remoteActiveId}
			error={form.repos.availableError}
			emptyText="No repository of the organization's GitHub connection can be chosen."
			onquery={(value) => form.setRemoteQuery(value)}
			onactive={(id) => form.setRemoteActive(id)}
			onpick={(id) => form.pickRemote(id)}
		/>
	</Popover>
{/if}
