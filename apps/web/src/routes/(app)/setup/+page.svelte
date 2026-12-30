<script lang="ts">
	import { onMount, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AgentLoginPanel, Alert, AuthShell, Button, Card, Checkbox, EmptyState, Icon, Progress, RadioCard, Select, Skeleton, Spinner, Status, TextArea, TextField, Toggle } from "@yard/shared/ui";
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

	/** Steps moved past with "Skip for now": listed as to do, not done. */
	let skipped = $state<number[]>([]); // ui-state: which steps this visit skipped, for the step list
	const percent = $derived(Math.round((wizard.step / (SETUP_STEPS.length - 1)) * 100));

	function stepState(i: number): "done" | "todo" | "running" | "pending" | "none" {
		if (i === STEP.custom && wizard.custom.length === 0) return "none";
		if (i === wizard.step) return "running";
		if (i > wizard.step) return "pending";
		return skipped.includes(i) ? "todo" : "done";
	}
	const STEP_ICON = { done: "circle-check", todo: "circle-dashed", running: "circle-dot", pending: "circle-dashed", none: "circle-x" } as const;

	async function advance() {
		const at = wizard.step;
		const skip = wizard.skippable;
		await wizard.next();
		if (wizard.step === at) return;
		skipped = skip ? [...new Set([...skipped, at])] : skipped.filter((s) => s !== at);
	}
</script>

<svelte:head><title>Get started · Yard</title></svelte:head>

