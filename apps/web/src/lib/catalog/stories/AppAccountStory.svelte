<script lang="ts">
	import {
		AgentAddPanel,
		AgentLoginPanel,
		AuthShell,
		Button,
		DnsRecordList,
		DomainStatus,
		FeedbackDialog,
		Tag,
		TextField,
		type AgentLoginView,
		type FeedbackKind,
	} from "@yard/shared/ui";
	import { dnsRecords } from "./fixtures.ts";

	let p: {
		kind?: string;
		variant?: string;
		open?: boolean;
		agentName?: string;
		status?: string;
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
	let apiKey = $state("");
	let code = $state("");
	let feedback = $state<{ kind: FeedbackKind; title: string; body: string }>({ kind: "bug", title: "", body: "" });
	$effect(() => {
		feedback = { kind: (p.feedbackKind ?? "bug") as FeedbackKind, title: p.title ?? "", body: p.body ?? "" };
	});

	const loginUrl = "https://claude.ai/oauth/authorize?code=true&client_id=9d1c250a";
	const loginStates: Record<string, { state: AgentLoginView; stale?: boolean; runnersHref?: string }> = {
		starting: { state: { phase: "starting", url: null, userCode: null, error: null } },
		awaiting_code: { state: { phase: "awaiting_code", url: loginUrl, userCode: null, error: null } },
		"verifying (stale)": { state: { phase: "verifying", url: loginUrl, userCode: null, error: null }, stale: true },
		awaiting_device: { state: { phase: "awaiting_device", url: "https://auth.openai.com/codex/device", userCode: "QK7M-2XWP", error: null } },
		authorized: { state: { phase: "authorized", url: null, userCode: null, error: null } },
		expired: { state: { phase: "expired", url: null, userCode: null, error: "The sign-in took too long. Start again." } },
		"error, other computers": {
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
		"error, no computer": { state: { phase: "error", url: null, userCode: null, error: "Signing in needs a computer, and none of yours is online." }, runnersHref: "#AgentLoginPanel" },
	};
	const login = $derived(loginStates[p.phase ?? "awaiting_code"] ?? loginStates.awaiting_code!);

	const records = dnsRecords("apps.northport.dev", "9f2c41b07a3e4d58b1c6e0f2a7d3b915");
</script>

{#if p.kind === "AuthShell"}
	<div class="overflow-hidden rounded-(--r-3) border border-line">
		{#if p.variant === "wide"}
			<AuthShell embedded wide homeHref="#AuthShell">
				{#snippet aside()}
					<div class="flex flex-col gap-[4px] pt-[8px] text-(length:--text-sm)/(--lh)">
						<span class="rounded-(--r-3) bg-(--hover) px-[10px] py-[8px] text-fg">Organization</span>
						<span class="px-[10px] py-[8px] text-(--text-2)">GitHub</span>
						<span class="px-[10px] py-[8px] text-(--text-2)">Storage &amp; history</span>
					</div>
				{/snippet}
				<div class="flex flex-col gap-[14px] rounded-(--r-3) border border-line bg-(--panel) p-[24px]">
					<span class="text-h3 font-semibold">Set up your organization</span>
					<TextField label="Organization name" value="Northport" />
					<TextField label="URL" prefix="useyard.app/" mono value="northport" />
				</div>
			</AuthShell>
		{:else if p.variant === "steps"}
			<AuthShell embedded steps homeHref="#AuthShell">
				{#snippet trailing()}Signed in as alex@northport.dev{/snippet}
				<div class="flex flex-col gap-2">
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Step 1 of 2</span>
					<span class="text-h1 font-bold">Choose how Yard looks</span>
					<span class="text-(length:--text-md)/(--lh) text-(--text-2)">Kept in this browser. Change it any time in Account settings, under Appearance.</span>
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
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">New here? Signing in creates your account.</span>
				</div>
				<TextField size="lg" inset={false} type="email" placeholder="you@company.com" value="" />
				<Button variant="primary" size="lg" full>Continue</Button>
			</AuthShell>
		{/if}
	</div>
{:else if p.kind === "AgentAddPanel"}
	<div class="flex min-w-0 max-w-[420px] flex-col gap-[10px] rounded-(--r-3) border border-line-strong bg-(--panel) p-[16px]">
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
	<div class="flex min-w-0 max-w-[420px] flex-col gap-[10px] rounded-(--r-3) border border-line-strong bg-(--panel) p-[16px]">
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
