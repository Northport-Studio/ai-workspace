<script lang="ts">
	/*
	 * A machine's hosting (Settings → Machines → a machine → Hosting): serve the apps it runs, under a domain of its own
	 * (TLS, its DNS records), how many at once, a free subdomain on the edge and how the edge reaches it, and whether it
	 * also takes workspaces. Stateless: the form is the `HostingForm` it is handed; Save and Check DNS are callbacks.
	 */
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, DnsRecordList, DomainStatus, Modal, Select, Skeleton, Switch, TextField } from "@yard/shared/ui";
	import { TLS_OPTIONS, type TlsChoice } from "#lib/format/runner-hosting.ts";
	import type { HostingBusy, HostingForm, RunnerHosting } from "#lib/state/runner-hosting.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		name: string;
		/** Null while it is read. */
		hosting: RunnerHosting | null;
		form: HostingForm | null;
		busy?: HostingBusy;
		error?: string | null;
		oncopy: (text: string) => void;
		onsave: () => void;
		onverify: () => void;
		onclose: () => void;
	}

	let { name, hosting, form, busy = null, error = null, oncopy, onsave, onverify, onclose }: Props = $props();

	const MODES = [
		{ value: "tunnel", label: "Tunnel (no open port)" },
		{ value: "proxy", label: "Proxy to its address" },
	];
	const ORIGIN = { ok: "answers as this machine", unverified: "not checked yet", unreachable: "does not answer as this machine" } as const;
	const edgeName = $derived(hosting?.edgeDomain ?? "yrd.sh");
	const tlsHint = $derived(TLS_OPTIONS.find((o) => o.value === form?.tls)?.hint ?? "");
	const locked = $derived(busy !== null);
</script>

