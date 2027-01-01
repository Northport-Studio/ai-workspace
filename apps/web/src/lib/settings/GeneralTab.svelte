<script lang="ts">
	/*
	 * Project → Work settings: how far agents verify, what happens to worktrees, what runs by itself, where history is
	 * pushed, storage and archiving. Name, key, colour and logo are under Project → General.
	 */
	import { Button, ConfirmDialog, Icon, Picker, Popover, repoRows, Select, SettingsSection, SettingRow, Toggle } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
	import type { SettingsForm } from "./form.svelte.ts";

	interface Props {
		session: ProjectContext;
		form: SettingsForm;
		onarchived: () => void;
	}

	let { session, form, onarchived }: Props = $props();

	const workspace = $derived(session.project!);
	const canManage = $derived(session.isOwner);
	const remote = $derived(form.remoteShown);
	// The organization settings dialog, on Repositories, over this one.
	const reposHref = $derived(orgSettingsUrl(page.url.href, "repositories"));
	/** The "Choose repository" button, which the list hangs from. */
	let remoteAnchor = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element

	/** The project's verification depth, as each agent is told it. */
	const VERIFICATION_DEPTHS = [
		{ value: "quick", label: "Quick: fast checks and the tests next to the change" },
		{ value: "standard", label: "Standard: also the wider checks the repository asks for, once (default)" },
		{ value: "thorough", label: "Thorough: also the slow suites that cover the change" },
	];
</script>

<SettingsSection title="Verification and worktrees" description={canManage ? undefined : "Organization owners and admins can change these."}>
	<div class="flex flex-col gap-[6px]" data-verification-depth>
		<span class="text-(length:--text-md)/(--lh) text-fg">How far agents verify their work</span>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Told to every agent of this project. Slow runs are always scoped to what changed, and never hold up finishing.</span>
		<Select label="Verification depth" hideLabel full value={form.verificationDepth} options={VERIFICATION_DEPTHS} disabled={!canManage} onchange={(value) => (form.verificationDepth = value as typeof form.verificationDepth)} />
	</div>
	<SettingRow label="Delete project worktrees when done" description="When its pull request is merged, or when you mark the project done. Checkouts with unpushed work are kept; branches stay on the remote."><Toggle label="Delete project worktrees when done" checked={form.deleteWorktrees} disabled={!canManage} onchange={(checked) => (form.deleteWorktrees = checked)} /></SettingRow>
</SettingsSection>

<SettingsSection title="Automation" description="What Yard does by itself in this project. Each step runs as the person whose agent turn just ended, with their GitHub account.">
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
		? "Push every commit of this project's history to a GitHub repository of your organization, as a backup or to read it elsewhere. Optional."
		: "Where this project's history is pushed. Only the project's owner can change it."}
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
		<div class="flex flex-col gap-[8px] text-(length:--text-md)/(--lh) text-(--text-2)" data-project-storage>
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
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The files are copied, then the project switches over; a move takes at least a quarter of an hour, and uploads pause for about two minutes at the end. The old copy is kept.</span>
			{/if}
			{#if form.storage.error}<span class="text-danger-text">{form.storage.error}</span>{/if}
		</div>
	</SettingsSection>
{/if}

{#if canManage}
	<SettingsSection title="Danger zone">
		<SettingRow tone="danger" label="Archive project" description="Stops the runtime; files are kept for the retention period"><Button variant="danger" size="sm" onclick={() => (form.confirmingArchive = true)}>Archive</Button></SettingRow>
	</SettingsSection>
{/if}

{#if form.confirmingArchive}
	<ConfirmDialog
		title={`Archive "${workspace.name}"?`}
		body="The runtime stops and the project leaves the list. Its files are kept in storage for the organization's retention period."
		confirmLabel="Archive project"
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
