<script lang="ts">
	import {
		AccountPanel,
		AgentAccountRow,
		AgentAddPanel,
		AgentLoginPanel,
		AuthShell,
		Button,
		CardRow,
		ConnectionCard,
		ContextSwitcher,
		DnsRecordList,
		DomainStatus,
		FeatureCard,
		FeedbackDialog,
		Tag,
		TextField,
		type AccountTheme,
		type AgentLoginView,
		type FeedbackKind,
		type NavMenuAction,
	} from "@yard/shared/ui";
	import { THEMES as FUN_THEMES } from "#lib/themes/registry.ts";

	let p: {
		kind?: string;
		variant?: string;
		open?: boolean;
		theme?: string;
		phone?: boolean;
		query?: string;
		agentName?: string;
		status?: string;
		auth?: string;
		active?: boolean;
		busy?: boolean;
		pinned?: boolean;
		label?: string;
		error?: string;
		keyHint?: string;
		phase?: string;
		feedbackKind?: string;
		title?: string;
		body?: string;
		eyebrow?: string;
		description?: string;
		domain?: string;
		method?: string;
		lastError?: string;
		checked?: string;
		graceUntil?: string;
		txtOnly?: boolean;
		warning?: boolean;
		loading?: boolean;
		connected?: boolean;
	} = $props();

	// Overlays: open from the controls panel, closed by the component itself.
	let shown = $state(false);
	$effect(() => {
		shown = p.open ?? false;
	});
	let theme = $state<AccountTheme>("system");
	$effect(() => {
		theme = (p.theme ?? "system") as AccountTheme;
	});
	let funTheme = $state<string | null>(null);
	let query = $state("");
	let apiKey = $state("");
	let code = $state("");
	let feedback = $state<{ kind: FeedbackKind; title: string; body: string }>({ kind: "bug", title: "", body: "" });
	$effect(() => {
		feedback = { kind: (p.feedbackKind ?? "bug") as FeedbackKind, title: p.title ?? "", body: p.body ?? "" };
	});

	const CONTEXT_ORGS = [
		{ id: "o1", name: "Northport Studio", href: "#ContextSwitcher", detail: "Admin · 6 workspaces", current: true },
		{ id: "o2", name: "Harbor Labs", href: "#ContextSwitcher", detail: "Member" },
		{ id: "o3", name: "Henrik's sandbox", href: "#ContextSwitcher", detail: "Owner" },
	];
	const CONTEXT_ACTIONS: NavMenuAction[] = [
		{ id: "new", label: "New workspace", icon: "plus" },
		{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "gear" },
		{ id: "repositories", label: "Repositories", icon: "repo" },
	];
	const WORKSPACES = [
		{ id: "w1", name: "Asset library", detail: "3 projects, northport/atlas", status: { label: "Needs input", tone: "warn" as const }, current: true },
		{ id: "w2", name: "Billing revamp", detail: "2 projects, northport/billing", status: { label: "Working", tone: "info" as const } },
		{ id: "w3", name: "Marketing site", detail: "1 project, northport/site", status: { label: "Runner offline", tone: "danger" as const }, icon: "lock" as const },
	];
	const workspaces = $derived(WORKSPACES.filter((w) => !query.trim() || w.name.toLowerCase().includes(query.trim().toLowerCase())));

	const loginUrl = "https://claude.ai/oauth/authorize?code=true&client_id=9d1c250a";
	const loginStates: Record<string, { state: AgentLoginView; stale?: boolean; runnersHref?: string }> = {
		starting: { state: { phase: "starting", url: null, userCode: null, error: null } },
		awaiting_code: { state: { phase: "awaiting_code", url: loginUrl, userCode: null, error: null } },
		"verifying (stale)": { state: { phase: "verifying", url: loginUrl, userCode: null, error: null }, stale: true },
		awaiting_device: { state: { phase: "awaiting_device", url: "https://auth.openai.com/codex/device", userCode: "QK7M-2XWP", error: null } },
		authorized: { state: { phase: "authorized", url: null, userCode: null, error: null } },
		expired: { state: { phase: "expired", url: null, userCode: null, error: "The sign-in took too long. Start again." } },
		"error, other runners": {
			state: {
				phase: "error",
				url: null,
				userCode: null,
				error: "could not start box ws-ws_agentlogin: docker: Error response from daemon: not a directory",
				runner: { id: "rnr_laptop", name: "Laptop" },
				runners: [
					{ id: "rnr_laptop", name: "Laptop" },
					{ id: "rnr_hel", name: "debian-server-hel-1" },
				],
			},
		},
		"error, no runner": { state: { phase: "error", url: null, userCode: null, error: "Signing in needs a runner, and none of yours is online." }, runnersHref: "#AgentLoginPanel" },
	};
	const login = $derived(loginStates[p.phase ?? "awaiting_code"] ?? loginStates.awaiting_code!);

	const records: { type: "TXT" | "A" | "CNAME"; name: string; value: string | null; purpose: string }[] = [
		{ type: "TXT", name: "_yard-verify.apps.northport.dev", value: "yard-verify=9f2c41b07a3e4d58b1c6e0f2a7d3b915", purpose: "Proves this runner may serve the domain." },
		{ type: "A", name: "apps.northport.dev", value: null, purpose: "The domain itself → the runner's machine (A/AAAA, or a CNAME to it)." },
		{ type: "A", name: "*.apps.northport.dev", value: null, purpose: "Every app under it → the same machine." },
	];
