<script lang="ts">
	/*
	 * New organization (docs/public/getting-started.md): its name and first project, this computer, an agent. Finish
	 * makes the project on the computer and opens its Items. Nothing here needs GitHub, hosting or a cloud: those are
	 * turned on later, each from its own settings section.
	 */
	import { onMount, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { AgentLoginPanel, Alert, AuthShell, Button, Card, Icon, Progress, Skeleton, Spinner, Status, TextField } from "@yard/shared/ui";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { SETUP_STEPS, SetupWizard, STEP } from "#lib/state/setup.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import AgentLoginTerminal from "#lib/chat/AgentLoginTerminal.svelte";
	import ConnectMachineSteps from "#lib/runners/ConnectMachineSteps.svelte";
	import { ConnectMachineState } from "#lib/runners/connect-machine.svelte.ts";

	const wizard = new SetupWizard();
	/** This computer: Yard for desktop, or one command (the same steps as Settings → Machines → Connect a machine). */
	const machine = new ConnectMachineState(() => wizard.runners.releases);
	const agents = wizard.agents;

	const LOGIN_HINT = { code: "Sign in with a pasted code", device: "Sign in with a device code", none: "Add an API key" };

	onMount(() => {
		void wizard.resume();
		return () => wizard.dispose();
	});

	// The computer step moves on by itself when a computer of the person's own connects while it waits for one.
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

	async function copyUserCode(text: string) {
		if (await copyText(text)) toasts.show("Code copied");
		else toasts.show("Copy failed. Select the code and copy it by hand.", "error");
	}

	async function finish() {
		const href = await wizard.finish();
		if (href) await goto(href);
	}

	/** Steps moved past with "Skip for now": listed as to do, not done. */
	let skipped = $state<number[]>([]); // ui-state: which steps this visit skipped, for the step list
	const percent = $derived(Math.round((wizard.step / (SETUP_STEPS.length - 1)) * 100));

	function stepState(i: number): "done" | "todo" | "running" | "pending" {
		if (i === wizard.step) return "running";
		if (i > wizard.step) return "pending";
		return skipped.includes(i) ? "todo" : "done";
	}
	const STEP_ICON = { done: "circle-check", todo: "circle-dashed", running: "circle-dot", pending: "circle-dashed" } as const;

	async function advance() {
		const at = wizard.step;
		const skip = wizard.skippable;
		await wizard.next();
		if (wizard.step === at) return;
		skipped = skip ? [...new Set([...skipped, at])] : skipped.filter((s) => s !== at);
	}

	const finishLabel = $derived(wizard.computer ? `Create ${wizard.firstProjectName} and open it` : `Open ${wizard.org?.name ?? "your organization"}`);
</script>

<svelte:head><title>New organization · Yard</title></svelte:head>

{#snippet heading(title: string, description: string)}
	<div class="su-heading">
		<p class="p-c2 su-count">Step {wizard.step + 1} of {SETUP_STEPS.length}</p>
		<h1 class="p-h2" data-setup-heading>Step {wizard.step + 1} of {SETUP_STEPS.length}: {title}</h1>
		<p class="p-c2">{description}</p>
	</div>
{/snippet}

{#if wizard.resuming}
	<AuthShell>
		<div class="su-resuming" data-setup-resuming><Spinner size={18} /></div>
	</AuthShell>
{:else}
<AuthShell wide>
	{#snippet aside()}
		<nav class="su-aside" aria-label="Setup steps">
			<p class="p-h4">New organization</p>
			<Progress value={percent} label="Setup progress" />
			<ol class="p-steps su-steps" data-setup-steps>
				{#each SETUP_STEPS as title, i (title)}
					{@const st = stepState(i)}
					<li class={["p-step", st === "todo" ? "pending" : st]} data-setup-step-state={st}>
						<span class="p-step-ic"><Icon name={STEP_ICON[st]} size={15} /></span>
						<button type="button" class={["p-step-text", "su-step-btn", { current: st === "running" }]} disabled={i > wizard.step} aria-current={st === "running" ? "step" : undefined} onclick={() => wizard.goTo(i)}>{title}</button>
						{#if st === "todo"}<span class="p-step-time su-todo">To do</span>{/if}
					</li>
				{/each}
			</ol>
			<p class="p-c2 su-small">That is all Yard needs. Repos, GitHub, hosting and backups are optional: turn each on later in Settings, when a project needs it.</p>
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
		{#if wizard.step === STEP.org}
			{@render heading("Organization", "Where your projects, people and machines live. Its first project opens when you finish.")}
			<div class="p-form">
				<TextField label="Organization name" name="organization" autocomplete="organization" placeholder="Northport" autofocus disabled={!!wizard.org} value={wizard.name} oninput={(v) => wizard.setName(v)} />
				<TextField label="URL" name="slug" autocomplete="off" prefix="useyard.app/" mono disabled={!!wizard.org} value={wizard.slug} oninput={(v) => wizard.setSlug(v)} />
				<TextField label="First project" name="project" autocomplete="off" placeholder={`${wizard.name.trim() || "First"} project`} value={wizard.projectName} oninput={(v) => (wizard.projectName = v)} />
			</div>
			<p class="p-c2 su-small">Invite people from the organization's home once it is set up.</p>
		{:else if wizard.step === STEP.computer}
			{@render heading("This computer", "Projects keep their files and run their agents on a machine you connect. Start with this one: nothing leaves it unless you turn on hosting or backups.")}
			{#if wizard.computer}
				<div class="p-card su-inner" data-setup-runner>
					<div class="p-card-body su-body">
						<div class="su-wrap" data-setup-runner-status>
							<Status tone="ok" label="Connected" />
							<span><b>{wizard.computer.name}</b> is online. {wizard.firstProjectName} will keep its files on it.</span>
						</div>
						<p class="p-c2 su-small">Add more machines later in Settings → Machines.</p>
					</div>
				</div>
			{:else}
				<!-- The same body as Settings → Machines → Connect a machine, and /connect. -->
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
						<Status tone="info" label="Waiting for this computer" spin />
						<span class="p-c2 su-small">This step moves on as soon as it connects. Skip it to look around first: the project is made once a machine is connected.</span>
					</div>
				</section>
			{/if}
		{:else}
			{@render heading("Agent", "Sign in to the agent you use, with your own account. It runs on your computer; teammates sign in to theirs.")}
			{#if !wizard.computer}
				<Alert tone="info" title="Needs a computer">Agents sign in on a machine. Go back a step to connect this computer, or finish and do it from the organization's home.</Alert>
			{:else if agents.error && !agents.loaded}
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
				<div role="radiogroup" aria-label="Agent" class="su-agents" data-setup-agents>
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
								runnersHref={agents.needsRunner && wizard.org ? `/${wizard.org.slug}/settings/machines` : undefined}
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
			<p class="p-c2 su-small">Skip it to start without an agent: items, docs and files work without one. Sign in later in Settings → Agent accounts.</p>
		{/if}

		{#if wizard.error}<p class="p-t-danger su-small" role="alert">{wizard.error}</p>{/if}
		</div>

		<div class="p-card-foot su-foot">
			{#if wizard.step > 0}
				<Button variant="secondary" size="lg" disabled={wizard.busy} onclick={() => wizard.back()}>Back</Button>
			{/if}
			<span class="su-grow"></span>
			{#if wizard.isLast}
				<Button type="submit" variant="primary" size="lg" loading={wizard.busy}>{finishLabel}</Button>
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
	.su-inline,
	.su-wrap,
	.su-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
	}
	.su-grow {
		flex: 1;
		min-width: 0;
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
		.su-form :global(.p-btn),
		.su-form :global(.p-input),
		.su-form :global(.p-select) {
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
