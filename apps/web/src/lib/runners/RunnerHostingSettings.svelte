<script lang="ts">
	import { Banner, Button, DnsRecordList, DomainStatus, Segmented, Select, SettingRow, SettingsSection, Status, TextField, Toggle } from "@yard/shared/ui";
	import HostingDoctor from "./HostingDoctor.svelte";
	import { behindDocs, hostingStateLines, LISTEN_EXAMPLE, listenHint, listenSuggestion, portTaken, proxyConfigStale, rememberCopiedUpstream, TLS_OPTIONS } from "#lib/format/runner-hosting.ts";
	import type { HostingBusy, HostingDoctorReport, HostingForm, ProxyFlavor, RunnerHosting, RunnerProxyConfig, RunnerRouteCheck } from "#lib/state/runner-hosting.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		hosting: RunnerHosting;
		form: HostingForm;
		busy?: HostingBusy;
		error?: string | null;
		/** An official runner, set up by instance admins: it is the public edge (forwards only) or hosts customers' apps (official hosting), never both. */
		official?: boolean;
		oncopy: (text: string) => void;
		onsave: () => void;
		onverify: () => void;
		onedge?: (edge: boolean) => void;
		onvouch?: () => void;
		/** "Add a domain": another domain for this runner; resolves to whether it was taken. Without it the list is read only. */
		onadddomain?: (domain: string) => Promise<boolean>;
		onremovedomain?: (domain: string) => void;
		/** Behind another proxy: the config to paste into it (from the saved settings), the flavor shown, and "Test route". */
		proxyConfig?: RunnerProxyConfig | null;
		flavor?: ProxyFlavor;
		upstream?: "loopback" | "bridge";
		route?: RunnerRouteCheck | null;
		onflavor?: (flavor: ProxyFlavor) => void;
		onupstream?: (upstream: "loopback" | "bridge") => void;
		ontestroute?: () => void;
		/** The hosting doctor: the last report, what Apply wrote, and its two actions. */
		doctor?: HostingDoctorReport | null;
		applied?: string[];
		ondoctor?: () => void;
		onapplydoctor?: () => void;
		/** In the runner settings' Hosting tab: titled sections (Hosting, Domains, Proxy) instead of one column of rows. */
		sections?: boolean;
	}

	let { hosting, form, busy = null, error = null, official = false, oncopy, onsave, onverify, onedge, onvouch, onadddomain, onremovedomain, proxyConfig = null, flavor = "traefik", upstream = "loopback", route = null, onflavor, onupstream, ontestroute, doctor = null, applied = [], ondoctor, onapplydoctor, sections = false }: Props = $props();

	/** The runner's other domains, beside the default one above. */
	const more = $derived(hosting.domains.flatMap((d) => (d && d.domain !== hosting.domain?.domain ? [d] : [])));
	let adding = $state(false); // ui-state: the add-domain field is open
	let another = $state(""); // ui-state: the new domain's draft
	async function addDomain() {
		const domain = another.trim().toLowerCase();
		if (!domain || !onadddomain) return;
		if (await onadddomain(domain)) {
			another = "";
			adding = false;
		}
	}

	const FLAVORS = [
		{ value: "traefik", label: "Coolify / Traefik" },
		{ value: "nginx", label: "nginx" },
		{ value: "caddy", label: "Caddy" },
	];
	const UPSTREAMS = [
		{ value: "loopback", label: "Same machine (127.0.0.1)" },
		{ value: "bridge", label: "Proxy in a container (Docker bridge)" },
	];
	const behind = $derived(form.tls === "behind");
	const tlsHint = $derived(TLS_OPTIONS.find((o) => o.value === form.tls)?.hint ?? "");
	const behindState = $derived(hosting.state?.behindProxy ?? null);
	/** A custom domain, typed or saved: a free subdomain is not the way out of a taken port. */
	const hasDomain = $derived(!!form.domain.trim() || !!hosting.domain?.domain);

	const MODES = [
		{ value: "tunnel", label: "Tunnel (no open port)" },
		{ value: "proxy", label: "Proxy to this address" },
	];
	const ORIGIN = { ok: "answers as this computer", unverified: "not checked yet", unreachable: "does not answer as this computer" } as const;

	const savedDomain = $derived(hosting.domain?.domain ?? "");
	/** The typed domain is the one saved: its status and records apply. */
	const domainShown = $derived(!!hosting.domain && form.domain.trim().toLowerCase() === savedDomain);
	const lines = $derived(hostingStateLines(hosting));
	const taken = $derived(portTaken(hosting));
	/** The runner's own address in use (what the Coolify route must point at), and the next free one when the saved one is taken. */
	const actualListen = $derived(hosting.state?.behindProxy?.upstream ?? hosting.state?.listen ?? hosting.listen ?? null);
	const suggestion = $derived(listenSuggestion(hosting));
	const fileKey = $derived(proxyConfig?.path ?? "yard");
	/** The file was copied for another address than the runner listens on now (the port changed). */
	const stale = $derived(proxyConfigStale(fileKey, proxyConfig?.upstream ?? null));
	let dismissedStale = $state(false); // ui-state: the stale notice was dismissed
	const copyConfig = (text: string) => {
		if (proxyConfig?.upstream) rememberCopiedUpstream(fileKey, proxyConfig.upstream);
		dismissedStale = true;
		oncopy(text);
	};
	const edgeName = $derived(hosting.edgeDomain ?? "yrd.sh");
	/** The public edge: it forwards only, so the settings for running apps do not apply. */
	const edge = $derived(official && hosting.edge);
	const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);
