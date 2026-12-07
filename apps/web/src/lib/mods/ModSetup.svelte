<script lang="ts">
	/*
	 * A mod's setup page (plan 04): its `setup.yaml` steps in order, numbered so Report broken can point at one. A secret
	 * step is a box (for the org, by an admin, or for the person); its value is never shown again, only whether it is
	 * set. A test step runs a reading action and shows its answer; a webhook step makes the system's address and shows
	 * its signing secret this once. A mod waiting out a rate limit says until when. Laid out as the prototype's
	 * `mod-setup`: "What this mod needs", a tick on each step that is done, and Setting up · 2 of 4 while some are not.
	 * Logic: `mod-setup.svelte.ts`.
	 */
	import { Button, Icon, Segmented, Status, Tag, TextField } from "@yard/shared/ui";
	import type { ModSetupState } from "./mod-setup.svelte.ts";

	interface Props {
		/** The mod's setup, made and loaded by the page. */
		model: ModSetupState;
		canEdit: boolean;
		/** The step a Report broken fix points at: scrolled to and marked. */
		focusStep?: number | null;
		/** The webhooks changed (made here): the Webhooks section reloads. */
		onwebhooks?: () => void;
	}
	let { model, canEdit, focusStep = null, onwebhooks }: Props = $props();
	const setup = $derived(model.setup);
	const hooks = $derived(model.hooks);
	const busy = $derived(model.busy);
	const progress = $derived(model.progress);

	async function makeHook(system: string): Promise<void> {
		if (await model.makeHook(system)) onwebhooks?.();
	}

	/** Whose a key is: written in mod.json (`needs`), so shown, not changed, here. */
	const WHOSE = [
		{ value: "org", label: "Org" },
		{ value: "member", label: "Each member" },
	];
	const until = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

	$effect(() => {
		if (focusStep && setup) document.querySelector(`[data-setup-step="${focusStep}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
	});
</script>

{#if setup && (setup.steps.length || setup.secrets.length || setup.networks.length || setup.oauth.length)}
	<section class="flex flex-col gap-3" aria-labelledby="mod-setup" data-mod-setup>
		<div class="flex flex-wrap items-center gap-2">
			<h2 id="mod-setup" class="m-0 text-h3 font-semibold">What this mod needs</h2>
			{#if progress.total}
				<Status tone={progress.done === progress.total ? "ok" : "info"} label={progress.done === progress.total ? "Set up" : `Setting up · ${progress.done} of ${progress.total}`} />
			{/if}
			<span class="ml-auto text-small text-fg-muted">written into the mod, so every copy of it asks the same</span>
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
					<Button size="sm" variant="ghost" disabled={!o.canConnect} loading={busy === `unlink:${o.provider}`} onclick={() => void model.disconnect(o.provider)}>Disconnect</Button>
				{:else}
					<Button size="sm" variant="primary" disabled={!o.canConnect} loading={busy === `oauth:${o.provider}`} onclick={() => void model.connect(o.provider)}>Connect {o.label}</Button>
				{/if}
				{#if !o.canConnect}<p class="m-0 w-full text-small text-fg-muted">Only org admins connect it.</p>{/if}
			</div>
		{/each}
		<ol class="m-0 flex list-none flex-col gap-3 p-0">
			{#each setup.steps as step, i (i)}
				{@const n = i + 1}
				{@const done = model.stepDone(i)}
				<li class={["flex gap-3 rounded-card border p-4", focusStep === n ? "border-accent" : "border-line"]} data-setup-step={n} data-done={done ? "" : undefined}>
					{#if done}
						<span class="flex size-6 flex-none items-center justify-center rounded-full bg-ok-bg text-ok-text"><Icon name="check" size={16} /><span class="sr-only">Done</span></span>
					{:else}
						<span class="flex size-6 flex-none items-center justify-center rounded-full bg-bg-subtle text-small font-semibold text-fg-muted">{n}</span>
					{/if}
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
								{#if s?.ready}<Status tone="ok" label="Set" />{:else}<Status tone="warn" label="Not set" />{/if}
								<span class="ml-auto"><Segmented items={WHOSE} value={s?.scope === "org" ? "org" : "member"} onchange={() => {}} role="radio" size="sm" disabled label={`Whose ${step.name} is`} /></span>
							</div>
							<p class="m-0 text-small text-fg-muted">{s?.scope === "org" ? "One for the org." : s?.scope === "member-optional" ? "Each member may add their own; runs without one use the org's." : "Each member adds their own, so the service shows who did what."} Stored as <code>{step.name}</code> and never shown to agents.</p>
							{#if step.help}<p class="m-0 text-small text-fg-muted">{step.help}</p>{/if}
							<div class="flex flex-wrap items-end gap-2">
								<TextField class="min-w-0 flex-1" type="password" autocomplete="off" ariaLabel={step.name} placeholder={(scope === "org" ? s?.forOrg : s?.forMe) ? "Set. Paste a new one to replace it" : "Paste it here"} value={model.values[step.name] ?? ""} oninput={(v) => model.type(step.name, v)} onenter={() => void model.saveSecret(step.name, scope)} />
								<Button size="sm" variant="primary" disabled={!model.values[step.name]?.trim()} loading={busy === `secret:${step.name}`} onclick={() => void model.saveSecret(step.name, scope)}>Save</Button>
								{#if scope === "org" ? s?.forOrg : s?.forMe}<Button size="sm" variant="ghost" loading={busy === `clear:${step.name}`} onclick={() => void model.clearSecret(step.name, scope)}>Remove</Button>{/if}
							</div>
							{#if scope === "org"}<p class="m-0 text-small text-fg-muted">Only org admins set it. Its value is never shown again.</p>{/if}
						{:else if step.type === "test"}
							{@const result = model.tested[step.action]}
							<div class="flex flex-wrap items-center gap-2">
								<Button size="sm" variant="secondary" loading={busy === `test:${step.action}`} onclick={() => void model.test(step.action)}>{step.label ?? "Test"}</Button>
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
									<Button size="xs" variant="ghost" onclick={() => model.copy(h.url, "The address")}>Copy address</Button>
								</div>
								{#if model.shown[h.id]}
									<div class="flex flex-wrap items-center gap-2 text-small" data-webhook-secret>
										<span class="text-fg-muted">Secret, shown this once:</span>
										<code class="min-w-0 flex-1 truncate rounded-control bg-surface px-2 py-1">{model.shown[h.id]}</code>
										<Button size="xs" variant="ghost" onclick={() => model.copy(model.shown[h.id]!, "The secret")}>Copy secret</Button>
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
