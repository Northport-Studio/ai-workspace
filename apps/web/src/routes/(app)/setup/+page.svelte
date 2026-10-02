<script lang="ts">
	import { onMount, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AgentLoginPanel, AuthShell, Banner, Button, Checkbox, Field, OptionCard, Select, Skeleton, Spinner, StatusDot, StepList, TextField } from "@horus/shared/ui";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import { githubResultText } from "#lib/state/github.svelte.ts";
	import { copyText, ROLE_LABEL } from "#lib/state/nav.ts";
	import { RETENTION_OPTIONS, SETUP_STEPS, SetupWizard, STORAGE_OPTIONS } from "#lib/state/setup.svelte.ts";
	import type { InviteRole } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import GithubAccount from "../GithubAccount.svelte";
	import OneTimeLink from "../OneTimeLink.svelte";

	const wizard = new SetupWizard();
	const github = wizard.github;
	const repos = wizard.repos;
	const agents = wizard.agents;

	const INVITE_ROLES = [
		{ value: "member", label: "Member" },
		{ value: "admin", label: "Admin" },
	];

	const LOGIN_HINT = { code: "Sign in with a pasted code", device: "Sign in with a device code" };

	onMount(() => {
		// GitHub sends the browser back here with `?github=…`: return to the step it left from.
		const result = page.url.searchParams.get("github");
		void wizard.resume().then(() => {
			const message = githubResultText(result);
			if (message) toasts.show(message.text, message.tone);
			if (result) void goto("/setup", { replaceState: true, reset: false });
		});
		return () => wizard.dispose();
	});

	// Which repositories can be ticked depends on who is connected.
	$effect(() => {
		const me = github.me;
		if (!me) return;
		untrack(() => (me.connected ? void repos.loadAvailable() : repos.markUnconnected()));
	});

	async function copyUserCode(text: string) {
		if (await copyText(text)) toasts.show("Code copied");
		else toasts.show("Copy failed. Select the code and copy it by hand.", "error");
	}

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