{#snippet heading(title: string, description: string)}
	<div class="su-heading">
		<p class="p-c2 su-count">Step {wizard.step + 1} of {SETUP_STEPS.length}</p>
		<h1 class="p-h2" data-setup-heading>Step {wizard.step + 1} of {SETUP_STEPS.length}: {title}</h1>
		<p class="p-c2">{description}</p>
	</div>
{/snippet}

{#snippet chip(label: string, on: boolean, toggle: () => void, data: string)}
	<button type="button" class={["p-btn", "sm", "su-chip", { on }]} aria-pressed={on} data-tool={data} onclick={toggle}>{#if on}<Icon name="check" size={14} />{/if}{label}</button>
{/snippet}

{#if wizard.resuming}
	<AuthShell>
		<div class="su-resuming" data-setup-resuming><Spinner size={18} /></div>
	</AuthShell>
{:else}
<AuthShell wide>
	{#snippet aside()}
		<nav class="su-aside" aria-label="Setup steps">
			<p class="p-h4">Get started</p>
			<Progress value={percent} label="Setup progress" />
			<ol class="p-steps su-steps" data-setup-steps>
				{#each SETUP_STEPS as title, i (title)}
					{@const st = stepState(i)}
					<li class={["p-step", st === "todo" ? "pending" : st === "none" ? "pending" : st]} data-setup-step-state={st}>
						<span class="p-step-ic"><Icon name={STEP_ICON[st]} size={15} /></span>
						<button type="button" class={["p-step-text", "su-step-btn", { current: st === "running", struck: st === "none" }]} disabled={i > wizard.step || st === "none"} aria-current={st === "running" ? "step" : undefined} onclick={() => wizard.goTo(i)}>{title}</button>
						{#if st === "todo"}<span class="p-step-time su-todo">To do</span>{/if}
					</li>
				{/each}
			</ol>
			<p class="p-c2 su-small">Skip what you do not need yet: a skipped step stays on the list as to do, and everything can be changed later.</p>
		</nav>
	{/snippet}

	<form
		class="p-card su-form"
		data-setup-step={wizard.step + 1}
		onsubmit={(event) => {
			event.preventDefault();
			if (wizard.isLast) void finish();
			else void advance();
		}}
	>
		<div class="p-card-body su-body">
		{#if wizard.step === STEP.workspace}
			{@render heading("Your workspace", "Where your team and its agents work. The organization holds it, its computers and its settings.")}
			<div class="p-form">
				<TextField label="Organization name" name="organization" autocomplete="organization" placeholder="Northport" autofocus disabled={!!wizard.org} value={wizard.name} oninput={(v) => wizard.setName(v)} />
				<TextField label="URL" name="slug" autocomplete="off" prefix="useyard.app/" mono disabled={!!wizard.org} value={wizard.slug} oninput={(v) => wizard.setSlug(v)} />
				<TextField label="Workspace name" name="workspace" autocomplete="off" placeholder="Main" disabled={!!wizard.workspace} value={wizard.workspaceName} oninput={(v) => (wizard.workspaceName = v)} />
			</div>
			<div class="su-group" data-setup-invite>
				<span class="p-h4">Invite link and who joins</span>
				<div class="su-invite-row">
					<TextField
						class="su-grow"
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
					<Select label="Role" hideLabel placeholder="Role" value={wizard.inviteRole} options={INVITE_ROLES} onchange={(v) => (wizard.inviteRole = v as InviteRole)} />
					<Button variant="secondary" disabled={!wizard.inviteEmail.trim() || wizard.busy || !wizard.name.trim()} onclick={() => wizard.addInvite()}>Add</Button>
				</div>
				{#if wizard.added.length > 0}
					<div class="p-list lined su-list">
						{#each wizard.added as invite (invite.id)}
							<div class="p-row">
								<div class="p-row-main"><span class="p-row-title">{invite.email ?? "Invite link"}</span></div>
								<span class="p-row-meta">{ROLE_LABEL[invite.role]}</span>
								<Button variant="ghost" size="sm" title="Revoke this invite" onclick={() => wizard.removeInvite(invite.id)}>Remove</Button>
							</div>
						{/each}
					</div>
				{/if}
				{#if link}<OneTimeLink url={link} oncopy={() => void copyInviteLink(link ?? "")} ondismiss={() => (link = null)} />{/if}
				<div class="su-inline">
					<Button variant="secondary" size="sm" disabled={wizard.busy || !wizard.name.trim()} onclick={copyLink}><Icon name="link" size={14} />Copy invite link</Button>
					<span class="p-c2 su-small">Anyone with the link can join for 7 days. Invite people later too.</span>
				</div>
			</div>
		{:else if wizard.step === STEP.tools}
			{@render heading("Tools and features", "What your team already uses. Yard turns on its mod for each; a tool Yard has no mod for yet is checked by an agent once a computer and an AI are ready.")}
			<div class="su-groups" data-setup-tools>
				{#each TOOL_GROUPS as group (group.id)}
					{@const none = wizard.picks.none.includes(group.id)}
					<div class="su-group" data-tool-group={group.id}>
						<div class="su-group-head">
							<span class="p-h4">{group.label}</span>
							<span class="p-c2 su-small">{group.hint}</span>
						</div>
						<div class="su-inline">
							{#each group.options as option (option.id)}
								{@render chip(option.label, (wizard.picks.picked[group.id] ?? []).includes(option.id), () => wizard.setPicks(toggleTool(wizard.picks, group, option.id)), option.id)}
							{/each}
							{#each wizard.picks.other[group.id] ?? [] as name (name)}
								{@render chip(`${name} ×`, true, () => wizard.setPicks(removeOther(wizard.picks, group.id, name)), `other:${name}`)}
							{/each}
							{@render chip("None", none, () => wizard.setPicks(toggleTool(wizard.picks, group, "none")), "none")}
							<span class="su-other">
								<label class="p-input sm su-other-input">
									<input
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
								</label>
								{#if (otherText[group.id] ?? "").trim()}<Button variant="ghost" size="sm" onclick={() => addOtherTool(group)}>Add</Button>{/if}
							</span>
						</div>
					</div>
				{/each}
			</div>
			<div class="su-group su-divided" data-setup-features>
				<span class="p-h4">Yard's own features</span>
				<span class="p-c2 su-small">All on. Switch off what you will not use; turn it back on any time under Mods.</span>
				<div class="su-features">
					{#each FEATURE_ROWS as feature (feature.key)}
						{@const on = !wizard.picks.featuresOff.includes(feature.key)}
						<div class="su-feature"><span>{feature.name}</span><Toggle checked={on} label={feature.name} onchange={(v) => wizard.setPicks(toggleFeature(wizard.picks, feature.key, v))} /></div>
					{/each}
				</div>
			</div>
		{:else if wizard.step === STEP.computer}
			{@render heading("Computer", "Agents work on a computer: this one through Yard Desktop, or a server with one command. Your code and files stay on it. The AI signs in on it next.")}
			<!-- The same body as "+ Add machine" and /connect. -->
			<section class="p-card su-inner" data-setup-runner>
				<div class="p-card-body su-body">
					<ConnectMachineSteps state={machine} />
					<div class="su-inline">
						{#if machine.step === 1}
							<Button variant="secondary" size="sm" onclick={() => (machine.step = 2)}>Next: connect it</Button>
						{:else}
							<Button variant="ghost" size="sm" onclick={() => (machine.step = 1)}>Back</Button>
						{/if}
					</div>
				</div>
				<div class="p-card-foot su-wrap" data-setup-runner-status>
					{#if wizard.runnerReady}
						<Status tone="ok" label="Computer connected" />
						<span class="p-c2 su-small">{wizard.computer?.name} is online. Continue to make the workspace on it.</span>
					{:else if wizard.computer}
						<Status tone="info" label="Waiting for your computer" spin />
						<span class="p-c2 su-small">Or continue on Yard's cloud computer ({wizard.computer.name}), and move the workspace to yours later.</span>
					{:else}
						<Status tone="info" label="Waiting for a computer" spin />
						<span class="p-c2 su-small">This step moves on as soon as a computer connects. Skipping it leaves the workspace to be made later.</span>
					{/if}
				</div>
			</section>
		{:else if wizard.step === STEP.ai}
			{@render heading("Agent login", "Sign in to the AI you use. It runs on your computer with your own account; teammates sign in to theirs.")}
			{#if agents.error && !agents.loaded}
				<Alert tone="danger" title="The agents did not load">
					{agents.error}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => agents.load()}>Try again</Button>{/snippet}
				</Alert>
			{:else if !agents.loaded}
				<div class="su-agents" aria-busy="true" aria-label="Loading">
					{#each { length: 3 }, i (i)}
						<div class="p-card su-skel"><Skeleton width={90} /><Skeleton width={130} /></div>
					{/each}
				</div>
			{:else}
				<div role="radiogroup" aria-label="AI" class="su-agents" data-setup-agents>
					{#each agents.catalog as agent (agent.provider)}
						{@const signedIn = !!agents.activeFor(agent.provider)}
						<Card title={agent.name} description={signedIn ? "Signed in" : LOGIN_HINT[agent.login]} selected={signedIn || agents.loginAccount?.provider === agent.provider} onselect={() => wizard.connectAgent(agent.provider as AgentProvider)} />
					{/each}
				</div>
				{#if agents.login}
					<section class="p-card su-inner" data-setup-agent-login>
						<div class="p-card-head"><Icon name="terminal" size={14} />Sign in to {agents.loginAgentName}</div>
						<div class="p-card-body su-body">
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
					</section>
				{:else if agents.error}
					<Alert tone="danger" title="Sign-in did not start">{agents.error}</Alert>
				{/if}
			{/if}
		{:else if wizard.step === STEP.custom}
			{@render heading("Check custom tools", "For each tool Yard has no mod for, an agent reads its API docs and says whether a mod is worth building, what it would do and which keys it needs. It writes the mod, as a draft, only when you say yes in its chat.")}
			{#if !wizard.canCheck}
				<Alert tone="info" title="Not yet">{!wizard.workspace || !wizard.computer ? "Checks need a computer: go back a step and connect one, or skip and ask later from a chat." : "Checks need an AI: go back a step and sign in, or skip and ask later from a chat."}</Alert>
			{/if}
			<div class="p-card"><div class="p-list lined" data-setup-custom>
				{#each wizard.custom as tool (tool.name)}
					{@const check = wizard.checks[tool.name]}
					<div class="p-row tall">
						<div class="p-row-main"><span class="p-row-title">{tool.name}</span><span class="p-row-sub">{TOOL_GROUPS.find((g) => g.id === tool.group)?.label}</span></div>
						{#if check?.status === "started" && check.href}
							<Status tone="info" label="Agent checking" />
							<a class="p-link" href={check.href} target="_blank" rel="noopener">Open its chat</a>
						{:else}
							{#if check?.status === "error"}<span class="p-t-danger su-small">{check.error}</span>{/if}
							<Button variant="secondary" size="sm" disabled={!wizard.canCheck} loading={check?.status === "starting"} onclick={() => wizard.checkTool(tool)}>Ask an agent</Button>
						{/if}
					</div>
				{/each}
			</div></div>
		{:else if wizard.step === STEP.mods}
			{@render heading("GitHub and mod setup", "Each mod you picked, set up here. Skip any step to do it later from its page under Mods.")}
			{#if wizard.modsError}
				<Alert tone="danger" title="Mods did not load">
					{wizard.modsError}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => wizard.retryMods()}>Try again</Button>{/snippet}
				</Alert>
			{/if}
			{#if wizard.code === "github"}
				<section class="p-card su-inner" data-setup-github>
					<div class="p-card-head"><Icon name="github" size={14} />GitHub</div>
					<div class="p-card-body su-body">
						{#if github.error && !github.status}
							<Alert tone="danger" title="GitHub did not answer">{github.error}</Alert>
						{:else if !github.status}
							<div class="su-skel" aria-busy="true" aria-label="Loading"><Skeleton width={220} /><Skeleton width={150} /></div>
						{:else}
							{#if !github.status.configured}
								<Alert tone="info" title="No GitHub App">This Yard has no GitHub App set up. Connect with a personal access token instead.</Alert>
							{:else}
								{#each github.installations as installation (installation.id)}
									<div class="su-wrap su-line">
										<span class="su-grow">GitHub App installed on <b>{installation.accountLogin}</b></span>
										{#if installation.suspended}<Status tone="warn" label="Suspended" />{/if}
										<Button variant="ghost" size="sm" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Manage</Button>
									</div>
								{:else}
									<div class="su-wrap su-line">
										<span class="su-grow">Install the GitHub App on the account that owns your repositories</span>
										<Button variant="primary" size="sm" loading={github.busy === "install"} onclick={() => wizard.installGithub()}>Install GitHub App</Button>
									</div>
								{/each}
							{/if}
							<GithubAccount {github} primary={!github.status.configured || github.installations.length > 0} next="/setup" onleave={() => wizard.remember()} onstay={() => wizard.forget()} />
							{#if github.usable}
								<div class="p-list" data-setup-repos>
									{#if !repos.loaded || !repos.availableLoaded}
										<div class="su-skel" aria-busy="true" aria-label="Loading"><Skeleton width={190} /><Skeleton width={230} /></div>
									{:else if repos.availableError}
										<Alert tone="danger" title="Repositories did not load">{repos.availableError}</Alert>
									{:else}
										{#each repos.available as repo (repo.fullName)}
											<div class="p-row">
												<Checkbox checked={repo.connected} label="Connect {repo.fullName}" disabled={repos.busy !== null} onchange={() => wizard.toggleRepo(repo)} />
												<span class="p-row-title p-mono">{repo.fullName}</span>
												{#if repos.busy === repo.fullName}<Spinner size={10} />{/if}
											</div>
										{:else}
											<p class="p-c2 su-small">No repositories to pick yet. Install the GitHub App on the account that owns them.</p>
										{/each}
									{/if}
								</div>
							{/if}
						{/if}
					</div>
				</section>
			{/if}
			{#if wizard.workspace}
				{#each modSetups as setup (setup.modId)}
					<div class="su-group" data-setup-mod={setup.modId}>
						<ModSetup model={setup} canEdit />
					</div>
				{/each}
				{#if wizard.mods.length === 0 && wizard.code !== "github"}
					<EmptyState icon="puzzle" title="No mods to set up">You picked none with a Yard mod. Find more under Mods any time.</EmptyState>
				{/if}
			{:else if wizard.mods.length}
				<Alert tone="info" title="After the workspace">{wizard.mods.length === 1 ? "This mod is" : "These mods are"} set up once the workspace exists: connect a computer first, then open its Mods page.</Alert>
			{/if}
		{:else}
			{@render heading("Your first project", "Give an agent something to do. It writes a spec first, then works on it in the project's own folder.")}
			{#if !wizard.workspace}
				<Alert tone="info" title="No workspace yet">Connect a computer first. Finish now and start a project once it is set up.</Alert>
			{:else}
				<div role="radiogroup" aria-label="Start from" class="su-group" data-setup-project>
					{#if wizard.tasks.length}
						<RadioCard name="start" value="task" label="A task" description="Start from one of your tasks; it moves on when the work is ready." checked={wizard.start === "task"} onselect={() => (wizard.start = "task")} />
					{/if}
					{#if repos.repos.length}
						<RadioCard name="start" value="repo" label="A repository" description="Work on one of your connected repositories, on a branch of its own." checked={wizard.start === "repo"} onselect={() => (wizard.start = "repo")} />
					{/if}
					<RadioCard name="start" value="folder" label="An empty folder" description="No version control: download the folder as a zip, or host it, when it is done." checked={wizard.start === "folder"} onselect={() => (wizard.start = "folder")} />
				</div>
				{#if wizard.start === "task"}
					<Select full label="Task" placeholder="Pick a task" value={wizard.taskId ?? ""} options={wizard.tasks.map((t) => ({ value: t.id, label: t.title }))} onchange={(v) => (wizard.taskId = v)} />
				{:else if wizard.start === "repo"}
					<Select full label="Repository" placeholder="Pick a repository" value={wizard.repoId ?? ""} options={repos.repos.map((r) => ({ value: r.id, label: r.fullName }))} onchange={(v) => (wizard.repoId = v)} />
				{/if}
				<TextArea label={wizard.start === "task" ? "Anything to add (optional)" : "What should the agent make?"} rows={3} placeholder={wizard.start === "folder" ? "A one-page site for our bakery, with opening hours and a map." : "Add a dark mode toggle to the settings page."} value={wizard.instructions} oninput={(v) => (wizard.instructions = v)} />
			{/if}
		{/if}

		{#if wizard.error}<p class="p-t-danger su-small" role="alert">{wizard.error}</p>{/if}
		</div>

		<div class="p-card-foot su-foot">
			{#if wizard.step > 0}
				<Button variant="secondary" size="lg" disabled={wizard.busy} onclick={() => wizard.back()}>Back</Button>
			{/if}
			<span class="su-grow"></span>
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

<style>
	.su-resuming {
		display: flex;
		justify-content: center;
		padding: var(--s6) 0;
	}
	.su-aside {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding-top: var(--s2);
	}
	.su-aside p {
		margin: 0;
	}
	.su-steps {
		gap: var(--s1);
	}
	.su-step-btn {
		all: unset;
		cursor: pointer;
		flex: 1;
		min-width: 0;
		color: var(--text-2);
	}
	.su-step-btn:disabled {
		cursor: default;
		color: var(--text-3);
	}
	.su-step-btn.current {
		color: var(--text);
		font-weight: 600;
	}
	.su-step-btn.struck {
		text-decoration: line-through;
	}
	.su-step-btn:focus-visible {
		box-shadow: var(--focus);
		border-radius: var(--r-1);
	}
	.su-todo {
		color: var(--warning-text);
	}
	.su-form {
		display: flex;
		flex-direction: column;
		min-width: 0;
		max-width: 680px;
	}
	.su-body {
		display: flex;
		flex-direction: column;
		gap: var(--s4);
		min-width: 0;
	}
	.su-form > .su-body {
		padding: var(--s5);
	}
	.su-heading {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
	}
	.su-heading p,
	.su-heading h1 {
		margin: 0;
	}
	/* The heading says the step already; the count above it is for phones, where the step list is not beside it. */
	.su-count {
		display: none;
	}
	.su-small {
		margin: 0;
		font-size: var(--text-sm);
	}
	.su-group,
	.su-groups {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.su-groups {
		gap: var(--s4);
	}
	.su-group-head {
		display: flex;
		flex-direction: column;
	}
	.su-divided {
		border-top: 1px solid var(--line);
		padding-top: var(--s4);
	}
	.su-inline,
	.su-wrap,
	.su-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
	}
	.su-invite-row {
		display: flex;
		align-items: stretch;
		gap: var(--s2);
	}
	.su-grow,
	.su-invite-row :global(.su-grow) {
		flex: 1;
		min-width: 0;
	}
	.su-line {
		padding: var(--s2) 0;
	}
	.su-chip.on {
		background: var(--accent-soft);
		color: var(--text);
		border-color: var(--accent);
	}
	.su-other {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
	}
	.su-other-input {
		width: 130px;
	}
	.su-features {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s2) var(--s4);
	}
	.su-feature {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
	}
	.su-agents {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
		gap: var(--s3);
	}
	.su-skel {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s3);
	}
	.su-list {
		border: 1px solid var(--line);
		border-radius: var(--r-3);
	}
	/* Phone: one column, the step list above as a bar and a count, and 48px controls. */
	@media (max-width: 767px) {
		.su-form > .su-body {
			padding: var(--s4);
		}
		.su-steps {
			display: none;
		}
		.su-count {
			display: block;
		}
		.su-features {
			grid-template-columns: minmax(0, 1fr);
		}
		.su-invite-row {
			flex-wrap: wrap;
		}
		.su-form :global(.p-btn),
		.su-form :global(.p-input),
		.su-form :global(.p-select),
		.su-chip {
			min-height: 48px;
		}
		.su-foot {
			position: sticky;
			bottom: 0;
			background: var(--panel);
		}
		.su-foot :global(.p-btn) {
			flex: 1;
		}
	}
</style>
