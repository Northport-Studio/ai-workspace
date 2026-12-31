<script lang="ts">
	/* General: what the workspace is called, the model its agents start with, what happens to worktrees, what runs by itself, and archiving it. */
	import { LOOKALIKE_NAME_WARNING, looksLikeDomain } from "@yard/shared";
	import { Avatar, Button, ConfirmDialog, Icon, Menu, MenuItem, Picker, Popover, repoRows, Select, SettingsSection, TextField, SettingRow, Toggle } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { WorkspaceLogo } from "./logo.svelte.ts";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
	import type { SettingsForm } from "./form.svelte.ts";

	interface Props {
		session: ProjectContext;
		form: SettingsForm;
		/** Enter in the name field: save. */
		onsave: () => void;
		onarchived: () => void;
	}

	let { session, form, onsave, onarchived }: Props = $props();

	const workspace = $derived(session.project!);
	const canManage = $derived(session.isOwner);
	const remote = $derived(form.remoteShown);
	// The organization settings dialog, on Repositories, over this one.
	const reposHref = $derived(orgSettingsUrl(page.url.href, "repositories"));
	/** The "Choose repository" button, which the list hangs from. */
	let remoteAnchor = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element

	// The logo: anyone who may edit the workspace may change it.
	const canLogo = $derived(session.canEdit);
	// One instance for the dialog's life: built in a `$derived`, a new one (with its own state) came with every read of the
	// workspace, and was created while the dialog rendered. A move to another workspace closes the dialog anyway.
	// svelte-ignore state_referenced_locally
	const logo = new WorkspaceLogo(workspace.id, () => void session.refresh());
	let githubAnchor = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
	let githubOpen = $state(false); // ui-state: the GitHub picker is open
	let picker = $state<HTMLInputElement>(); // ui-state: the hidden file input's element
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
			<span class="truncate text-(length:--text-md)/(--lh) text-fg">{workspace.logo ? "Logo" : "No logo"}</span>
			<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{logoNote}</span>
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
	{#if logo.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{logo.error}</span>{/if}
	{#if githubOpen && githubAnchor}
		<Menu anchor={githubAnchor} placement="bottom-end" label="Take the logo from a repository's owner" onclose={() => (githubOpen = false)}>
			{#each logo.repos as repo (repo.id)}
				<MenuItem onselect={() => void logo.fromGithub(repo.id)}><span class="font-mono text-(length:--text-sm)/(--lh)">{repo.fullName}</span></MenuItem>
			{:else}
				<MenuItem disabled onselect={() => {}}>No repository in this workspace yet</MenuItem>
			{/each}
		</Menu>
	{/if}
</SettingsSection>

<SettingsSection title="Agents" description="Which agents this workspace has, their defaults and your account here are under the Agents tab.">
	<div class="flex flex-col gap-[6px]" data-verification-depth>
		<span class="text-(length:--text-md)/(--lh) text-fg">How far agents verify their work</span>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Told to every agent of this workspace; a project can set its own from its menu. Slow runs are always scoped to what changed, and never hold up finishing.</span>
		<Select label="Verification depth" hideLabel full value={form.verificationDepth} options={VERIFICATION_DEPTHS} disabled={!canManage} onchange={(value) => (form.verificationDepth = value as typeof form.verificationDepth)} />
	</div>
	<SettingRow label="Delete project worktrees when done" description="When its pull request is merged, or when you mark the project done. Checkouts with unpushed work are kept; branches stay on the remote."><Toggle label="Delete project worktrees when done" checked={form.deleteWorktrees} disabled={!canManage} onchange={(checked) => (form.deleteWorktrees = checked)} /></SettingRow>
</SettingsSection>

<SettingsSection title="Automation" description="What Yard does by itself in this workspace's projects. Each step runs as the person whose agent turn just ended, with their GitHub account.">
	<div class="flex flex-col gap-[14px]" data-automation>
		<SettingRow label="Approve specs automatically" description="When the agent has written a project's spec and has no questions, work starts at once, without anyone pressing Work."><Toggle label="Approve specs automatically" checked={form.autoApproveSpec} disabled={!canManage} onchange={(checked) => (form.autoApproveSpec = checked)} /></SettingRow>
		<SettingRow label="Push automatically" description="When the agent finishes, its branches are pushed to GitHub. Anything it left uncommitted is committed first."><Toggle label="Push automatically" checked={form.autoPush} disabled={!canManage} onchange={(checked) => form.setAutoPush(checked)} /></SettingRow>
		<SettingRow label="Open pull requests automatically" description="After the push, each repository gets a pull request listing its commits. Pull requests of one project link to each other."><Toggle label="Open pull requests automatically" checked={form.autoOpenPr} disabled={!canManage} onchange={(checked) => form.setAutoOpenPr(checked)} /></SettingRow>
		<div data-pr-project-context>
			<SettingRow label="Say where pull requests come from" description="Pull requests opened from Yard also link to their project, include the agent's summary from the chat, and the spec. Off: they describe only the change."><Toggle label="Say where pull requests come from" checked={form.prProjectContext} disabled={!canManage} onchange={(checked) => (form.prProjectContext = checked)} /></SettingRow>
		</div>
		<SettingRow label="Carry on interrupted work when the computer is back" description="When the computer goes offline while an agent is working, its turn carries on where it left off once the computer reconnects, once per reconnect. Off: the chat waits for its owner to press Resume."><Toggle label="Carry on interrupted work when the computer is back" checked={form.autoResume} disabled={!canManage} onchange={(checked) => (form.autoResume = checked)} /></SettingRow>
		<div data-merge-queue-checks>
			<SettingRow label="Merge queue: wait for CI checks before merging" description="Off: Yard merges as soon as GitHub allows it. On: every check run and commit status of a pull request must pass first; a failing check, or checks still running after 60 minutes, stop that project and the queue goes on."><Toggle label="Merge queue: wait for CI checks before merging" checked={form.mergeQueueWaitForChecks} disabled={!canManage} onchange={(checked) => (form.mergeQueueWaitForChecks = checked)} /></SettingRow>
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
		<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-(--r-3) border border-line bg-(--panel) px-[12px] py-[10px]">
			{#if remote}
				<Icon name={remote.kind === "github" ? "github" : "link"} size={16} class="flex-none text-(--text-2)" />
				<div class="flex min-w-0 flex-1 basis-[180px] flex-col gap-[2px]">
					{#if remote.kind === "github"}
						<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-fg" data-history-remote-name>{remote.name}</span>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Commits go to the branch <span class="font-mono">yard/{workspace.slug}</span>.</span>
					{:else}
						<span class="text-(length:--text-md)/(--lh) text-fg">Custom remote</span>
						<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={remote.url} data-history-remote-name>{remote.url}</span>
					{/if}
				</div>
				{#if canManage}<Button variant="secondary" size="sm" onclick={() => form.removeRemote()}>Remove</Button>{/if}
			{:else}
				<div class="flex min-w-0 flex-1 basis-[180px] flex-col gap-[2px]">
					<span class="text-(length:--text-md)/(--lh) text-fg">No repository chosen</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">History stays in Yard only.</span>
				</div>
				{#if canManage && form.repos.availableLoaded && form.remoteChoices.length === 0 && !form.repos.availableError}
					<a href={reposHref} class="flex-none text-(length:--text-sm)/(--lh) text-accent-text hover:underline" data-history-remote-connect>{form.repos.needsGithub ? "Connect GitHub" : "Set up GitHub"} in Repositories</a>
				{:else if canManage}
					<span bind:this={remoteAnchor} class="flex-none">
						<Button variant="secondary" size="sm" onclick={() => (form.remotePicking ? (form.remotePicking = false) : form.openRemotePicker())}>Choose repository</Button>
					</span>
				{/if}
			{/if}
		</div>
		{#if remote?.kind === "custom"}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Set before repositories were picked from GitHub. It keeps working; once removed, only a repository of the organization's GitHub connection can be chosen.</span>
		{:else if canManage && !remote && form.repos.availableError}
			<span class="text-(length:--text-sm)/(--lh) text-danger-text">{form.repos.availableError}</span>
		{/if}
	</div>
</SettingsSection>

{#if form.storage.storage?.bucket}
	{@const st = form.storage.storage}
	{@const move = st.migration}
	<SettingsSection title="Storage">
		<div class="flex flex-col gap-[8px] text-(length:--text-md)/(--lh) text-(--text-2)" data-workspace-storage>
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
						<button type="button" class="h-8 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" disabled={form.storage.busy} onclick={() => void form.storage.move(choice.id)}>{choice.name}</button>
					{/each}
				</div>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The files are copied, then the workspace switches over; a move takes at least a quarter of an hour, and uploads pause for about two minutes at the end. The old copy is kept.</span>
			{/if}
			{#if form.storage.error}<span class="text-danger-text">{form.storage.error}</span>{/if}
		</div>
	</SettingsSection>
{/if}

{#if canManage}
	<SettingsSection title="Danger zone">
		<SettingRow tone="danger" label="Archive workspace" description="Stops the runtime; files are kept for the retention period"><Button variant="danger" size="sm" onclick={() => (form.confirmingArchive = true)}>Archive</Button></SettingRow>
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
		<Picker
			inline
			search
			label="Repositories"
			items={repoRows(form.remoteItems)}
			query={form.remoteQuery}
			placeholder="Search repositories…"
			loading={!form.repos.availableLoaded}
			loadingText="Loading repositories…"
			count
			activeId={form.remoteActiveId}
			error={form.repos.availableError}
			empty={form.remoteQuery.trim() ? `No repository matches “${form.remoteQuery.trim()}”.` : "No repository of the organization's GitHub connection can be chosen."}
			onquery={(value) => form.setRemoteQuery(value)}
			onactive={(id) => form.setRemoteActive(id)}
			onchange={(id) => form.pickRemote(id)}
		/>
	</Popover>
{/if}
