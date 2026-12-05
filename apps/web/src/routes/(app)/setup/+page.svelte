<script lang="ts">
	import { onMount, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AgentAddPanel, AgentLoginPanel, AuthShell, Banner, Button, Checkbox, Field, Card, Select, Skeleton, Spinner, Status, TextField } from "@yard/shared/ui";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import { githubResultText } from "#lib/state/github.svelte.ts";
	import { copyText, ROLE_LABEL } from "#lib/format/nav.ts";
	import { RETENTION_OPTIONS, SETUP_STEPS, SetupWizard, STORAGE_OPTIONS } from "#lib/state/setup.svelte.ts";
	import type { InviteRole } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import GithubAccount from "#lib/repos/GithubAccount.svelte";
	import AgentLoginTerminal from "#lib/chat/AgentLoginTerminal.svelte";
	import OneTimeLink from "../OneTimeLink.svelte";
	import ConnectMachineSteps from "#lib/runners/ConnectMachineSteps.svelte";
	import { ConnectMachineState } from "#lib/runners/connect-machine.svelte.ts";

	const wizard = new SetupWizard();
	/** Step 2: install Yard on a machine, then connect it (the same steps as Connect a machine everywhere). */
	const machine = new ConnectMachineState(() => wizard.runners.releases);
	const github = wizard.github;
	const repos = wizard.repos;
	const agents = wizard.agents;

	const INVITE_ROLES = [
		{ value: "member", label: "Member" },
		{ value: "admin", label: "Admin" },
	];

	const LOGIN_HINT = { code: "Sign in with a pasted code", device: "Sign in with a device code", none: "Add an API key" };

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
		untrack(() => (me.connected && me.usable !== false ? void repos.loadAvailable() : repos.markUnconnected()));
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

<svelte:head><title>Set up your org · Yard</title></svelte:head>