</script>

{#if p.kind === "AccountPanel"}
	<AccountPanel
		user={{ id: "u1", name: "Hannah Lee", email: "hannah@northport.dev" }}
		org={{ id: "o1", name: "Northport Studio", detail: "Admin · Team plan", seats: { used: 7, included: 10 } }}
		onswitch={() => {}}
		orgLinks={[
			{ id: "members", label: "Members", icon: "users", href: "#AccountPanel" },
			{ id: "runners", label: "Runners · 2", icon: "server", href: "#AccountPanel" },
			{ id: "billing", label: "Billing", icon: "key", href: "#AccountPanel" },
			{ id: "settings", label: "Settings", icon: "gear", href: "#AccountPanel" },
		]}
		links={[
			{ id: "profile", label: "Profile and account", icon: "user", href: "#AccountPanel" },
			{ id: "email", label: "Notification settings", icon: "bell", href: "#AccountPanel" },
			{ id: "docs", label: "Docs", icon: "help", href: "#AccountPanel", external: true, divider: true },
			{ id: "feedback", label: "Send feedback", icon: "megaphone" },
		]}
		{theme}
		ontheme={(t) => (theme = t)}
		funThemes={FUN_THEMES.slice(0, 3)}
		{funTheme}
		onfuntheme={(id) => (funTheme = id)}
		onselect={() => {}}
		onsignout={() => {}}
		open={shown}
		ontoggle={(open) => (shown = open)}
	/>
{:else if p.kind === "ContextSwitcher"}
	<ContextSwitcher
		org={{ id: "o1", name: "Northport Studio" }}
		workspace="Asset library"
		phone={p.phone}
		open={shown}
		ontoggle={(open) => (shown = open)}
		orgs={CONTEXT_ORGS}
		workspaces={p.phone ? [] : workspaces}
		allHref="#ContextSwitcher"
		actions={CONTEXT_ACTIONS}
		orgActions={[{ id: "new-org", label: "New organisation", icon: "plus" }]}
		{query}
		onquery={(q) => (query = q)}
		onaction={() => {}}
	/>
{:else if p.kind === "AuthShell"}
	<div class="overflow-hidden rounded-panel border border-line">
		{#if p.variant === "wide"}
			<AuthShell embedded wide homeHref="#AuthShell">
				{#snippet aside()}
					<div class="flex flex-col gap-[4px] pt-[8px] text-small">
						<span class="rounded-panel bg-surface-hover px-[10px] py-[8px] text-fg">Organization</span>
						<span class="px-[10px] py-[8px] text-fg-muted">GitHub</span>
						<span class="px-[10px] py-[8px] text-fg-muted">Storage &amp; history</span>
					</div>
				{/snippet}
				<div class="flex flex-col gap-[14px] rounded-panel border border-line bg-surface p-[24px]">
					<span class="text-h3 font-semibold">Set up your organization</span>
					<TextField label="Organization name" value="Northport" />
					<TextField label="URL" prefix="useyard.app/" mono value="northport" />
				</div>
			</AuthShell>
		{:else if p.variant === "steps"}
			<AuthShell embedded steps homeHref="#AuthShell">
				{#snippet trailing()}Signed in as alex@northport.dev{/snippet}
				<div class="flex flex-col gap-2">
					<span class="text-small text-fg-muted">Step 1 of 2</span>
					<span class="text-h1 font-bold">Choose how Yard looks</span>
					<span class="text-body text-fg-muted">Kept in this browser. Change it any time in Account settings, under Appearance.</span>
				</div>
				<div class="flex items-center gap-2 border-t border-line pt-4">
					<span class="flex-1"></span>
					<Button variant="ghost" size="lg">Skip setup</Button>
					<Button variant="primary" size="lg">Continue</Button>
				</div>
			</AuthShell>
		{:else}
			<AuthShell embedded homeHref="#AuthShell">
				<div class="flex flex-col gap-[8px]">
					<span class="text-h2 font-semibold">Sign in to Yard</span>
					<span class="text-small text-fg-muted">New here? Signing in creates your account.</span>
				</div>
				<TextField size="lg" inset={false} type="email" placeholder="you@company.com" value="" />
				<Button variant="primary" size="lg" full>Continue</Button>
			</AuthShell>
		{/if}
	</div>
{:else if p.kind === "ConnectionCard"}
	<div class="flex max-w-[640px] flex-col gap-[10px]">
		{#if p.loading}
			<ConnectionCard service="GitHub" connected={false} loading />
		{:else if p.connected === false}
			<ConnectionCard service="GitHub" connected={false} hint="Commits, pushes and pull requests are made as you.">
				{#snippet actions()}
					<Button variant="primary" size="sm">Connect GitHub</Button>
					<Button variant="secondary" size="sm">Use a token instead</Button>
				{/snippet}
			</ConnectionCard>
		{:else}
			<ConnectionCard
				service="GitHub"
				connected
				name={p.variant === "Token" ? undefined : "Alex Kim"}
				login="alexkim"
				kind={p.variant === "Token" ? "Token" : "GitHub App"}
				warning={p.warning ? "Your GitHub connection needs to be renewed. Yard can no longer use it: connect again to keep pushing and opening pull requests as you." : undefined}
			>
				{#snippet actions()}
					{#if p.warning}<Button variant="primary" size="sm">Reconnect</Button>{/if}
					<Button variant="ghost" size="sm">Disconnect</Button>
				{/snippet}
			</ConnectionCard>
		{/if}
	</div>
{:else if p.kind === "AgentAccountRow"}
	<div class="flex max-w-[640px] flex-col rounded-panel border border-line bg-surface px-[13px] py-[2px]">
		<AgentAccountRow
			agentName={p.agentName ?? "Claude Code"}
			label={p.label || undefined}
			status={(p.status ?? "active") as "active"}
			auth={(p.auth ?? "login") as "login"}
			active={p.active}
			busy={p.busy}
			pinnedTo={p.pinned ? ["Asset library, Northport"] : []}
			onsignin={() => {}}
			onreplace={() => {}}
			onuse={() => {}}
			onremove={() => {}}
		/>
	</div>
{:else if p.kind === "AgentAddPanel"}
	<div class="flex min-w-0 max-w-[420px] flex-col gap-[10px] rounded-panel border border-line-strong bg-surface p-[16px]">
		<AgentAddPanel
			agentName={p.agentName ?? "Claude Code"}
			keyHint={p.keyHint ?? "An Anthropic API key (sk-ant-…). Usage is billed to that key's account."}
			{apiKey}
			error={p.error || undefined}
			oninput={(v) => (apiKey = v)}
			onsubmit={() => (apiKey = "")}
			onsignin={p.variant === "replace" ? undefined : () => {}}
			oncancel={() => {}}
		/>
	</div>
{:else if p.kind === "AgentLoginPanel"}
	<div class="flex min-w-0 max-w-[420px] flex-col gap-[10px] rounded-panel border border-line-strong bg-surface p-[16px]">
		<AgentLoginPanel
			agentName={login.state.phase === "awaiting_device" ? "Codex" : "Claude Code"}
			state={login.state}
			{code}
			stale={login.stale}
			runnersHref={login.runnersHref}
			oncodechange={(v) => (code = v)}
			onsubmit={() => {}}
			onrestart={() => {}}
			oncancel={() => {}}
			oncopy={() => {}}
		/>
	</div>
{:else if p.kind === "FeedbackDialog"}
	<Button variant="secondary" onclick={() => (shown = true)}>Open feedback</Button>
	{#if shown}
		<FeedbackDialog {...feedback} page="/northport-studio/w/useyard-app/b/brd_v459bzjvmhzvqv2wjtmpy9adew/prototypes/blk_xg1bxvq5q2064274p3dwdbxfxc" onchange={(v) => (feedback = { ...feedback, ...v })} onsubmit={() => (shown = false)} onclose={() => (shown = false)} />
	{/if}
{:else if p.kind === "FeatureCard"}
	<div class="w-[300px]"><FeatureCard eyebrow={p.eyebrow ?? "Board"} title={p.title ?? "Dump context, unstructured"} body={p.body ?? ""} /></div>
{:else if p.kind === "CardRow"}
	<div class="flex w-full max-w-[680px] flex-col gap-[10px]">
		{#if p.variant === "agent"}
			<CardRow title={p.title ?? "Claude Code"} description={p.description ?? "Sign in with your Claude account"}>
				<span class="flex flex-wrap gap-[5px]">
					<Tag>Opus</Tag>
					<Tag>Sonnet</Tag>
				</span>
				{#snippet trailing()}<Button variant="secondary" size="sm">Connect</Button>{/snippet}
			</CardRow>
		{:else}
			<CardRow title={p.title ?? "Asset library"} description={p.description ?? "Archived 3 days ago. A read-only copy is kept for the retention period."}>
				{#snippet trailing()}
					<Button variant="secondary" size="sm">View</Button>
					<Button variant="secondary" size="sm">Recover</Button>
					<Button variant="danger" size="sm">Delete</Button>
				{/snippet}
			</CardRow>
		{/if}
	</div>
{:else if p.kind === "DnsRecordList"}
	<div class="flex max-w-[560px] flex-col gap-[12px]">
		<DnsRecordList records={p.txtOnly ? records.slice(0, 1) : records} oncopy={() => {}} />
	</div>
{:else if p.kind === "DomainStatus"}
	<div class="flex max-w-[560px] flex-col gap-[14px]">
		<DomainStatus
			domain={p.domain ?? "apps.northport.dev"}
			status={(p.status ?? "pending") as "pending"}
			method={p.method && p.method !== "none" ? (p.method as "txt") : null}
			lastError={p.lastError || null}
			graceUntil={p.graceUntil || null}
			checked={p.checked || null}
		/>
	</div>
{/if}