</script>

{#snippet toggles()}
	{#if official && (hosting.edge || !hosting.enabled)}
		<SettingRow label="Public edge" description="This official computer forwards free subdomains ({edgeName}) to customers' computers, through their tunnels or to their addresses. It runs no apps and takes no workspaces. One edge per instance.">
			<Toggle checked={hosting.edge} label="Make this computer the public edge" disabled={busy !== null || form.enabled !== hosting.enabled} onchange={(v) => onedge?.(v)} />
		</SettingRow>
	{/if}
	{#if !edge}
		<SettingRow
			label={official ? "Official hosting" : "Hosting"}
			description={official
				? "Run apps of every organization this computer's tier allows: workspaces on it, and those that pick it on their Apps page. Needs Docker. Apps of different organizations share this machine, each on its own network."
				: sections
					? "Its address is internet-facing: for workspaces you would rather keep apart, use a hosting-only computer."
					: "Run apps of workspaces on this machine, behind a proxy it sets up by itself (Traefik, routes, certificates). Needs Docker. Its address is internet-facing: for workspaces you would rather keep apart, use a hosting-only computer."}
		>
			<Toggle checked={form.enabled} label="Turn hosting on" disabled={busy !== null} onchange={(v) => (form.enabled = v)} />
		</SettingRow>
		{#if form.enabled}
			<SettingRow label="Use for workspaces" description="Off: a hosting-only computer. It runs apps and takes no workspaces, so the proxy never shares a machine with workspace files.">
				<Toggle checked={form.acceptsWorkspaces} label="Use this computer for workspaces too" disabled={busy !== null} onchange={(v) => (form.acceptsWorkspaces = v)} />
			</SettingRow>
		{/if}
	{/if}
{/snippet}

{#snippet domainBlocks()}
	<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-hosting-domain>
		<div class="flex flex-col gap-0.5">
			<span class="text-(length:--text-md)/(--lh) font-medium">{edge ? "Edge domain" : "Domain"}</span>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">
				{edge ? `Free subdomains are <label>.${savedDomain || "<domain>"}.` : "Optional. A workspace's app gets <app>-<workspace>.<domain> and a project's preview <app>-<project>-<repo>.<domain>, once Yard has seen the TXT record below: nobody can use a domain they do not control."}
			</span>
		</div>
		<div class="flex flex-wrap items-start gap-[6px]">
			<TextField size="sm" mono class="min-w-[220px] flex-1" placeholder="apps.example.com" value={form.domain} error={form.errors.domain} oninput={(v) => (form.domain = v)} />
			{#if domainShown && hosting.domain?.status !== "verified"}
				<Button variant="secondary" size="sm" loading={busy === "verify"} disabled={busy !== null || form.dirty} onclick={onverify}>Verify</Button>
			{/if}
			{#if official && onvouch && domainShown && hosting.domain?.status !== "verified"}
				<Button variant="ghost" size="sm" loading={busy === "vouch"} disabled={busy !== null} onclick={onvouch}>Mark verified</Button>
			{/if}
		</div>
		{#if domainShown && hosting.domain}
			<DomainStatus domain={hosting.domain.domain} status={hosting.domain.status} method={hosting.domain.method} lastError={hosting.domain.lastError} graceUntil={date(hosting.domain.graceUntil)} checked={hosting.domain.lastCheckedAt ? relativeTime(hosting.domain.lastCheckedAt) : null} />
			<DnsRecordList records={hosting.domain.records} {oncopy} />
		{:else if form.domain.trim() && !form.errors.domain}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-hosting-domain-unsaved>Save to get the DNS records to create for it.</span>
		{/if}
	</div>

	{#if !edge && hosting.domain && (more.length || onadddomain)}
		<!-- A runner can have several domains: each verified one serves apps, and a workspace picks which on its Apps page. -->
		<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-hosting-more-domains={more.length}>
			<div class="flex flex-wrap items-center gap-3">
				<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
					<span class="text-(length:--text-md)/(--lh) font-medium">More domains</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Each verified domain serves apps too. A workspace picks the one its apps are under on its Apps page; the one above is the default.</span>
				</div>
				{#if onadddomain && !adding && !sections}
					<span data-add-domain><Button variant="secondary" size="sm" disabled={busy !== null} onclick={() => (adding = true)}>Add a domain</Button></span>
				{/if}
			</div>
			{#each more as d (d.domain)}
				<div class="flex flex-col gap-[8px] border-t border-line pt-[10px]" data-hosting-domain-row={d.domain}>
					<div class="flex flex-wrap items-start gap-2">
						<div class="min-w-0 flex-1"><DomainStatus domain={d.domain} status={d.status} method={d.method} lastError={d.lastError} graceUntil={date(d.graceUntil)} checked={d.lastCheckedAt ? relativeTime(d.lastCheckedAt) : null} /></div>
						{#if d.status !== "verified"}<Button variant="secondary" size="sm" loading={busy === "verify"} disabled={busy !== null} onclick={onverify}>Verify</Button>{/if}
						{#if onremovedomain}<Button variant="ghost" size="sm" disabled={busy !== null} onclick={() => onremovedomain(d.domain)}>Remove</Button>{/if}
					</div>
					{#if d.status !== "verified"}<DnsRecordList records={d.records} {oncopy} />{/if}
				</div>
			{/each}
			{#if adding}
				<div class="flex flex-wrap items-start gap-[6px] border-t border-line pt-[10px]" data-add-domain-form>
					<TextField size="sm" mono class="min-w-[220px] flex-1" placeholder="apps.example.org" value={another} oninput={(v) => (another = v)} />
					<Button variant="secondary" size="sm" loading={busy === "domain"} disabled={busy !== null || !another.trim()} onclick={() => void addDomain()}>Add</Button>
					<Button variant="ghost" size="sm" disabled={busy !== null} onclick={() => ((adding = false), (another = ""))}>Cancel</Button>
				</div>
			{/if}
		</div>
	{/if}

{/snippet}

{#snippet proxyBlocks()}
	<div class="grid grid-cols-2 gap-[8px] max-[480px]:grid-cols-1">
		<div class="flex flex-col gap-[4px]" data-hosting-tls={form.tls}>
			<Select label="TLS" full value={form.tls} options={TLS_OPTIONS} disabled={busy !== null} onchange={(v) => (form.tls = v as typeof form.tls)} />
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{tlsHint}</span>
		</div>
		{#if !edge}
			<TextField size="sm" label="Max apps" placeholder="20" value={form.maxApps} error={form.errors.maxApps} hint="Empty: what the machine offers" oninput={(v) => (form.maxApps = v)} />
		{/if}
		{#if official && !edge}
			<span data-hosting-max-per-org><TextField size="sm" label="Max apps per organization" placeholder="No cap" value={form.maxAppsPerOrg} error={form.errors.maxAppsPerOrg} hint="Keeps one organization from filling this shared computer" oninput={(v) => (form.maxAppsPerOrg = v)} /></span>
		{/if}
		<div class="col-span-2 max-[480px]:col-span-1" data-hosting-listen={hosting.state?.listenFrom ?? ""}>
			<TextField size="sm" mono label="Listen address" placeholder={actualListen ?? LISTEN_EXAMPLE} value={form.listen} error={form.errors.listen} hint={listenHint(hosting)} disabled={busy !== null} oninput={(v) => (form.listen = v)} />
		</div>
	</div>

	{#if behindState && !edge}
		<div data-hosting-behind-detected={behindState.owner}>
			<Banner tone="info">
				<span>Found <span class="font-mono">{behindState.owner}</span> on the port, so this computer went behind it by itself: it listens on <span class="font-mono">{behindState.upstream}</span>, TLS is off here and it takes no port 80. <a class="underline" href={behindDocs("detect")}>How this works</a></span>
			</Banner>
		</div>
	{:else if taken && !edge}
		<!-- Another proxy holds the port (Coolify's coolify-proxy, Caddy, nginx): one click runs this one behind it. -->
		<div data-hosting-port-taken={taken.holder}>
			<Banner tone="amber">
				<span class="flex flex-col items-start gap-[8px]">
					<span>Port {taken.port} is held by <span class="font-mono">{taken.holder}</span>, so the proxy cannot start. Run this computer behind it: it listens on {#if actualListen}<span class="font-mono">{actualListen}</span>{:else}the first free local port from 8443, which it then keeps,{/if} with TLS off, and {taken.holder} passes your domain on to it.{!hasDomain && hosting.edgeDomain ? ` Without a domain of your own, a free subdomain on ${edgeName} (tunnel, no open port) works too.` : ""} <a class="underline" href={behindDocs("detect")}>Read how</a></span>
					{#if !(behind && form.listen.trim() === (suggestion ?? ""))}
						<Button variant="secondary" size="sm" disabled={busy !== null} onclick={() => form.moveOffTakenPort(!hasDomain && !!hosting.edgeDomain, suggestion)}>{suggestion ? `Use ${suggestion}` : "Run behind another proxy"}</Button>
					{:else if form.dirty}
						<span>Save hosting to apply it; the computer picks it up without a restart.</span>
					{/if}
				</span>
			</Banner>
		</div>
	{/if}

	{#if behind && !edge}
		<!-- What to put in the other proxy: generated for the verified domains and the address this runner listens on. -->
		<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-hosting-behind>
			<div class="flex flex-col gap-0.5">
				<span class="text-(length:--text-md)/(--lh) font-medium">Behind another proxy</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The other proxy keeps ports 80 and 443 and the certificates; it sends every name under your domain to this computer, which listens only on a private address. Paste this into it. <a class="underline" href={behindDocs("snippet")}>Details</a></span>
			</div>
			<div class="max-w-full overflow-x-auto"><Segmented items={FLAVORS} value={flavor} onchange={(v) => onflavor?.(v as ProxyFlavor)} label="Which proxy" /></div>
			{#if proxyConfig?.bridgeUpstream && flavor === "traefik"}
				<div class="max-w-full overflow-x-auto"><Segmented items={UPSTREAMS} value={upstream} onchange={(v) => onupstream?.(v as "loopback" | "bridge")} label="Where the proxy runs" /></div>
				{#if upstream === "loopback"}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">A proxy in a container (Coolify's) cannot reach this machine's 127.0.0.1: pick the Docker bridge address, and make this computer listen on it.</span>{/if}
			{/if}
			{#if stale && !dismissedStale && !proxyConfig?.error}
				<div data-hosting-config-stale>
					<Banner tone="amber">
						<span>This computer now listens on <span class="font-mono">{proxyConfig?.upstream}</span>, so the file you saved in the proxy earlier is stale and sends traffic to the old port. Copy the updated file below and replace it. <a class="underline" href={behindDocs("snippet")}>Details</a></span>
					</Banner>
				</div>
			{/if}
			{#if proxyConfig?.error}
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-hosting-behind-error>{proxyConfig.error}</span>
			{:else if proxyConfig?.text}
				{#if proxyConfig.path}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Save as <span class="font-mono">{proxyConfig.path}</span> for {proxyConfig.domains.join(", ")} (upstream <span class="font-mono">{proxyConfig.upstream}</span>).</span>{/if}
				<pre class="max-h-[320px] overflow-auto rounded-(--r-3) border border-line bg-bg px-3 py-2 font-mono text-(length:--text-sm)/(--lh)" data-hosting-snippet={flavor}>{proxyConfig.text}</pre>
				<div><Button variant="secondary" size="sm" onclick={() => copyConfig(proxyConfig!.text)}>Copy</Button></div>
			{/if}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-hosting-one-runner-note>One wildcard domain maps to exactly one computer. A second computer on the same server needs its own listen port, its own file{proxyConfig?.path ? "" : " (yard-<runner>.yaml)"} and its own domain or subdomain zone, such as <span class="font-mono">b.{savedDomain || "example.com"}</span>. <a class="underline" href={behindDocs("several")}>Several computers on one server</a></span>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-hosting-wildcard-note>
				{#if form.tls === "behind" && hosting.tls === "http01"}Wildcard certificates need DNS-01 on the other proxy; HTTP-01 only gets one name at a time.{" "}{/if}Issue a certificate for <span class="font-mono">{savedDomain || "your domain"}</span> and <span class="font-mono">*.{savedDomain || "your domain"}</span> there with the DNS-01 challenge. <a class="underline" href={behindDocs("wildcard")}>Why and how</a>
			</span>
			{#if ontestroute}
				<div class="flex flex-wrap items-center gap-[8px]">
					<Button variant="secondary" size="sm" loading={busy === "route"} disabled={busy !== null || !savedDomain} onclick={ontestroute}>Test route</Button>
					{#if route}
						<span class="text-(length:--text-sm)/(--lh) {route.ok ? 'text-ok-text' : 'text-danger-text'}" data-hosting-route={route.cause}>{route.message}{route.fix ? ` ${route.fix}` : ""} <a class="underline" href={behindDocs("doctor")}>Doctor</a>{#if !route.ok && doctor && doctor.checks.some((c) => c.status === "fail")} Detected: {doctor.checks.find((c) => c.status === "fail")?.reason}{/if}</span>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	{#if ondoctor && hosting.enabled}
		<HostingDoctor report={doctor} {busy} {applied} {ondoctor} onapply={onapplydoctor} />
	{/if}

	{#if !edge && (hosting.edgeDomain || form.publicSubdomains)}
		<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-hosting-public>
			<div class="flex flex-wrap items-center gap-3.5">
				<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
					<span class="text-(length:--text-md)/(--lh) font-medium">Free subdomain on {edgeName}</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Apps also get <span class="font-mono">&lt;app&gt;-&lt;id&gt;.{edgeName}</span>, without a domain of your own. The edge only forwards: the apps still run here. Team apps still ask for a Yard sign-in.</span>
				</div>
				<Toggle checked={form.publicSubdomains} label="Free subdomain on {edgeName}" disabled={busy !== null} onchange={(v) => (form.publicSubdomains = v)} />
			</div>
			{#if form.publicSubdomains}
				<div class="max-w-full overflow-x-auto"><Segmented items={MODES} value={form.publicMode} onchange={(v) => (form.publicMode = v as "proxy" | "tunnel")} label="How the edge reaches this computer" /></div>
				{#if form.publicMode === "tunnel"}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">This computer opens a connection out to the edge. No open port, no domain.</span>
				{:else}
					<TextField size="sm" mono label="This computer's public address" placeholder="203.0.113.7:443" value={form.publicOrigin} error={form.errors.publicOrigin} hint="The edge connects here over https, trusts only this computer's certificate, and signs every request; anything else is refused." oninput={(v) => (form.publicOrigin = v)} />
					{#if hosting.publicOrigin && hosting.publicOriginStatus}
						<span class="text-(length:--text-sm)/(--lh) {hosting.publicOriginStatus === 'ok' ? 'text-ok-text' : hosting.publicOriginStatus === 'unreachable' ? 'text-danger-text' : 'text-(--text-2)'}" data-hosting-origin={hosting.publicOriginStatus}>
							{hosting.publicOrigin} {ORIGIN[hosting.publicOriginStatus]}{hosting.publicOriginError ? ` (${hosting.publicOriginError})` : ""}
						</span>
					{/if}
				{/if}
			{/if}
		</div>
	{/if}

	{#if lines.length}
		<div class="flex flex-col gap-[6px] rounded-(--r-3) border border-line bg-bg px-4 py-3" data-hosting-state>
			<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">On the machine</span>
			{#each lines as line (line.label)}
				<div class="flex min-w-0 flex-wrap items-baseline gap-x-[10px] gap-y-[2px] text-(length:--text-sm)/(--lh)">
					<span class="w-[92px] flex-none text-(--text-2)">{line.label}</span>
					{#if line.tone === "neutral"}<span class="min-w-0 flex-1 break-words text-fg">{line.value}</span>{:else}<Status variant="plain" label={line.value} tone={line.tone} />{/if}
				</div>
			{/each}
			{#each hosting.state?.problems ?? [] as problem (problem.kind + (problem.network ?? ""))}
				<div class="flex flex-col gap-[2px] text-(length:--text-sm)/(--lh)" data-hosting-problem={problem.kind}>
					<span class="text-fg">{problem.message}</span>
					<code class="break-all text-(--text-2)">{problem.fix}</code>
				</div>
			{/each}
			{#if hosting.state?.lastError && !edge}
				<a class="text-(length:--text-sm)/(--lh) text-accent-text underline" href={behindDocs("doctor")} data-hosting-docs-link>Hosting behind Coolify or another proxy: causes and fixes</a>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet addDomainButton()}
	{#if onadddomain && hosting.domain && !adding}
		<span data-add-domain><Button variant="secondary" size="sm" disabled={busy !== null} onclick={() => (adding = true)}>Add a domain</Button></span>
	{/if}
{/snippet}

<!-- A runner's Hosting: apps of workspaces run on this machine behind its own proxy, under a verified domain or a free subdomain on the edge. -->
<div class="flex flex-col {sections ? 'gap-[20px]' : 'gap-[10px]'}" data-runner-hosting-settings data-hosting-enabled={hosting.enabled}>
	{#if sections && !edge}
		<SettingsSection title="Hosting" description="Run apps of workspaces on this machine, behind a proxy it sets up by itself (Traefik, routes, certificates). Needs Docker.">
			{@render toggles()}
		</SettingsSection>
		{#if form.enabled}
			<SettingsSection title="Domains" description="Where apps get their addresses. Nobody can use a domain they do not control: Yard waits for its TXT record." aside={addDomainButton}>
				{@render domainBlocks()}
			</SettingsSection>
			<SettingsSection title="Proxy" description="How the proxy on this machine serves the apps: certificates, how many apps, where it listens.">
				{@render proxyBlocks()}
			</SettingsSection>
		{/if}
	{:else}
		{@render toggles()}
		{#if form.enabled || edge}
			{@render domainBlocks()}
			{@render proxyBlocks()}
		{/if}
	{/if}

	{#if error}<Banner tone="red">{error}</Banner>{/if}

	<div class="flex justify-end">
		<Button variant="secondary" size="sm" loading={busy === "save"} disabled={busy !== null || !form.dirty || !form.body} onclick={onsave}>Save hosting</Button>
	</div>
</div>
