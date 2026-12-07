<script lang="ts">
	/*
	 * A mod's setup page (plan 04): its `setup.yaml` steps in order, numbered so Report broken can point at one. A secret
	 * step is a box (for the org, by an admin, or for the person); its value is never shown again, only whether it is
	 * set. A test step runs a reading action and shows its answer; a webhook step makes the system's address and shows
	 * its signing secret this once. A mod waiting out a rate limit says until when.
	 */
	import type { ModRunResult, ModSetupDto, ModWebhookCreated, ModWebhookDto } from "@yard/shared/contract";
	import { Button, Icon, Status, Tag, TextField } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		workspaceId: string;
		modId: string;
		canEdit: boolean;
		/** The step a Report broken fix points at: scrolled to and marked. */
		focusStep?: number | null;
		/** The webhooks changed (made here): the Webhooks section reloads. */
		onwebhooks?: () => void;
		/** A project's own mod (`.yard/mods`): the project it lives in. */
		projectId?: string | null;
	}
	let { workspaceId, modId, canEdit, focusStep = null, onwebhooks, projectId = null }: Props = $props();
	const place = $derived(projectId ? { project: projectId } : {});

	let setup = $state.raw<ModSetupDto | null>(null);
	let hooks = $state.raw<ModWebhookDto[]>([]);
	let values = $state<Record<string, string>>({});
	let busy = $state<string | null>(null);
	let tested = $state<Record<string, ModRunResult>>({});
	let shown = $state<Record<string, string>>({});

	const path = $derived({ ws: workspaceId, mod: modId });

	async function load(): Promise<void> {
		try {
			[setup, hooks] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/setup", { params: { path, query: place } })),
				unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path } })).then((r) => r.webhooks),
			]);
		} catch {
			setup = null;
		}
	}

	async function act<T>(key: string, run: () => Promise<T>, done?: string): Promise<T | null> {
		busy = key;
		try {
			const out = await run();
			if (done) toasts.show(done);
			return out;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return null;
		} finally {
			busy = null;
		}
	}

	async function saveSecret(name: string, scope: "org" | "person"): Promise<void> {
		const value = values[name]?.trim();
		if (!value) return;
		const next = await act(`secret:${name}`, () => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/secrets/{name}", { params: { path: { ...path, name }, query: place }, body: { scope, value } })), `${name} is set${scope === "org" ? " for the org" : " for you"}.`);
		if (next) {
			setup = next;
			values[name] = "";
		}
	}

	async function clearSecret(name: string, scope: "org" | "person"): Promise<void> {
		const next = await act(`clear:${name}`, () => unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}/secrets/{name}", { params: { path: { ...path, name }, query: { scope, ...place } } })), `${name} is removed.`);
		if (next) setup = next;
	}

	/** OAuth: the provider's own page signs in, then comes back to this page with `?oauth=connected|failed`. */
	async function connect(provider: string): Promise<void> {
		const next = `${window.location.pathname}${window.location.search}`;
		const out = await act(`oauth:${provider}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/oauth/{provider}/start", { params: { path: { ...path, provider } }, body: { next, ...place } })));
		if (out) window.location.assign(out.url);
	}

	async function disconnect(provider: string): Promise<void> {
		const next = await act(`unlink:${provider}`, () => unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}/oauth/{provider}", { params: { path: { ...path, provider }, query: place } })), "Disconnected.");
		if (next) setup = next;
	}

	async function test(action: string): Promise<void> {
		const out = await act(`test:${action}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mod-actions/{action}/run", { params: { path: { ws: workspaceId, action } }, body: { with: {} } })));
		if (out) tested = { ...tested, [action]: out as ModRunResult };
	}

	async function makeHook(system: string): Promise<void> {
		const made: ModWebhookCreated | null = await act(`hook:${system}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path }, body: { system, scope: "workspace" } })), "The webhook is made: paste its address and secret into the service.");
		if (!made) return;
		hooks = [...hooks, made.webhook];
		if (made.secret) shown = { ...shown, [made.webhook.id]: made.secret };
		onwebhooks?.();
	}

	const copy = (text: string, what: string) => void navigator.clipboard?.writeText(text).then(() => toasts.show(`${what} copied.`));
	const until = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

	$effect(() => {
		void modId;
		void load();
	});
	$effect(() => {
		if (focusStep && setup) document.querySelector(`[data-setup-step="${focusStep}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
	});
</script>

{#if setup && (setup.steps.length || setup.secrets.length || setup.networks.length || setup.oauth.length)}
	<section class="flex flex-col gap-3" aria-labelledby="mod-setup" data-mod-setup>
		<div class="flex flex-wrap items-center gap-2">
			<h2 id="mod-setup" class="m-0 text-h3 font-semibold">Setup</h2>
			{#if setup.secrets.length}
				{@const ready = setup.secrets.filter((s) => s.ready).length}
				<Status tone={ready === setup.secrets.length ? "ok" : "warn"} label={`${ready} of ${setup.secrets.length} key${setup.secrets.length === 1 ? "" : "s"} set`} />
			{/if}
			{#if setup.rateLimitedUntil}<Status tone="warn" label={`Waiting: rate limited until ${until(setup.rateLimitedUntil)}`} />{/if}
		</div>
		{#if setup.networks.length}<p class="m-0 text-small text-fg-muted">Calls out only to {#each setup.networks as host, i (host)}{i ? ", " : ""}<code>{host}</code>{/each}, from this workspace's computer.</p>{/if}
		{#each setup.oauth as o (o.provider)}
			<div class="flex flex-wrap items-center gap-2 rounded-card border border-line p-4" data-mod-oauth={o.provider}>
				<span class="font-semibold">{o.label}</span>
				<Tag>{o.scope === "org" ? "For the org" : "Yours"}</Tag>
				{#if o.connected}<Status tone="ok" label="Connected" />{:else}<Status tone="warn" label="Not connected" />{/if}
				<span class="flex-1"></span>
				{#if o.connected}
					<Button size="sm" variant="ghost" disabled={!o.canConnect} loading={busy === `unlink:${o.provider}`} onclick={() => void disconnect(o.provider)}>Disconnect</Button>
				{:else}
					<Button size="sm" variant="primary" disabled={!o.canConnect} loading={busy === `oauth:${o.provider}`} onclick={() => void connect(o.provider)}>Connect {o.label}</Button>
				{/if}
				{#if !o.canConnect}<p class="m-0 w-full text-small text-fg-muted">Only org admins connect it.</p>{/if}
			</div>
		{/each}
		<ol class="m-0 flex list-none flex-col gap-3 p-0">
			{#each setup.steps as step, i (i)}
				{@const n = i + 1}
				<li class={["flex gap-3 rounded-card border p-4", focusStep === n ? "border-accent" : "border-line"]} data-setup-step={n}>
					<span class="flex size-6 flex-none items-center justify-center rounded-full bg-surface text-small font-semibold text-fg-muted">{n}</span>
					<div class="flex min-w-0 flex-1 flex-col gap-2">
						{#if step.type === "text"}
							<p class="m-0 max-w-[68ch] whitespace-pre-line text-body">{step.text}</p>
						{:else if step.type === "link"}
							<a href={step.url} target="_blank" rel="noopener noreferrer" class="flex w-fit items-center gap-1.5 text-body">{step.label}<Icon name="external" size={16} /></a>
						{:else if step.type === "secret"}
							{@const s = setup.secrets.find((x) => x.name === step.name)}
							{@const scope = s?.scope === "org" ? "org" : "person"}
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-semibold">{step.label ?? step.name}</span>
								<Tag>{s?.scope === "org" ? "For the org" : s?.scope === "member-optional" ? "Yours, or the org's" : "Yours"}</Tag>
								{#if s?.ready}<Status tone="ok" label="Set" />{:else}<Status tone="warn" label="Not set" />{/if}
							</div>
							{#if step.help}<p class="m-0 text-small text-fg-muted">{step.help}</p>{/if}
							<div class="flex flex-wrap items-end gap-2">
								<TextField class="min-w-0 flex-1" type="password" autocomplete="off" ariaLabel={step.name} placeholder={(scope === "org" ? s?.forOrg : s?.forMe) ? "Set. Paste a new one to replace it" : "Paste it here"} value={values[step.name] ?? ""} oninput={(v) => (values[step.name] = v)} onenter={() => void saveSecret(step.name, scope)} />
								<Button size="sm" variant="primary" disabled={!values[step.name]?.trim()} loading={busy === `secret:${step.name}`} onclick={() => void saveSecret(step.name, scope)}>Save</Button>
								{#if scope === "org" ? s?.forOrg : s?.forMe}<Button size="sm" variant="ghost" loading={busy === `clear:${step.name}`} onclick={() => void clearSecret(step.name, scope)}>Remove</Button>{/if}
							</div>
							{#if scope === "org"}<p class="m-0 text-small text-fg-muted">Only org admins set it. Its value is never shown again.</p>{/if}
						{:else if step.type === "test"}
							{@const result = tested[step.action]}
							<div class="flex flex-wrap items-center gap-2">
								<Button size="sm" variant="secondary" loading={busy === `test:${step.action}`} onclick={() => void test(step.action)}>{step.label ?? "Test"}</Button>
								{#if result}<Status tone={result.status === "done" ? "ok" : "danger"} label={result.status === "done" ? "Works" : (result.error ?? "Failed")} />{/if}
								{#if result?.tokens}<span class="text-small text-fg-muted">{result.tokens} tokens ({result.inputTokens ?? 0} in, {result.outputTokens ?? 0} out)</span>{/if}
							</div>
							{#if result?.status === "done" && result.result !== undefined}<pre class="m-0 max-h-40 overflow-auto rounded-control bg-surface p-2 text-small">{JSON.stringify(result.result, null, 2)}</pre>{/if}
						{:else if step.type === "webhook"}
							{@const own = hooks.filter((h) => h.system === step.system)}
							<span class="font-semibold">{step.label ?? `Webhook for ${step.system}`}</span>
							{#if step.help}<p class="m-0 max-w-[68ch] text-small text-fg-muted">{step.help}</p>{/if}
							{#each own as h (h.id)}
								<div class="flex flex-wrap items-center gap-2 text-small">
									<code class="min-w-0 flex-1 truncate rounded-control bg-surface px-2 py-1">{h.url}</code>
									<Button size="xs" variant="ghost" onclick={() => copy(h.url, "The address")}>Copy address</Button>
								</div>
								{#if shown[h.id]}
									<div class="flex flex-wrap items-center gap-2 text-small" data-webhook-secret>
										<span class="text-fg-muted">Secret, shown this once:</span>
										<code class="min-w-0 flex-1 truncate rounded-control bg-surface px-2 py-1">{shown[h.id]}</code>
										<Button size="xs" variant="ghost" onclick={() => copy(shown[h.id]!, "The secret")}>Copy secret</Button>
									</div>
								{/if}
							{/each}
							{#if !own.length}<Button size="sm" variant="secondary" class="w-fit" disabled={!canEdit} loading={busy === `hook:${step.system}`} onclick={() => void makeHook(step.system)}>Make the webhook</Button>{/if}
						{/if}
					</div>
				</li>
			{/each}
		</ol>
	</section>
{/if}