<Modal width={600} label={`Hosting on ${name}`} sheet {onclose} data-hosting-dialog="">
	<DialogHeader title={`Hosting on ${name}`} description="Serve the apps this machine runs at addresses of their own. Team apps still ask for a Yard sign-in." />
	<DialogBody>
		{#if !hosting || !form}
			{#if error}<Alert tone="danger" title="Hosting did not load">{error}</Alert>{:else}<Skeleton width={320} />{/if}
		{:else}
			<div class="p-vstack">
				{#if hosting.supported === false}
					<Alert tone="warning" title="This machine runs an older Yard">Update it first: it does not serve apps yet.</Alert>
				{/if}
				<div class="p-setgroup-body hd-rows">
					<div class="p-setting">
						<div class="p-setting-text"><span class="p-setting-label">Serve apps from this machine</span><div class="p-setting-desc">Off: its apps run but are not reachable from outside</div></div>
						<div class="p-setting-ctl"><Switch label="Serve apps from this machine" checked={form.enabled} disabled={locked} onchange={(v) => (form.enabled = v)} /></div>
					</div>
					<div class={["p-setting", !form.enabled && "is-disabled"]}>
						<div class="p-setting-text"><span class="p-setting-label">Domain</span><div class="p-setting-desc">Apps get <span class="p-mono">&lt;app&gt;.{form.domain.trim() || "apps.example.com"}</span></div></div>
						<div class="p-setting-ctl"><TextField size="sm" mono ariaLabel="Domain" placeholder="apps.example.com" value={form.domain} error={form.errors.domain} disabled={locked} oninput={(v) => (form.domain = v)} /></div>
					</div>
					<div class={["p-setting", !form.enabled && "is-disabled"]}>
						<div class="p-setting-text"><span class="p-setting-label">TLS</span><div class="p-setting-desc">{tlsHint}</div></div>
						<div class="p-setting-ctl"><Select size="sm" label="TLS" hideLabel value={form.tls} options={TLS_OPTIONS} disabled={locked} onchange={(v) => (form.tls = v as TlsChoice)} /></div>
					</div>
					<div class={["p-setting", !form.enabled && "is-disabled"]}>
						<div class="p-setting-text"><span class="p-setting-label">Most apps at once</span><div class="p-setting-desc">Empty: no limit</div></div>
						<div class="p-setting-ctl"><TextField size="sm" ariaLabel="Most apps at once" placeholder="No limit" value={form.maxApps} error={form.errors.maxApps} disabled={locked} oninput={(v) => (form.maxApps = v)} /></div>
					</div>
					{#if !hosting.edge && (hosting.edgeDomain || form.publicSubdomains)}
						<div class={["p-setting", !form.enabled && "is-disabled"]} data-hosting-public>
							<div class="p-setting-text"><span class="p-setting-label">Free subdomain on {edgeName}</span><div class="p-setting-desc">Apps also get <span class="p-mono">&lt;app&gt;-&lt;id&gt;.{edgeName}</span>; the edge only forwards</div></div>
							<div class="p-setting-ctl"><Switch label={`Free subdomain on ${edgeName}`} checked={form.publicSubdomains} disabled={locked} onchange={(v) => (form.publicSubdomains = v)} /></div>
						</div>
						{#if form.publicSubdomains}
							<div class="p-setting" data-hosting-public-mode>
								<div class="p-setting-text">
									<span class="p-setting-label">How the edge reaches it</span>
									<div class="p-setting-desc">
										{#if form.publicMode === "tunnel"}The machine opens a connection out to the edge: no open port{:else if hosting.publicOrigin && hosting.publicOriginStatus}{hosting.publicOrigin} {ORIGIN[hosting.publicOriginStatus]}{:else}The edge connects to its public address over https{/if}
									</div>
								</div>
								<div class="p-setting-ctl"><Select size="sm" label="How the edge reaches it" hideLabel value={form.publicMode} options={MODES} disabled={locked} onchange={(v) => (form.publicMode = v as "proxy" | "tunnel")} /></div>
							</div>
							{#if form.publicMode === "proxy"}
								<div class="p-setting">
									<div class="p-setting-text"><span class="p-setting-label">Its public address</span><div class="p-setting-desc">Where the edge reaches it, such as 203.0.113.7:443</div></div>
									<div class="p-setting-ctl"><TextField size="sm" mono ariaLabel="Its public address" placeholder="203.0.113.7:443" value={form.publicOrigin} error={form.errors.publicOrigin} disabled={locked} oninput={(v) => (form.publicOrigin = v)} /></div>
								</div>
							{/if}
						{/if}
					{/if}
					<div class="p-setting">
						<div class="p-setting-text"><span class="p-setting-label">Takes workspaces too</span><div class="p-setting-desc">Off: a machine that only hosts apps</div></div>
						<div class="p-setting-ctl"><Switch label="Takes workspaces too" checked={form.acceptsWorkspaces} disabled={locked} onchange={(v) => (form.acceptsWorkspaces = v)} /></div>
					</div>
				</div>

				{#if hosting.domain}
					<div class="p-vstack" data-hosting-domain={hosting.domain.status}>
						<DomainStatus domain={hosting.domain.domain} status={hosting.domain.status} method={hosting.domain.method} lastError={hosting.domain.lastError} checked={hosting.domain.lastCheckedAt ? relativeTime(hosting.domain.lastCheckedAt) : null} />
						{#if hosting.domain.status !== "verified"}<DnsRecordList records={hosting.domain.records} {oncopy} />{/if}
					</div>
				{/if}
				{#if error}<Alert tone="danger" title="Not saved">{error}</Alert>{/if}
			</div>
		{/if}
	</DialogBody>
	<DialogFooter>
		{#if hosting?.domain && hosting.domain.status !== "verified"}
			<Button size="sm" variant="ghost" loading={busy === "verify"} disabled={locked} onclick={onverify} data-hosting-verify>Check DNS</Button>
			<span class="p-ml-auto"></span>
		{/if}
		<Button size="sm" variant="ghost" onclick={onclose}>Cancel</Button>
		<Button size="sm" variant="primary" loading={busy === "save"} disabled={!form || !form.dirty || !form.body || locked} onclick={onsave} data-hosting-save>Save</Button>
	</DialogFooter>
</Modal>

<style>
	.hd-rows {
		border: 1px solid var(--line);
		border-radius: var(--r-3);
	}
</style>
