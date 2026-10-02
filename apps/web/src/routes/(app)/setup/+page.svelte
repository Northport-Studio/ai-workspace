<script lang="ts">
	import { goto } from "$app/navigation";
	import { AuthShell, Button, Field, OptionCard, Select, StatusDot, StepList, TextField } from "@horus/shared/ui";
	import { ROLE_LABEL } from "#lib/state/nav.ts";
	import { RETENTION_OPTIONS, SETUP_STEPS, SetupWizard, STORAGE_OPTIONS } from "#lib/state/setup.svelte.ts";
	import type { InviteRole } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import OneTimeLink from "../OneTimeLink.svelte";

	const wizard = new SetupWizard();

	const INVITE_ROLES = [
		{ value: "member", label: "Member" },
		{ value: "admin", label: "Admin" },
	];

	// GitHub connection is wired in the GitHub phase.
	const GITHUB_NOTE = "Connect GitHub from your account page to import repositories";

	/** The link invite created last, shown until dismissed. */
	let link = $state<string | null>(null);

	async function copyLink() {
		const created = await wizard.copyInviteLink();
		if (!created) return;
		link = created.url;
		if (created.copied) toasts.show("Invite link copied");
	}

	function finish() {
		if (wizard.org) goto(`/${wizard.org.slug}`);
	}
</script>

<svelte:head><title>Set up your org · Horus</title></svelte:head>

