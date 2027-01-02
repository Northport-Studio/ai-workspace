<!--
	The Deploy panel (A69): Pane's `.p-deploy` beside the apps list. Name (a new demo), where it runs (offline
	runners shown, not pickable), its subdomain on the org's hosting domain and whether that is free, who can open
	it, saves, stop when idle; then the steps of the deploy. Stateless: the page passes `DeployState`'s fields.
-->
<script lang="ts">
	import { formatDuration } from "@yard/shared";
	import type { DeployStep, HostedApp, RepoBranch, RunnerTile, SubdomainAvailability } from "@yard/shared/contract";
	import { Button, Icon, Menu, MenuItem, Segmented, Switch } from "@yard/shared/ui";
	import type { Access, Persistence } from "./deploy.svelte.ts";
	import { runnerGauge, runnerWhere } from "./hosted.ts";

	interface Props {
		/** The app deployed again; null for a new demo. */
		app: HostedApp | null;
		projectName?: string | null;
		domain: string | null;
		runners: readonly RunnerTile[];
		title: string;
		runsOn: string | null;
		subdomain: string;
		access: Access;
		password: string;
		persistence: Persistence;
		stopAfter: boolean;
		stopAfterDays: number;
		availability: SubdomainAvailability | null;
		checking: boolean;
		address: string | null;
		busy: boolean;
		ready: boolean;
		blocker: string | null;
		steps: readonly DeployStep[];
		result: HostedApp | null;
		error: string | null;
		/** What to do about the error, when it is somewhere else ("Open Computers"). */
		fix?: { label: string; href: string } | null;
		ontitle: (value: string) => void;
		onrunner: (id: string) => void;
		onsubdomain: (value: string) => void;
		onaccess: (value: Access) => void;
		onpassword: (value: string) => void;
		onpersistence: (value: Persistence) => void;
		onstopafter: (on: boolean) => void;
		onsubmit: () => void;
		onclose: () => void;
		/** Project and build: the project's repos, the picked one, its branches and the commit the deploy builds. */
		repos?: readonly string[];
		repo?: string | null;
		branches?: readonly RepoBranch[];
		branch?: string | null;
		build?: RepoBranch | null;
		/** A deploy again that keeps the app's own source until a branch is picked. */
		keepsSource?: boolean;
		sourceLoading?: boolean;
		onrepo?: (slug: string) => void;
		onbranch?: (name: string) => void;
	}

	let p: Props = $props();

	// The branch menu's button while it is open.
	let branchAnchor = $state<HTMLElement | null>(null); // ui-state: the "Build from" menu's button while it is open
	const pickBranch = (name: string) => {
		branchAnchor = null;
		p.onbranch?.(name);
	};

	const pickable = (r: RunnerTile) => r.online && r.hosting;
	const note = (r: RunnerTile): { text: string; warn: boolean } => {
		if (!r.online) return { text: "offline", warn: false };
		if (!r.hosting) return { text: "hosting off", warn: false };
		const g = runnerGauge(r);
		if (g?.label === "Disk") return { text: `disk ${Math.round(g.value)}% full`, warn: true };
		if (r.where === "local") return { text: "stops when the machine sleeps", warn: false };
		return { text: `${r.apps} ${r.apps === 1 ? "app" : "apps"}${g ? `, ${Math.round(g.value)}% CPU` : ""}`, warn: false };
	};
	const ACCESS_ITEMS = [
		{ value: "link", label: "Anyone with the link" },
		{ value: "org", label: "Org only" },
		{ value: "password", label: "Password" },
	];
	const stepIcon = { done: "circle-check", running: "loader-circle", failed: "circle-x", waiting: "circle-pause", pending: "circle-dashed" } as const;
	const seconds = (ms: number | null) => formatDuration(ms, { units: "spaced", from: "ms", empty: "" });
	const taken = $derived(p.availability && p.availability.subdomain === p.subdomain && !p.availability.available ? p.availability : null);
	const free = $derived(p.availability && p.availability.subdomain === p.subdomain && p.availability.available);
	const running = $derived(p.busy || p.steps.some((s) => s.state === "running"));
	const failed = $derived(p.steps.some((s) => s.state === "failed"));
</script>