{#if wizard.resuming}
	<AuthShell>
		<div class="flex justify-center py-[40px]" data-setup-resuming><Spinner size={18} /></div>
	</AuthShell>
{:else}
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
			{#if github.error && !github.status}
				<Banner tone="red">
					{github.error}
					{#snippet action()}<Button variant="outline" size="xs" onclick={() => github.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !github.status}
				<div class="flex flex-col gap-[9px] rounded-[10px] border border-line bg-input px-[14px] py-[14px]" aria-busy="true" aria-label="Loading"><Skeleton width={220} /><Skeleton width={150} /></div>
			{:else}
				<div class="flex flex-col gap-[8px]" data-setup-github>
					{#if !github.status.configured}
						<Banner tone="info">This Horus instance has no GitHub App set up. Connect with a personal access token instead.</Banner>
					{:else}
						{#each github.installations as installation (installation.id)}
							<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-[10px] border border-line bg-input px-[14px] py-[12px]">
								<StatusDot tone={installation.suspended ? "amber" : "green"} size={8} />
								<span class="min-w-[180px] flex-1 text-[13.5px] leading-[1.45]">GitHub App installed on <b class="font-semibold">{installation.accountLogin}</b></span>
								<Button variant="ghost" size="xs" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Manage</Button>
							</div>
						{:else}
							<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-[10px] border border-line bg-input px-[14px] py-[12px]">
								<StatusDot tone="muted" size={8} />
								<span class="min-w-[180px] flex-1 text-[13.5px] leading-[1.45]">Install the GitHub App on the account that owns your repositories</span>
								<Button size="sm" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Install GitHub App</Button>
							</div>
						{/each}
					{/if}
					<GithubAccount {github} next="/setup" onleave={() => wizard.remember()} onstay={() => wizard.forget()} />
					<p class="m-0 text-[12px] leading-[1.5] text-fg-5">Commits, pushes and pull requests are made as you. Each person connects their own account.</p>
				</div>

				{#if github.me?.connected}
					<div class="flex flex-col gap-[2px]" data-setup-repos>
						{#if !repos.loaded || !repos.availableLoaded}
							<div class="flex flex-col gap-[14px] px-[8px] py-[9px]" aria-busy="true" aria-label="Loading"><Skeleton width={190} /><Skeleton width={230} /></div>
						{:else if repos.availableError}
							<Banner tone="red">{repos.availableError}</Banner>
						{:else}
							{#each repos.available as repo (repo.fullName)}
								<div class="flex items-center gap-[11px] rounded-[8px] px-[8px] py-[9px] hover:bg-white/3">
									<Checkbox checked={repo.connected} label="Connect {repo.fullName}" disabled={repos.busy !== null} onchange={() => wizard.toggleRepo(repo)} />
									<span class="min-w-0 flex-1 truncate font-mono text-[13px]">{repo.fullName}</span>
									{#if repos.busy === repo.fullName}<Spinner size={10} />{:else if repo.description}<span class="hidden max-w-[45%] truncate text-[12px] text-fg-5 min-[480px]:block">{repo.description}</span>{/if}
								</div>
							{:else}
								<p class="m-0 px-[8px] text-[12.5px] leading-[1.5] text-fg-4">
									{github.me.kind === "pat" ? "Your token cannot see any repository." : "No repositories to pick yet. Install the GitHub App on the account that owns them."} You can add repositories later in Settings → Repositories.
								</p>
							{/each}
						{/if}
					</div>
				{/if}
			{/if}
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
			{@render heading("Connect an agent", "Agents run with each person's own account, inside containers. Sign in to the one you use; teammates connect theirs from their account page.")}
			{#if agents.error && !agents.loaded}
				<Banner tone="red">
					{agents.error}
					{#snippet action()}<Button variant="outline" size="xs" onclick={() => agents.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !agents.loaded}
				<div class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]" aria-busy="true" aria-label="Loading">
					{#each { length: 3 }, i (i)}
						<div class="flex flex-col gap-[9px] rounded-[11px] border-[1.5px] border-line-soft bg-input p-[14px]"><Skeleton width={90} /><Skeleton width={130} /></div>
					{/each}
				</div>
			{:else}
				<div role="radiogroup" aria-label="Agent" class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]" data-setup-agents>
					{#each agents.catalog as agent (agent.provider)}
						{@const signedIn = !!agents.activeFor(agent.provider)}
						<OptionCard
							title={agent.name}
							description={signedIn ? "Signed in" : LOGIN_HINT[agent.login]}
							selected={signedIn || agents.loginAccount?.provider === agent.provider}
							onselect={() => wizard.connectAgent(agent.provider as AgentProvider)}
						/>
					{/each}
				</div>
				{#if agents.login}
					<div class="flex flex-col gap-[12px] rounded-[11px] border border-line bg-input p-[14px]">
						<span class="text-[14px] font-semibold">Sign in to {agents.loginAgentName}</span>
						<AgentLoginPanel
							agentName={agents.loginAgentName}
							state={agents.login}
							code={agents.code}
							stale={agents.stale}
							busy={agents.busy}
							runnersHref={agents.needsRunner && wizard.org ? `/${wizard.org.slug}/runners` : undefined}
							oncodechange={(v) => agents.setCode(v)}
							onsubmit={() => agents.submitCode()}
							onrestart={() => agents.login && agents.signIn(agents.login.accountId)}
							oncancel={() => agents.cancel()}
							oncopy={copyUserCode}
						/>
					</div>
				{:else if agents.error}
					<Banner tone="red">{agents.error}</Banner>
				{/if}
				<p class="m-0 text-[12px] leading-[1.5] text-fg-5">Signing in runs the agent's own login on one of your runners. No runner yet? Skip this and sign in later from Account → Agents.</p>
			{/if}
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
						<li class="flex items-center gap-[10px] rounded-[9px] bg-input py-[6.5px] pl-[12px] pr-[6px]">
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
				<Button type="submit" variant={wizard.skippable ? "outline" : "primary"} class="px-[18px]!" loading={wizard.busy}>{wizard.skippable ? "Skip for now" : "Continue"}</Button>
			{/if}
		</div>
	</form>
</AuthShell>
{/if}
