<script lang="ts">
	import { onMount, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AgentLoginPanel, AuthShell, Banner, Button, Card, Checkbox, RadioCard, Select, Skeleton, Spinner, Status, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import { githubResultText } from "#lib/state/github.svelte.ts";
	import { copyText, ROLE_LABEL } from "#lib/format/nav.ts";
	import { SETUP_STEPS, SetupWizard, STEP } from "#lib/state/setup.svelte.ts";
	import type { InviteRole } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { addOther, FEATURE_ROWS, removeOther, toggleFeature, toggleTool, TOOL_GROUPS, type ToolGroup } from "#lib/onboarding/tools.ts";
	import GithubAccount from "#lib/repos/GithubAccount.svelte";
	import AgentLoginTerminal from "#lib/chat/AgentLoginTerminal.svelte";
	import ModSetup from "#lib/mods/ModSetup.svelte";
	import { ModSetupState } from "#lib/mods/mod-setup.svelte.ts";
	import { copyInviteLink } from "#lib/org-settings/members-section.svelte.ts";
	import OneTimeLink from "../OneTimeLink.svelte";
	import ConnectMachineSteps from "#lib/runners/ConnectMachineSteps.svelte";
	import { ConnectMachineState } from "#lib/runners/connect-machine.svelte.ts";

	const wizard = new SetupWizard();
	/** The Computer step: Yard Desktop on this computer, or a server with one command (the same steps as Connect a computer). */
	const machine = new ConnectMachineState(() => wizard.runners.releases);
	const github = wizard.github;
	const repos = wizard.repos;
	const agents = wizard.agents;

	const INVITE_ROLES = [
		{ value: "member", label: "Member" },
		{ value: "admin", label: "Admin" },
	];

	const LOGIN_HINT = { code: "Sign in with a pasted code", device: "Sign in with a device code", none: "Add an API key" };

	/** The Set up mods step: each picked mod's setup, made (and loaded) each time the step shows, once there is a workspace. */
	const modSetups = $derived.by(() => {
		const ws = wizard.workspace;
		return wizard.step === STEP.mods && ws ? wizard.mods.map((mod) => new ModSetupState(ws.id, mod)) : [];
	});
	$effect(() => {
		for (const setup of modSetups) void setup.load();
	});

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

	// The Computer step moves on by itself when a computer of the person's own connects while it waits for one.
	let waitingForComputer = false;
	$effect(() => {
		if (wizard.step !== STEP.computer || wizard.resuming) {
			waitingForComputer = false;
			return;
		}
		const ready = wizard.runnerReady;
		if (!ready) {
			// Only once the list was read: the first reading must not count as a computer that just connected.
			if (wizard.runners.loaded) waitingForComputer = true;
			return;
		}
		if (!waitingForComputer) return;
		waitingForComputer = false;
		untrack(() => {
			if (!wizard.busy) void wizard.next();
		});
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
	/** "+ Other…" text per group, while it is typed. */
	let otherText = $state<Record<string, string>>({});

	async function copyLink() {
		const created = await wizard.copyInviteLink();
		if (!created) return;
		link = created.url;
		if (created.copied) toasts.show("Invite link copied");
	}

	function addOtherTool(group: ToolGroup) {
		wizard.setPicks(addOther(wizard.picks, group, otherText[group.id] ?? ""));
		otherText = { ...otherText, [group.id]: "" };
	}

	async function finish() {
		const href = wizard.workspace && (wizard.start !== "folder" || wizard.instructions.trim() || wizard.taskId) ? await wizard.createProject() : wizard.finishHref();
		if (href) goto(href);
	}

	function skipProject() {
		const href = wizard.finishHref();
		if (href) goto(href);
	}
</script>

<svelte:head><title>Get started · Yard</title></svelte:head>

{#snippet heading(title: string, description: string)}
	<div class="flex flex-col gap-2">
		<h1 class="m-0 text-h2 font-semibold" data-setup-heading>Step {wizard.step + 1} of {SETUP_STEPS.length}: {title}</h1>
		<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{description}</p>
	</div>
{/snippet}

{#snippet chip(label: string, on: boolean, toggle: () => void, data: string)}
	<button type="button" class="inline-flex h-8 items-center gap-[6px] rounded-(--r-2) border px-3 text-(length:--text-sm)/(--lh) {on ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-bg text-(--text-2) hover:bg-(--hover)'}" aria-pressed={on} data-tool={data} onclick={toggle}>{label}</button>
{/snippet}

{#if wizard.resuming}
	<AuthShell>
		<div class="flex justify-center py-[40px]" data-setup-resuming><Spinner size={18} /></div>
	</AuthShell>
{:else}
<AuthShell wide>
	{#snippet aside()}
		<div class="flex flex-col gap-3 pt-2">
			<p class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg">Get started</p>
			<ol class="m-0 flex list-none flex-col gap-[6px] p-0" data-setup-steps>
				{#each SETUP_STEPS as title, i (title)}
					{@const skipped = i === STEP.custom && wizard.custom.length === 0}
					<li>
						<button type="button" class="text-left text-(length:--text-sm)/(--lh) {i === wizard.step ? 'font-semibold text-fg' : i < wizard.step ? 'text-(--text-2) hover:text-fg' : 'text-fg-subtle'} {skipped ? 'line-through' : ''}" disabled={i > wizard.step || skipped} onclick={() => wizard.goTo(i)}>{i + 1}. {title}</button>
					</li>
				{/each}
			</ol>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Skip what you do not need yet: everything can be changed later.</p>
		</div>
	{/snippet}

	<form
		class="flex min-w-0 max-w-[680px] flex-col gap-5 rounded-(--r-3) border border-line bg-(--panel) p-5 min-[480px]:p-7"
		data-setup-step={wizard.step + 1}
		onsubmit={(event) => {
			event.preventDefault();
			if (wizard.isLast) void finish();
			else void wizard.next();
		}}
	>
		{#if wizard.step === STEP.workspace}
			{@render heading("Your workspace", "Where your team and its agents work. The organization holds it, its computers and its settings.")}
			<TextField label="Organization name" name="organization" autocomplete="organization" placeholder="Northport" autofocus disabled={!!wizard.org} value={wizard.name} oninput={(v) => wizard.setName(v)} />
			<TextField label="URL" name="slug" autocomplete="off" prefix="useyard.app/" mono disabled={!!wizard.org} value={wizard.slug} oninput={(v) => wizard.setSlug(v)} />
			<TextField label="Workspace name" name="workspace" autocomplete="off" placeholder="Main" disabled={!!wizard.workspace} value={wizard.workspaceName} oninput={(v) => (wizard.workspaceName = v)} />
			<div class="flex flex-col gap-[8px]" data-setup-invite>
				<span class="text-(length:--text-md)/(--lh) font-semibold">Who joins</span>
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
							// Enter adds the address instead of moving on.
							if (event.key === "Enter") {
								event.preventDefault();
								void wizard.addInvite();
							}
						}}
					/>
					<Select class="flex-none [&>button]:h-full" placeholder="Role" value={wizard.inviteRole} options={INVITE_ROLES} onchange={(v) => (wizard.inviteRole = v as InviteRole)} />
					<Button variant="secondary" class="flex-none" disabled={!wizard.inviteEmail.trim() || wizard.busy || !wizard.name.trim()} onclick={() => wizard.addInvite()}>Add</Button>
				</div>
				{#if wizard.added.length > 0}
					<ul class="m-0 flex list-none flex-col gap-[6px] p-0">
						{#each wizard.added as invite (invite.id)}
							<li class="flex items-center gap-[10px] rounded-(--r-3) bg-bg py-[6.5px] pl-[12px] pr-[6px]">
								<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh)">{invite.email ?? "Invite link"}</span>
								<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{ROLE_LABEL[invite.role]}</span>
								<Button variant="ghost" size="sm" title="Revoke this invite" onclick={() => wizard.removeInvite(invite.id)}>Remove</Button>
							</li>
						{/each}
					</ul>
				{/if}
				{#if link}<OneTimeLink url={link} oncopy={() => void copyInviteLink(link ?? "")} ondismiss={() => (link = null)} />{/if}
				<div class="flex flex-wrap items-center gap-[10px]">
					<Button variant="ghost" size="sm" disabled={wizard.busy || !wizard.name.trim()} onclick={copyLink}>Copy invite link</Button>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Anyone with the link can join for 7 days. Invite people later too.</span>
				</div>
			</div>
		{:else if wizard.step === STEP.tools}
			{@render heading("Your tools", "What your team already uses. Yard turns on its mod for each; a tool Yard has no mod for yet is checked by an agent once a computer and an AI are ready.")}
			<div class="flex flex-col gap-4" data-setup-tools>
				{#each TOOL_GROUPS as group (group.id)}
					{@const none = wizard.picks.none.includes(group.id)}
					<div class="flex flex-col gap-[6px]" data-tool-group={group.id}>
						<div class="flex flex-col">
							<span class="text-(length:--text-md)/(--lh) font-semibold">{group.label}</span>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{group.hint}</span>
						</div>
						<div class="flex flex-wrap items-center gap-[6px]">
							{#each group.options as option (option.id)}
								{@render chip(option.label, (wizard.picks.picked[group.id] ?? []).includes(option.id), () => wizard.setPicks(toggleTool(wizard.picks, group, option.id)), option.id)}
							{/each}
							{#each wizard.picks.other[group.id] ?? [] as name (name)}
								{@render chip(`${name} ×`, true, () => wizard.setPicks(removeOther(wizard.picks, group.id, name)), `other:${name}`)}
							{/each}
							{@render chip("None", none, () => wizard.setPicks(toggleTool(wizard.picks, group, "none")), "none")}
							<span class="inline-flex items-center gap-[4px]">
								<input
									class="h-8 w-[130px] rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh)"
									placeholder="+ Other…"
									aria-label="Another {group.label.toLowerCase()} tool"
									value={otherText[group.id] ?? ""}
									oninput={(e) => (otherText = { ...otherText, [group.id]: e.currentTarget.value })}
									onkeydown={(e) => {
										if (e.key === "Enter") {
											e.preventDefault();
											addOtherTool(group);
										}
									}}
								/>
								{#if (otherText[group.id] ?? "").trim()}<Button variant="ghost" size="sm" onclick={() => addOtherTool(group)}>Add</Button>{/if}
							</span>
						</div>
					</div>
				{/each}
			</div>
			<div class="flex flex-col gap-[6px] border-t border-line pt-4" data-setup-features>
				<span class="text-(length:--text-md)/(--lh) font-semibold">Yard's own features</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">All on. Switch off what you will not use; turn it back on any time under Mods.</span>
				<div class="grid grid-cols-1 gap-x-4 gap-y-[6px] min-[480px]:grid-cols-2">
					{#each FEATURE_ROWS as feature (feature.key)}
						{@const on = !wizard.picks.featuresOff.includes(feature.key)}
						<label class="flex items-center justify-between gap-3 text-(length:--text-md)/(--lh)"><span>{feature.name}</span><Toggle checked={on} label={feature.name} onchange={(v) => wizard.setPicks(toggleFeature(wizard.picks, feature.key, v))} /></label>
					{/each}
				</div>
			</div>
		{:else if wizard.step === STEP.computer}
			{@render heading("A computer", "Agents work on a computer: this one through Yard Desktop, or a server with one command. Your code and files stay on it. The AI signs in on it next.")}
			<div class="flex flex-col gap-4 rounded-(--r-3) border border-line bg-(--panel) px-[14px] py-[12px]" data-setup-runner>
				<ConnectMachineSteps state={machine} />
				<div class="flex gap-2">
					{#if machine.step === 1}
						<Button variant="secondary" size="sm" onclick={() => (machine.step = 2)}>Next: connect it</Button>
					{:else}
						<Button variant="ghost" size="sm" onclick={() => (machine.step = 1)}>Back</Button>
					{/if}
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-[10px] rounded-(--r-3) border border-line bg-bg px-[14px] py-[10px]" data-setup-runner-status>
				{#if wizard.runnerReady}
					<Status tone="ok" label="Computer connected" />
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{wizard.computer?.name} is online. Continue to make the workspace on it.</span>
				{:else if wizard.computer}
					<Status tone="info" label="Waiting for your computer" spin />
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Or continue on Yard's cloud computer ({wizard.computer.name}), and move the workspace to yours later.</span>
				{:else}
					<Status tone="info" label="Waiting for a computer" spin />
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">This step moves on as soon as a computer connects. Skipping it leaves the workspace to be made later.</span>
				{/if}
			</div>
		{:else if wizard.step === STEP.ai}
			{@render heading("An AI", "Sign in to the AI you use. It runs on your computer with your own account; teammates sign in to theirs.")}
			{#if agents.error && !agents.loaded}
				<Banner tone="red">
					{agents.error}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => agents.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !agents.loaded}
				<div class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]" aria-busy="true" aria-label="Loading">
					{#each { length: 3 }, i (i)}
						<div class="flex flex-col gap-[9px] rounded-(--r-3) border border-line bg-bg p-[14px]"><Skeleton width={90} /><Skeleton width={130} /></div>
					{/each}
				</div>
			{:else}
				<div role="radiogroup" aria-label="AI" class="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]" data-setup-agents>
					{#each agents.catalog as agent (agent.provider)}
						{@const signedIn = !!agents.activeFor(agent.provider)}
						<Card title={agent.name} description={signedIn ? "Signed in" : LOGIN_HINT[agent.login]} selected={signedIn || agents.loginAccount?.provider === agent.provider} onselect={() => wizard.connectAgent(agent.provider as AgentProvider)} />
					{/each}
				</div>
				{#if agents.login}
					<div class="flex flex-col gap-[12px] rounded-(--r-3) border border-line bg-bg p-[14px]">
						<span class="text-(length:--text-md)/(--lh) font-semibold">Sign in to {agents.loginAgentName}</span>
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
				{:else if agents.error}
					<Banner tone="red">{agents.error}</Banner>
				{/if}
			{/if}
		{:else if wizard.step === STEP.custom}
			{@render heading("Check custom tools", "For each tool Yard has no mod for, an agent reads its API docs and says whether a mod is worth building, what it would do and which keys it needs. It writes the mod, as a draft, only when you say yes in its chat.")}
			{#if !wizard.canCheck}
				<Banner tone="info">{!wizard.workspace || !wizard.computer ? "Checks need a computer: go back a step and connect one, or skip and ask later from a chat." : "Checks need an AI: go back a step and sign in, or skip and ask later from a chat."}</Banner>
			{/if}
			<ul class="m-0 flex list-none flex-col gap-[8px] p-0" data-setup-custom>
				{#each wizard.custom as tool (tool.name)}
					{@const check = wizard.checks[tool.name]}
					<li class="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-(--r-3) border border-line bg-bg px-[14px] py-[10px]">
						<span class="min-w-[160px] flex-1 text-(length:--text-md)/(--lh)"><b class="font-semibold">{tool.name}</b> <span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{TOOL_GROUPS.find((g) => g.id === tool.group)?.label}</span></span>
						{#if check?.status === "started" && check.href}
							<Status tone="info" label="Agent checking" />
							<a class="text-(length:--text-sm)/(--lh) text-accent-text underline" href={check.href} target="_blank" rel="noopener">Open its chat</a>
						{:else}
							{#if check?.status === "error"}<span class="text-(length:--text-sm)/(--lh) text-danger-text">{check.error}</span>{/if}
							<Button variant="secondary" size="sm" disabled={!wizard.canCheck} loading={check?.status === "starting"} onclick={() => wizard.checkTool(tool)}>Ask an agent</Button>
						{/if}
					</li>
				{/each}
			</ul>
		{:else if wizard.step === STEP.mods}
			{@render heading("Set up mods", "Each mod you picked, set up here. Skip any step to do it later from its page under Mods.")}
			{#if wizard.modsError}
				<Banner tone="red">
					{wizard.modsError}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => wizard.retryMods()}>Try again</Button>{/snippet}
				</Banner>
			{/if}
			{#if wizard.code === "github"}
					<div class="flex flex-col gap-[8px]" data-setup-github>
						<span class="text-(length:--text-md)/(--lh) font-semibold">GitHub</span>
						{#if github.error && !github.status}
							<Banner tone="red">{github.error}</Banner>
						{:else if !github.status}
							<div class="flex flex-col gap-[9px] rounded-(--r-3) border border-line bg-bg px-[14px] py-[14px]" aria-busy="true" aria-label="Loading"><Skeleton width={220} /><Skeleton width={150} /></div>
						{:else}
							{#if !github.status.configured}
								<Banner tone="info">This Yard has no GitHub App set up. Connect with a personal access token instead.</Banner>
							{:else}
								{#each github.installations as installation (installation.id)}
									<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-(--r-3) border border-line bg-bg px-[14px] py-[12px]">
										<span class="min-w-[180px] flex-1 text-(length:--text-md)/(--lh)">GitHub App installed on <b class="font-semibold">{installation.accountLogin}</b></span>
										{#if installation.suspended}<Status tone="warn" label="Suspended" />{/if}
										<Button variant="ghost" size="sm" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Manage</Button>
									</div>
								{:else}
									<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-(--r-3) border border-line bg-bg px-[14px] py-[12px]">
										<span class="min-w-[180px] flex-1 text-(length:--text-md)/(--lh)">Install the GitHub App on the account that owns your repositories</span>
										<Button variant="primary" size="sm" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Install GitHub App</Button>
									</div>
								{/each}
							{/if}
							<GithubAccount {github} primary={!github.status.configured || github.installations.length > 0} next="/setup" onleave={() => wizard.remember()} onstay={() => wizard.forget()} />
							{#if github.usable}
								<div class="flex flex-col gap-[2px]" data-setup-repos>
									{#if !repos.loaded || !repos.availableLoaded}
										<div class="flex flex-col gap-[14px] px-[8px] py-[9px]" aria-busy="true" aria-label="Loading"><Skeleton width={190} /><Skeleton width={230} /></div>
									{:else if repos.availableError}
										<Banner tone="red">{repos.availableError}</Banner>
									{:else}
										{#each repos.available as repo (repo.fullName)}
											<div class="flex items-center gap-[11px] rounded-(--r-3) px-[8px] py-[9px] hover:bg-(--hover)">
												<Checkbox checked={repo.connected} label="Connect {repo.fullName}" disabled={repos.busy !== null} onchange={() => wizard.toggleRepo(repo)} />
												<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh)">{repo.fullName}</span>
												{#if repos.busy === repo.fullName}<Spinner size={10} />{/if}
											</div>
										{:else}
											<p class="m-0 px-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)">No repositories to pick yet. Install the GitHub App on the account that owns them.</p>
										{/each}
									{/if}
								</div>
							{/if}
						{/if}
					</div>
				{/if}
			{#if wizard.workspace}
				{#each modSetups as setup (setup.modId)}
					<div class="flex flex-col gap-[8px]" data-setup-mod={setup.modId}>
						<ModSetup model={setup} canEdit />
					</div>
				{/each}
				{#if wizard.mods.length === 0 && wizard.code !== "github"}
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">No mods to set up: you picked none with a Yard mod. Find more under Mods any time.</p>
				{/if}
			{:else if wizard.mods.length}
				<Banner tone="info">{wizard.mods.length === 1 ? "This mod is" : "These mods are"} set up once the workspace exists: connect a computer first, then open its Mods page.</Banner>
			{/if}
		{:else}
			{@render heading("Your first project", "Give an agent something to do. It writes a spec first, then works on it in the project's own folder.")}
			{#if !wizard.workspace}
				<Banner tone="info">There is no workspace yet: connect a computer first. Finish now and start a project once it is set up.</Banner>
			{:else}
				<div role="radiogroup" aria-label="Start from" class="flex flex-col gap-[8px]" data-setup-project>
					{#if wizard.tasks.length}
						<RadioCard name="start" value="task" label="A task" description="Start from one of your tasks; it moves on when the work is ready." checked={wizard.start === "task"} onselect={() => (wizard.start = "task")} />
					{/if}
					{#if repos.repos.length}
						<RadioCard name="start" value="repo" label="A repository" description="Work on one of your connected repositories, on a branch of its own." checked={wizard.start === "repo"} onselect={() => (wizard.start = "repo")} />
					{/if}
					<RadioCard name="start" value="folder" label="An empty folder" description="No version control: download the folder as a zip, or host it, when it is done." checked={wizard.start === "folder"} onselect={() => (wizard.start = "folder")} />
				</div>
				{#if wizard.start === "task"}
					<Select full placeholder="Pick a task" value={wizard.taskId ?? ""} options={wizard.tasks.map((t) => ({ value: t.id, label: t.title }))} onchange={(v) => (wizard.taskId = v)} />
				{:else if wizard.start === "repo"}
					<Select full placeholder="Pick a repository" value={wizard.repoId ?? ""} options={repos.repos.map((r) => ({ value: r.id, label: r.fullName }))} onchange={(v) => (wizard.repoId = v)} />
				{/if}
				<TextArea label={wizard.start === "task" ? "Anything to add (optional)" : "What should the agent make?"} rows={3} placeholder={wizard.start === "folder" ? "A one-page site for our bakery, with opening hours and a map." : "Add a dark mode toggle to the settings page."} value={wizard.instructions} oninput={(v) => (wizard.instructions = v)} />
			{/if}
		{/if}

		{#if wizard.error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{wizard.error}</p>{/if}

		<div class="flex flex-wrap items-center gap-3 border-t border-line pt-4">
			{#if wizard.step > 0}
				<Button variant="secondary" size="lg" disabled={wizard.busy} onclick={() => wizard.back()}>Back</Button>
			{/if}
			<div class="flex-1"></div>
			{#if wizard.isLast}
				{#if wizard.workspace}<Button variant="ghost" size="lg" disabled={wizard.busy} onclick={skipProject}>Skip</Button>{/if}
				<Button type="submit" variant="primary" size="lg" loading={wizard.busy}>{wizard.workspace ? "Start the project" : `Finish and open ${wizard.org?.name ?? "your organization"}`}</Button>
			{:else}
				<Button type="submit" variant={wizard.skippable ? "secondary" : "primary"} size="lg" loading={wizard.busy}>{wizard.skippable ? "Skip for now" : "Continue"}</Button>
			{/if}
		</div>
	</form>
</AuthShell>
{/if}