<aside class="p-deploy" aria-label="Deploy" data-deploy-panel>
	<div class="p-thread-head">
		<Icon name="rocket" size="md" />{p.app ? `Deploy ${p.app.title}` : "Deploy demo"}
		<span class="p-c3 sub">{p.app ? "again, with these settings" : p.projectName ? `from ${p.projectName}` : "from a project"}</span>
		<span class="close"><button type="button" class="p-ib" aria-label="Close" onclick={p.onclose}><Icon name="x" size="sm" /></button></span>
	</div>

	<div class="p-deploy-body">
		{#if !p.app}
			<div class="p-field">
				<label class="p-field-label" for="deploy-title">Name</label>
				<div class="p-input sm"><input id="deploy-title" value={p.title} placeholder="Shed demo" oninput={(e) => p.ontitle(e.currentTarget.value)} data-deploy-title /></div>
			</div>
		{/if}

		{#if p.repos?.length || p.sourceLoading}
			<div class="p-field" data-deploy-source>
				<span class="p-field-label">Project and build</span>
				<div class="p-formrow source">
					<span class="src-name">{p.projectName ?? p.app?.projectName ?? ""}{#if p.repo && (p.repos?.length ?? 0) <= 1}<span class="p-c3 p-mono"> · {p.repo}</span>{/if}</span>
					{#if p.repos && p.repos.length > 1}
						<select class="p-select sm" aria-label="Repository" value={p.repo ?? ""} onchange={(e) => p.onrepo?.(e.currentTarget.value)} data-deploy-repo>
							{#each p.repos as slug (slug)}<option value={slug}>{slug}</option>{/each}
						</select>
					{/if}
					<button type="button" class="p-select sm branch" aria-haspopup="menu" aria-expanded={!!branchAnchor} disabled={!p.branches?.length} onclick={(e) => (branchAnchor = branchAnchor ? null : e.currentTarget)} data-deploy-branch>
						<Icon name="git-branch" size="sm" /><span class="p-mono">{p.keepsSource ? "its own branch" : (p.branch ?? (p.sourceLoading ? "Reading…" : "default"))}</span><Icon name="chevron-down" size="sm" />
					</button>
				</div>
				{#if p.build?.commit && !p.keepsSource}
					<div class="p-field-hint" data-deploy-build>Uses build <span class="p-chip inline" title={p.build.subject}><Icon name="git-commit-horizontal" size="sm" /><span class="p-chip-id">{p.build.commit.slice(0, 7)}</span><span class="p-chip-title">{p.build.subject}</span></span></div>
				{:else if p.keepsSource}
					<div class="p-field-hint">Builds what it was deployed from; pick a branch to change it.</div>
				{/if}
			</div>
			{#if branchAnchor && p.branches?.length}
				<Menu anchor={branchAnchor} label="Build from" placement="bottom-end" onclose={() => (branchAnchor = null)} data={{ "data-deploy-branch-menu": "" }}>
					<div class="p-mhead" role="presentation">Build from</div>
					{#each p.branches.slice(0, 30) as b (b.name)}
						<MenuItem checked={!p.keepsSource && p.branch === b.name} hint={b.commit ? b.commit.slice(0, 7) : undefined} onselect={() => pickBranch(b.name)}>{b.name}</MenuItem>
					{/each}
				</Menu>
			{/if}
		{/if}

		<div class="p-field" role="radiogroup" aria-label="Runs on">
			<span class="p-field-label">Runs on</span>
			{#if p.runners.length}
				<div class="p-optlist">
					{#each p.runners as runner (runner.id)}
						{@const n = note(runner)}
						<label class="p-radio" class:is-disabled={!pickable(runner)}>
							<input type="radio" name="deploy-runner" value={runner.id} checked={p.runsOn === runner.id} disabled={!pickable(runner)} onchange={() => p.onrunner(runner.id)} />
							<span class="p-dot"></span>
							<span>{runner.online ? runnerWhere(runner) : runner.name} <span class={n.warn ? "p-t-warning" : "p-c3"}>{n.text}</span></span>
						</label>
					{/each}
				</div>
			{:else}
				<div class="p-field-hint">No runner yet. Connect one and turn its hosting on in Settings.</div>
			{/if}
		</div>

		<div class="p-field">
			<label class="p-field-label" for="deploy-sub">Address</label>
			<div class="p-input sm">
				<input id="deploy-sub" class="p-mono" value={p.subdomain} aria-label="Subdomain" spellcheck="false" autocomplete="off" oninput={(e) => p.onsubdomain(e.currentTarget.value)} data-deploy-subdomain />
				{#if p.domain}<span class="p-c3 p-mono suffix">.{p.domain}</span>{/if}
			</div>
			<div class="p-field-hint" data-deploy-availability>
				{#if !p.domain}
					This org has no hosting domain yet; the app is reachable once a runner sets one.
				{:else if !p.subdomain}
					Lower-case letters, digits and dashes.
				{:else if p.checking}
					Checking {p.address}…
				{:else if taken}
					<span class="hint"><Icon name="circle-x" size="xs" class="p-t-danger" />{taken.reason === "reserved" ? `${p.subdomain} is kept for Yard` : taken.reason === "invalid" ? "Lower-case letters, digits and dashes only" : `${p.address} is taken`}</span>
				{:else if free}
					<span class="hint"><Icon name="circle-check" size="xs" class="p-t-success" />{p.address} is free</span>
				{:else}
					{p.address}
				{/if}
			</div>
		</div>

		<div class="p-field">
			<span class="p-field-label">Who can open it</span>
			<Segmented items={ACCESS_ITEMS} value={p.access} onchange={(v) => p.onaccess(v as Access)} size="sm" role="radio" label="Who can open it" class="seg" />
			{#if p.access === "password"}
				<div class="p-input sm"><input type="password" value={p.password} placeholder="At least 8 characters" aria-label="Password" autocomplete="new-password" oninput={(e) => p.onpassword(e.currentTarget.value)} data-deploy-password /></div>
			{/if}
		</div>

		<div class="p-field">
			<span class="p-field-label">Persistence</span>
			<div class="switch-row">
				<Switch checked={p.persistence === "keep"} label="Keep saves between restarts" onchange={(on) => p.onpersistence(on ? "keep" : "none")} />
				<span>Keep saves between restarts <span class="p-c3">/data</span></span>
			</div>
			<div class="switch-row">
				<Switch checked={p.persistence === "reset_daily"} label="Reset to the seed data every day" onchange={(on) => p.onpersistence(on ? "reset_daily" : "keep")} />
				<span>Reset to the seed data every day</span>
			</div>
			<div class="switch-row">
				<Switch checked={p.stopAfter} label="Stop after {p.stopAfterDays} days without visitors" onchange={p.onstopafter} />
				<span>Stop after {p.stopAfterDays} days without visitors</span>
			</div>
		</div>

		{#if p.steps.length}
			<div class="p-run" class:is-running={running} data-deploy-steps>
				<div class="p-run-head">
					{#if running}<Icon name="loader-circle" size="sm" class="spin" />{:else if failed}<Icon name="circle-x" size="sm" class="p-t-danger" />{:else}<Icon name="circle-check" size="sm" class="p-t-success" />{/if}
					<span class="strong">{running ? `Deploying ${p.address ?? p.subdomain}` : failed ? "The deploy stopped" : p.result?.status === "waiting" ? "Waiting for its runner" : `Deployed ${p.address ?? p.subdomain}`}</span>
				</div>
				<div class="p-run-section">
					<ol class="p-steps">
						{#each p.steps as step (step.id)}
							<li class="p-step {step.state === 'failed' ? 'failed' : step.state === 'waiting' ? 'pending' : step.state}">
								<span class="p-step-ic"><Icon name={stepIcon[step.state]} size="sm" class={step.state === "running" ? "spin" : step.state === "failed" ? "p-t-danger" : ""} /></span>
								<span class="p-step-text"><div>{step.label}</div>{#if step.note}<div class="p-c3">{step.note}</div>{/if}</span>
								{#if step.ms !== null}<span class="p-step-time">{seconds(step.ms)}</span>{/if}
							</li>
						{/each}
					</ol>
				</div>
			</div>
		{/if}

		{#if p.error}
			<div class="p-alert danger" role="alert" data-deploy-error><div>{p.error}</div>{#if p.fix}<Button size="sm" icon="server" href={p.fix.href} data-deploy-fix>{p.fix.label}</Button>{/if}</div>
		{/if}
	</div>

	<div class="p-deploy-foot">
		{#if p.result && p.result.url && !running}
			<Button variant="ghost" size="sm" icon="external-link" href={p.result.url} external>Open</Button>
		{/if}
		<Button variant="ghost" size="sm" onclick={p.onclose}>{p.result ? "Done" : "Cancel"}</Button>
		<Button variant="primary" size="sm" icon="rocket" disabled={!p.ready} loading={p.busy} title={p.blocker ?? undefined} onclick={p.onsubmit} data-deploy-submit>
			{p.busy ? "Deploying…" : p.result ? "Deploy again" : "Deploy"}
		</Button>
	</div>
</aside>

<style>
	.sub {
		font-weight: 400;
	}
	.source {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.src-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.source .p-select {
		width: auto;
		max-width: 60%;
	}
	.branch {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.branch .p-mono {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.close {
		margin-left: auto;
	}
	.hint {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.suffix {
		padding-right: 8px;
		white-space: nowrap;
	}
	.switch-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.strong {
		font-weight: 500;
	}
	.p-radio.is-disabled {
		opacity: 0.5;
	}
	:global(.p-deploy .seg) {
		align-self: flex-start;
	}
	:global(.p-deploy .spin) {
		animation: p-spin 0.9s linear infinite;
	}
</style>