{#snippet heading(title: string, description: string)}
	<div class="flex flex-col gap-2">
		<h1 class="m-0 text-h2 font-semibold" data-setup-heading>Step {wizard.step + 1} of {SETUP_STEPS.length}: {title}</h1>
		<p class="m-0 text-body text-fg-muted">{description}</p>
	</div>
{/snippet}

{#if wizard.resuming}
	<AuthShell>
		<div class="flex justify-center py-[40px]" data-setup-resuming><Spinner size={18} /></div>
	</AuthShell>
{:else}
<AuthShell wide>
	{#snippet aside()}
		<div class="flex flex-col gap-2 pt-2">
			<p class="m-0 text-body font-semibold text-fg">Set up your organization</p>
			<p class="m-0 text-body text-fg-muted">{SETUP_STEPS.length} short steps. Skip what you do not need yet: everything can be changed later in Settings.</p>
		</div>
	{/snippet}

	<form
		class="flex min-w-0 max-w-[640px] flex-col gap-5 rounded-panel border border-line bg-surface p-5 min-[480px]:p-7"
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
			<TextField label="URL" name="slug" autocomplete="off" prefix="useyard.app/" mono disabled={!!wizard.org} value={wizard.slug} oninput={(v) => wizard.setSlug(v)} />
			{#if wizard.org}<p class="m-0 text-body text-fg-muted">The organization is created. Change its name or URL later in Settings.</p>{/if}
		{:else if wizard.step === 1}
			{@render heading("Where should your agents run?", "A runner is the machine that holds your workspaces and runs the agents; your code and files stay on it. Add more machines later under Runners.")}
			<div class="flex flex-col gap-4 rounded-panel border border-line bg-surface px-[14px] py-[12px]" data-setup-runner>
				<ConnectMachineSteps state={machine} />
				<div class="flex gap-2">
					{#if machine.step === 1}
						<Button variant="secondary" size="sm" onclick={() => (machine.step = 2)}>Next: connect it</Button>
					{:else}
						<Button variant="ghost" size="sm" onclick={() => (machine.step = 1)}>Back</Button>
					{/if}
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-[10px] rounded-panel border border-line bg-bg px-[14px] py-[10px]" data-setup-runner-status>
				{#if wizard.runnerReady}
					<Status tone="ok" label="Runner connected" />
					<span class="text-small text-fg-muted">{wizard.runners.online.filter((r) => r.kind === "org" || r.kind === "personal").map((r) => r.name).join(", ")} is online. Continue.</span>
				{:else}
					<Status tone="info" label="Waiting for a runner" spin />
					<span class="text-small text-fg-muted">This step moves on as soon as a machine connects. Skip it to use Yard's official runners, or connect one later from the Runners pill.</span>
				{/if}
			</div>
		{:else if wizard.step === 2}
			{@render heading("Connect GitHub", "Pick the repositories to connect. You add them to docs and canvases, which read them; writable worktrees are only created inside a project.")}
			{#if github.error && !github.status}
				<Banner tone="red">
					{github.error}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => github.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !github.status}
				<div class="flex flex-col gap-[9px] rounded-panel border border-line bg-bg px-[14px] py-[14px]" aria-busy="true" aria-label="Loading"><Skeleton width={220} /><Skeleton width={150} /></div>
			{:else}
				<div class="flex flex-col gap-[8px]" data-setup-github>
					{#if !github.status.configured}
						<Banner tone="info">This Yard instance has no GitHub App set up. Connect with a personal access token instead.</Banner>
					{:else}
						{#each github.installations as installation (installation.id)}
							<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-panel border border-line bg-bg px-[14px] py-[12px]">
								<span class="min-w-[180px] flex-1 text-body">GitHub App installed on <b class="font-semibold">{installation.accountLogin}</b></span>
								{#if installation.suspended}<Status tone="warn" label="Suspended" />{/if}
								<Button variant="ghost" size="sm" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Manage</Button>
							</div>
						{:else}
							<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-panel border border-line bg-bg px-[14px] py-[12px]">
								<span class="min-w-[180px] flex-1 text-body">Install the GitHub App on the account that owns your repositories</span>
								<Button variant="primary" size="sm" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Install GitHub App</Button>
							</div>
						{/each}
					{/if}
					<GithubAccount {github} primary={!github.status.configured || github.installations.length > 0} next="/setup" onleave={() => wizard.remember()} onstay={() => wizard.forget()} />
					<p class="m-0 text-small text-fg-muted">Commits, pushes and pull requests are made as you. Each person connects their own account.</p>
				</div>

				{#if github.usable}
					<div class="flex flex-col gap-[2px]" data-setup-repos>
						{#if !repos.loaded || !repos.availableLoaded}
							<div class="flex flex-col gap-[14px] px-[8px] py-[9px]" aria-busy="true" aria-label="Loading"><Skeleton width={190} /><Skeleton width={230} /></div>
						{:else if repos.availableError}
							<Banner tone="red">{repos.availableError}</Banner>
						{:else}
							{#each repos.available as repo (repo.fullName)}
								<div class="flex items-center gap-[11px] rounded-panel px-[8px] py-[9px] hover:bg-surface-hover">
									<Checkbox checked={repo.connected} label="Connect {repo.fullName}" disabled={repos.busy !== null} onchange={() => wizard.toggleRepo(repo)} />
									<span class="min-w-0 flex-1 truncate font-mono text-small">{repo.fullName}</span>
									{#if repos.busy === repo.fullName}<Spinner size={10} />{:else if repo.description}<span class="hidden max-w-[45%] truncate text-small text-fg-muted min-[480px]:block">{repo.description}</span>{/if}
								</div>
							{:else}
								<p class="m-0 px-[8px] text-small text-fg-muted">
									{github.me?.kind === "pat" ? "Your token cannot see any repository." : "No repositories to pick yet. Install the GitHub App on the account that owns them."} You can add repositories later in Settings, under Repositories.
								</p>
							{/each}
						{/if}
					</div>
				{/if}
			{/if}
		{:else if wizard.step === 3}
			{@render heading("Storage", "Workspaces are files under git. Choose where backups stream and how long deleted work is kept. Each workspace can push its history to a git remote of its own, in its settings.")}
			<div role="radiogroup" aria-label="Storage provider" class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]">
				{#each STORAGE_OPTIONS as option (option.id)}
					<Card title={option.title} description={option.description} selected={wizard.storage === option.id} onselect={() => (wizard.storage = option.id)} />
				{/each}
			</div>
			<p class="-mt-[8px] m-0 text-small text-fg-muted">Bucket credentials are set later in Settings, under Storage.</p>
			<Field label="Keep deleted projects and archived workspaces for">
				<Select full value={wizard.retention} options={RETENTION_OPTIONS} onchange={(v) => (wizard.retention = v)} />
			</Field>
		{:else if wizard.step === 4}
			{@render heading("Connect an agent", "Agents run with each person's own account, inside containers. Sign in to the one you use; teammates connect theirs from their account page.")}
			{#if agents.error && !agents.loaded}
				<Banner tone="red">
					{agents.error}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => agents.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !agents.loaded}
				<div class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]" aria-busy="true" aria-label="Loading">
					{#each { length: 3 }, i (i)}
						<div class="flex flex-col gap-[9px] rounded-panel border border-line bg-bg p-[14px]"><Skeleton width={90} /><Skeleton width={130} /></div>
					{/each}
				</div>
			{:else}
				<div role="radiogroup" aria-label="Agent" class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]" data-setup-agents>
					{#each agents.catalog as agent (agent.provider)}
						{@const signedIn = !!agents.activeFor(agent.provider)}
						<Card title={agent.name} description={signedIn ? "Signed in" : LOGIN_HINT[agent.login]} selected={signedIn || agents.loginAccount?.provider === agent.provider} onselect={() => wizard.connectAgent(agent.provider as AgentProvider)} />
					{/each}
				</div>
				{#if agents.login}
					<div class="flex flex-col gap-[12px] rounded-panel border border-line bg-bg p-[14px]">
						<span class="text-body font-semibold">Sign in to {agents.loginAgentName}</span>
						<AgentLoginPanel
							agentName={agents.loginAgentName}
							state={agents.login}
							code={agents.code}
							stale={agents.stale}
							busy={agents.busy}
							runnersHref={agents.needsRunner && wizard.org ? `/${wizard.org.slug}/runners` : undefined}
							oncodechange={(v) => agents.setCode(v)}
							onsubmit={() => agents.submitCode()}
							onrestart={(runnerId) => agents.login && agents.signIn(agents.login.accountId, runnerId)}
							oncancel={() => agents.cancel()}
							oncopy={copyUserCode}
						/>
						<AgentLoginTerminal {agents} />
					</div>
				{:else if agents.adding}
					{@const adding = agents.adding}
					<div class="flex flex-col gap-[12px] rounded-panel border border-line bg-bg p-[14px]">
						<span class="text-body font-semibold">Add {agents.agentName(adding.provider)}</span>
						<AgentAddPanel
							agentName={agents.agentName(adding.provider)}
							keyHint={agents.keyHint(adding.provider)}
							apiKey={agents.apiKey}
							error={agents.keyError}
							busy={agents.busy}
							oninput={(v) => agents.setApiKey(v)}
							onsubmit={() => void agents.submitKey()}
							oncancel={() => agents.cancelAdd()}
						/>
					</div>
				{:else if agents.error}
					<Banner tone="red">{agents.error}</Banner>
				{/if}
				<p class="m-0 text-small text-fg-muted">Signing in runs the agent's own login on one of your runners. No runner yet? Skip this and sign in later from your account, under Agents.</p>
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
				<Button variant="secondary" class="flex-none" disabled={!wizard.inviteEmail.trim() || wizard.busy} onclick={() => wizard.addInvite()}>Add</Button>
			</div>
			{#if wizard.added.length > 0}
				<ul class="m-0 flex list-none flex-col gap-[6px] p-0">
					{#each wizard.added as invite (invite.id)}
						<li class="flex items-center gap-[10px] rounded-panel bg-bg py-[6.5px] pl-[12px] pr-[6px]">
							<span class="min-w-0 flex-1 truncate text-body">{invite.email ?? "Invite link"}</span>
							<span class="text-small text-fg-muted">{ROLE_LABEL[invite.role]}</span>
							<Button variant="ghost" size="sm" title="Revoke this invite" onclick={() => wizard.removeInvite(invite.id)}>Remove</Button>
						</li>
					{/each}
				</ul>
			{/if}
			{#if link}
				<OneTimeLink url={link} ondismiss={() => (link = null)} />
			{/if}
			<div class="flex flex-wrap items-center gap-[10px]">
				<Button variant="secondary" size="sm" disabled={wizard.busy} onclick={copyLink}>Copy invite link</Button>
				<span class="text-small text-fg-muted">Anyone with the link can join as {wizard.inviteRole === "admin" ? "an Admin" : "a Member"} for 7 days.</span>
			</div>
		{/if}

		{#if wizard.error}<p class="m-0 text-small text-danger-text" role="alert">{wizard.error}</p>{/if}

		<div class="flex flex-wrap items-center gap-3 border-t border-line pt-4">
			{#if wizard.step > 0}
				<Button variant="secondary" size="lg" disabled={wizard.busy} onclick={() => wizard.back()}>Back</Button>
			{/if}
			<div class="flex-1"></div>
			{#if wizard.isLast}
				<Button type="submit" variant="primary" size="lg">Finish and open {wizard.org?.name ?? "your organization"}</Button>
			{:else}
				<Button type="submit" variant={wizard.skippable ? "secondary" : "primary"} size="lg" loading={wizard.busy}>{wizard.skippable ? "Skip for now" : "Continue"}</Button>
			{/if}
		</div>
	</form>
</AuthShell>
{/if}