{#snippet heading(title: string, description: string)}
	<div class="flex flex-col gap-[6px]">
		<h1 class="m-0 text-[22px] font-semibold leading-[normal]">{title}</h1>
		<p class="m-0 text-[13.5px] leading-[1.5] text-fg-3">{description}</p>
	</div>
{/snippet}

<AuthShell wide>
	{#snippet aside()}
		<div class="pt-[8px]">
			<StepList heading="SET UP YOUR ORG" steps={SETUP_STEPS} current={wizard.step} onselect={(i) => wizard.goTo(i)} />
		</div>
	{/snippet}

	<form
		class="flex min-w-0 flex-col gap-[20px] rounded-[16px] border border-line bg-surface p-[20px] min-[480px]:p-[28px]"
		data-setup-step={wizard.step + 1}
		onsubmit={(event) => {
			event.preventDefault();
			if (wizard.isLast) finish();
			else wizard.next();
		}}
	>
		{#if wizard.step === 0}
			{@render heading("Create your organization", "An org holds workspaces, repos, runners and settings. Make another one later for a separate project or client.")}
			<TextField label="Organization name" name="organization" autocomplete="organization" placeholder="Northport" autofocus disabled={!!wizard.org} value={wizard.name} oninput={(v) => wizard.setName(v)} />
			<TextField label="URL" name="slug" autocomplete="off" prefix="horus.dev/" mono disabled={!!wizard.org} value={wizard.slug} oninput={(v) => wizard.setSlug(v)} />
			{#if wizard.org}<p class="m-0 text-[12px] text-fg-5">The organization is created. Change its name or URL later in Settings.</p>{/if}
		{:else if wizard.step === 1}
			{@render heading("Connect GitHub", "Pick the repos Horus can mount. Workspaces read them; writable worktrees are only created inside a container.")}
			<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-[10px] border border-line bg-input px-[14px] py-[12px]">
				<StatusDot tone="muted" size={8} />
				<span class="min-w-[200px] flex-1 text-[13.5px] leading-[1.45]">{GITHUB_NOTE}</span>
				<span class="text-[12px] text-fg-4">Skip for now</span>
			</div>
		{:else if wizard.step === 2}
			{@render heading("Storage & history", "Workspaces are files under git. Choose where backups stream and where workspace history is pushed.")}
			<div role="radiogroup" aria-label="Storage provider" class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]">
				{#each STORAGE_OPTIONS as option (option.id)}
					<OptionCard title={option.title} description={option.description} selected={wizard.storage === option.id} onselect={() => (wizard.storage = option.id)} />
				{/each}
			</div>
			<p class="-mt-[8px] m-0 text-[12px] leading-[1.5] text-fg-5">Bucket credentials are configured later in Settings → Storage.</p>
			<Field label="Keep deleted containers and archived workspaces for">
				<Select full value={wizard.retention} options={RETENTION_OPTIONS} onchange={(v) => (wizard.retention = v)} />
			</Field>
			<TextField label="Push workspace history to (optional)" name="history-remote" autocomplete="off" mono placeholder="github.com/northport/horus-history" value={wizard.historyRemote} oninput={(v) => (wizard.historyRemote = v)} />
		{:else if wizard.step === 3}
			{@render heading("Models", "Agents are connected per person, not per organization.")}
			<div class="flex flex-col gap-[6px]">
				{#each ["Claude Code", "Codex", "Cursor"] as agent (agent)}
					<div class="flex items-center gap-[12px] rounded-[10px] border border-line bg-input px-[12px] py-[11px]">
						<span class="flex-1 text-[14px] font-medium">{agent}</span>
						<span class="text-[12px] text-fg-4">Sign in from your account page</span>
					</div>
				{/each}
			</div>
			<p class="m-0 text-[13px] leading-[1.55] text-fg-3">
				Each person signs in to the agents they use once, from their account page. Agents run only inside containers, never on the workspace canvas or the runner host. There is nothing to choose for the organization here.
			</p>
		{:else}
			{@render heading("Invite your team", "Everyone can edit canvases and specs. Admins manage runners, repos, members and storage.")}
			<div class="flex items-stretch gap-[8px]">
				<TextField
					class="min-w-0 flex-1"
					type="email"
					name="invite-email"
					autocomplete="off"
					placeholder="name@company.com"
					value={wizard.inviteEmail}
					oninput={(v) => (wizard.inviteEmail = v)}
					onkeydown={(event) => {
						// Enter adds the address instead of finishing the wizard.
						if (event.key === "Enter") {
							event.preventDefault();
							wizard.addInvite();
						}
					}}
				/>
				<Select class="flex-none [&>button]:h-full" placeholder="Role" value={wizard.inviteRole} options={INVITE_ROLES} onchange={(v) => (wizard.inviteRole = v as InviteRole)} />
				<Button variant="soft" class="flex-none rounded-[9px]! px-[14px]! text-[13px]!" disabled={!wizard.inviteEmail.trim() || wizard.busy} onclick={() => wizard.addInvite()}>Add</Button>
			</div>
			{#if wizard.added.length > 0}
				<ul class="m-0 flex list-none flex-col gap-[6px] p-0">
					{#each wizard.added as invite (invite.id)}
						<li class="flex items-center gap-[10px] rounded-[9px] bg-input py-[5px] pl-[12px] pr-[6px]">
							<span class="min-w-0 flex-1 truncate text-[13.5px]">{invite.email ?? "Invite link"}</span>
							<span class="text-[12px] text-fg-4">{ROLE_LABEL[invite.role]}</span>
							<Button variant="ghost" size="xs" title="Revoke this invite" onclick={() => wizard.removeInvite(invite.id)}>Remove</Button>
						</li>
					{/each}
				</ul>
			{/if}
			{#if link}
				<OneTimeLink url={link} ondismiss={() => (link = null)} />
			{/if}
			<div class="flex flex-wrap items-center gap-[10px]">
				<Button variant="outline" size="sm" disabled={wizard.busy} onclick={copyLink}>Copy invite link</Button>
				<span class="text-[12px] text-fg-5">Anyone with the link can join as {wizard.inviteRole === "admin" ? "an Admin" : "a Member"} for 7 days.</span>
			</div>
		{/if}

		{#if wizard.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{wizard.error}</p>{/if}

		<div class="flex flex-wrap items-center gap-[10px] border-t border-line-faint pt-[6px]">
			{#if wizard.step > 0}
				<Button variant="ghost" class="px-[14px]!" disabled={wizard.busy} onclick={() => wizard.back()}>Back</Button>
			{/if}
			<div class="flex-1"></div>
			<span class="text-[12px] text-fg-5">Step {wizard.step + 1} of {SETUP_STEPS.length}</span>
			{#if wizard.isLast}
				<Button type="submit" variant="light" class="px-[18px]!">Finish &amp; open {wizard.org?.name ?? "your org"} →</Button>
			{:else}
				<Button type="submit" class="px-[18px]!" loading={wizard.busy}>Continue</Button>
			{/if}
		</div>
	</form>
</AuthShell>
