<script lang="ts">
	/*
	 * A mod's setup page (plan 04): its `setup.yaml` steps in order, numbered so Report broken can point at one. A secret
	 * step is a box (for the org, by an admin, or for the person); its value is never shown again, only whether it is
	 * set. A test step runs a reading action and shows its answer; a webhook step makes the system's address and shows
	 * its signing secret this once. A mod waiting out a rate limit says until when. Laid out as the prototype's
	 * `mod-setup`: "What this mod needs", a tick on each step that is done, and Setting up · 2 of 4 while some are not.
	 * A field step (the Jira site) shows what is kept with Change, or its boxes; a mapping step (which statuses mean
	 * what) shows `To Do → Ready to start · …`, or one row per value with what it maps to. A webhook step says it is
	 * waiting for a test event until the service sends one (the setup asks again while it waits), then when it came.
	 * After a change asked each member for more (a key of their own, a sign-in with more scopes), Needs more access
	 * leads, with Re-authorise mine; a key asked again says so on its step.
	 * Logic: `mod-setup.svelte.ts`.
	 */
	import { Button, Icon, Segmented, Select, Spinner, Status, Tag, TextField } from "@yard/shared/ui";
	import { needLabel } from "@yard/shared/mod";
	import type { ModSetupState } from "./mod-setup.svelte.ts";
	import ReauthBanner from "./ReauthBanner.svelte";

	interface Props {
		/** The mod's setup, made and loaded by the page. */
		model: ModSetupState;
		canEdit: boolean;
		/** The step a Report broken fix points at: scrolled to and marked. */
		focusStep?: number | null;
		/** The webhooks changed (made here): the Webhooks section reloads. */
		onwebhooks?: () => void;
	}
	let { model, canEdit, focusStep: named = null, onwebhooks }: Props = $props();
	/** The step the page names, else the one Re-authorise mine points at. */
	const focusStep = $derived(named ?? model.focus);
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

	const ago = (iso: string) => {
		const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
		return mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	};

	$effect(() => {
		if (focusStep && setup) document.querySelector(`[data-setup-step="${focusStep}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
	});
	// While a webhook waits for its first event, the setup asks again now and then.
	$effect(() => model.watchHooks());
</script>

{#if setup && (setup.steps.length || setup.secrets.length || setup.networks.length || setup.oauth.length)}
	<section class="flex flex-col gap-3" aria-labelledby="mod-setup" data-mod-setup>
		<div class="flex flex-wrap items-center gap-2">
			<h2 id="mod-setup" class="m-0 text-h3 font-semibold">What this mod needs</h2>
			{#if progress.total}
				<Status tone={progress.done === progress.total ? "ok" : "info"} label={progress.done === progress.total ? "Set up" : `Setting up · ${progress.done} of ${progress.total}`} />
			{/if}
			<span class="ml-auto text-(length:--text-sm)/(--lh) text-(--text-2)">written into the mod, so every copy of it asks the same</span>
			{#if setup.rateLimitedUntil}<Status tone="warn" label={`Waiting: rate limited until ${until(setup.rateLimitedUntil)}`} />{/if}
		</div>
		<ReauthBanner reauth={model.reauth} busy={!!busy?.startsWith("oauth:")} onreauth={() => void model.reauthorise()} />
		{#if setup.networks.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Calls out only to {#each setup.networks as host, i (host)}{i ? ", " : ""}<code>{host}</code>{/each}, from this workspace's computer.</p>{/if}
		{#each setup.oauth as o (o.provider)}
			{@const again = !!model.reauth?.mine.includes(o.provider)}
			<div class="flex flex-wrap items-center gap-2 rounded-card border border-line p-4" data-mod-oauth={o.provider}>
				<span class="font-semibold">{o.label}</span>
				<Tag>{o.scope === "org" ? "For the org" : "Yours"}</Tag>
				{#if again}<Status tone="warn" label="Asked again" />{:else if o.connected}<Status tone="ok" label="Connected" />{:else}<Status tone="warn" label="Not connected" />{/if}
				<span class="flex-1"></span>
				{#if o.connected && !again}
					<Button size="sm" variant="ghost" disabled={!o.canConnect} loading={busy === `unlink:${o.provider}`} onclick={() => void model.disconnect(o.provider)}>Disconnect</Button>
				{:else}
					<Button size="sm" variant="primary" disabled={!o.canConnect} loading={busy === `oauth:${o.provider}`} onclick={() => void model.connect(o.provider)}>Connect {o.label}</Button>
				{/if}
				{#if !o.canConnect}<p class="m-0 w-full text-(length:--text-sm)/(--lh) text-(--text-2)">Only org admins connect it.</p>{/if}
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
						<span class="flex size-6 flex-none items-center justify-center rounded-full bg-bg-subtle text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{n}</span>
					{/if}
					<div class="flex min-w-0 flex-1 flex-col gap-2">
						{#if step.type === "consent"}
							{@const consent = setup.consent}
							<span class="font-semibold">What it may reach in Yard</span>
							{#if step.text}<p class="m-0 max-w-[68ch] whitespace-pre-line text-(length:--text-sm)/(--lh) text-(--text-2)">{step.text}</p>{/if}
							{#if consent}
								<ul class="m-0 flex flex-col gap-1 pl-4 text-(length:--text-sm)/(--lh)" data-consent>
									{#each consent.needs as need (need)}<li>{needLabel(need)} <code class="text-(--text-2)">{need}</code> {#if consent.allowed.includes(need)}<Status tone="ok" label="Allowed" />{/if}</li>{/each}
								</ul>
								<div class="flex flex-wrap items-center gap-2">
									{#if model.consented}
										<Status tone="ok" label="Allowed" />
										<Button size="sm" variant="ghost" disabled={!canEdit} loading={busy === "consent"} onclick={() => void model.setConsent(false)}>Take back</Button>
									{:else}
										<Status tone="warn" label="Not allowed yet" />
										<Button size="sm" variant="secondary" disabled={!canEdit} loading={busy === "consent"} onclick={() => void model.setConsent(true)}>Allow</Button>
									{/if}
								</div>
								<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Only org admins allow it. Until then the mod gets none of these, and a call outside them is refused.</p>
							{:else}
								<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Yard's own mod: allowed what it lists.</p>
							{/if}
						{:else if step.type === "text"}
							<p class="m-0 max-w-[68ch] whitespace-pre-line text-(length:--text-md)/(--lh)">{step.text}</p>
						{:else if step.type === "link"}
							<a href={step.url} target="_blank" rel="noopener noreferrer" class="flex w-fit items-center gap-1.5 text-(length:--text-md)/(--lh)">{step.label}<Icon name="external-link" size={16} /></a>
						{:else if step.type === "secret"}
							{@const s = setup.secrets.find((x) => x.name === step.name)}
							{@const scope = s?.scope === "org" ? "org" : "person"}
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-semibold">{step.label ?? step.name}</span>
								{#if model.reauth?.mine.includes(step.name)}<Status tone="warn" label="Asked again" />{:else if s?.ready}<Status tone="ok" label="Set" />{:else}<Status tone="warn" label="Not set" />{/if}
								<span class="ml-auto"><Segmented items={WHOSE} value={s?.scope === "org" ? "org" : "member"} onchange={() => {}} role="radio" size="sm" disabled label={`Whose ${step.name} is`} /></span>
							</div>
							<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{s?.scope === "org" ? "One for the org." : s?.scope === "member-optional" ? "Each member may add their own; runs without one use the org's." : "Each member adds their own, so the service shows who did what."} Stored as <code>{step.name}</code> and never shown to agents.</p>
							{#if step.help}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{step.help}</p>{/if}
							<div class="flex flex-wrap items-end gap-2">
								<TextField class="min-w-0 flex-1" type="password" autocomplete="off" ariaLabel={step.name} placeholder={(scope === "org" ? s?.forOrg : s?.forMe) ? "Set. Paste a new one to replace it" : "Paste it here"} value={model.values[step.name] ?? ""} oninput={(v) => model.type(step.name, v)} onenter={() => void model.saveSecret(step.name, scope)} />
								<Button size="sm" variant="primary" disabled={!model.values[step.name]?.trim()} loading={busy === `secret:${step.name}`} onclick={() => void model.saveSecret(step.name, scope)}>Save</Button>
								{#if scope === "org" ? s?.forOrg : s?.forMe}<Button size="sm" variant="ghost" loading={busy === `clear:${step.name}`} onclick={() => void model.clearSecret(step.name, scope)}>Remove</Button>{/if}
							</div>
							{#if scope === "org"}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Only org admins set it. Its value is never shown again.</p>{/if}
						{:else if step.type === "test"}
							{@const result = model.tested[step.action]}
							<div class="flex flex-wrap items-center gap-2">
								<Button size="sm" variant="secondary" loading={busy === `test:${step.action}`} onclick={() => void model.test(step.action)}>{step.label ?? "Test"}</Button>
								{#if result}<Status tone={result.status === "done" ? "ok" : "danger"} label={result.status === "done" ? "Works" : (result.error ?? "Failed")} />{/if}
								{#if result?.tokens}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{result.tokens} tokens ({result.inputTokens ?? 0} in, {result.outputTokens ?? 0} out)</span>{/if}
							</div>
							{#if result?.status === "done" && result.result !== undefined}<pre class="m-0 max-h-40 overflow-auto rounded-(--r-2) bg-(--panel) p-2 text-(length:--text-sm)/(--lh)">{JSON.stringify(result.result, null, 2)}</pre>{/if}
						{:else if step.type === "field"}
							{@const kept = setup.answers?.[step.key] ?? {}}
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-semibold">{step.label}</span>
								<span class="ml-auto text-(length:--text-sm)/(--lh) text-(--text-2)">Org</span>
							</div>
							{#if step.help}<p class="m-0 max-w-[68ch] text-(length:--text-sm)/(--lh) text-(--text-2)">{step.help}</p>{/if}
							{#if model.editing(step)}
								{@const draft = model.answer(step.key)}
								<div class="grid gap-2 sm:grid-cols-2" data-setup-field={step.key}>
									{#each step.inputs as input (input.name)}
										<TextField label={input.label + (input.required ? "" : " (optional)")} mono placeholder={input.placeholder} hint={input.help} disabled={!canEdit} value={draft[input.name] ?? ""} oninput={(v) => model.setAnswer(step.key, input.name, v)} onenter={() => model.canSave(step) && void model.saveAnswer(step)} />
									{/each}
								</div>
								<div class="flex flex-wrap items-center gap-2">
									<Button size="sm" variant="primary" disabled={!canEdit || !model.canSave(step)} loading={busy === `answer:${step.key}`} onclick={() => void model.saveAnswer(step)}>Save</Button>
									{#if model.drafts[step.key] && Object.keys(kept).length}<Button size="sm" variant="ghost" onclick={() => model.cancel(step.key)}>Cancel</Button>{/if}
									<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Only org admins set it, once for everyone.</span>
								</div>
							{:else}
								<div class="flex flex-wrap items-center gap-2 text-(length:--text-md)/(--lh)">
									<code>{kept[step.inputs[0]!.name]}</code>
									{#each step.inputs.slice(1).filter((i) => kept[i.name]) as input (input.name)}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">· {input.label.toLowerCase()} {kept[input.name]}</span>{/each}
									{#if canEdit}<Button size="xs" variant="ghost" class="ml-auto" onclick={() => model.edit(step.key)}>Change</Button>{/if}
								</div>
							{/if}
						{:else if step.type === "mapping"}
							{@const kept = setup.answers?.[step.key] ?? {}}
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-semibold">{step.label}</span>
								<span class="ml-auto text-(length:--text-sm)/(--lh) text-(--text-2)">{step.from.label} → {step.to.label}</span>
							</div>
							{#if step.help}<p class="m-0 max-w-[68ch] text-(length:--text-sm)/(--lh) text-(--text-2)">{step.help}</p>{/if}
							{#if model.editing(step)}
								<ul class="m-0 flex list-none flex-col gap-1.5 p-0" data-setup-mapping={step.key}>
									{#each model.rows(step) as row (row.from)}
										<li class="flex items-center gap-2 text-(length:--text-sm)/(--lh)">
											<span class="w-40 min-w-0 truncate">{row.from}</span>
											<span class="text-(--text-2)" aria-hidden="true">→</span>
											<span class="w-48 min-w-0"><Select size="sm" full label={`${step.to.label} for ${row.from}`} hideLabel placeholder="Not mapped" disabled={!canEdit} value={row.to} options={[{ value: "", label: "Not mapped" }, ...step.to.options.map((o) => ({ value: o, label: o }))]} onchange={(v) => model.setAnswer(step.key, row.from, v)} /></span>
										</li>
									{/each}
								</ul>
								<div class="flex flex-wrap items-end gap-2">
									<TextField class="w-48" size="sm" ariaLabel={`Another ${step.from.label}`} placeholder={`Another ${step.from.label.toLowerCase()}`} disabled={!canEdit} value={model.newRow[step.key] ?? ""} oninput={(v) => (model.newRow = { ...model.newRow, [step.key]: v })} onenter={() => model.addRow(step)} />
									<Button size="sm" variant="ghost" disabled={!canEdit || !model.newRow[step.key]?.trim()} onclick={() => model.addRow(step)}>Add</Button>
									<span class="flex-1"></span>
									{#if model.drafts[step.key] && Object.keys(kept).length}<Button size="sm" variant="ghost" onclick={() => model.cancel(step.key)}>Cancel</Button>{/if}
									<Button size="sm" variant="primary" disabled={!canEdit || !model.canSave(step)} loading={busy === `answer:${step.key}`} onclick={() => void model.saveAnswer(step)}>Save</Button>
								</div>
							{:else}
								<p class="m-0 flex flex-wrap items-center gap-x-1 text-(length:--text-md)/(--lh)">
									{#each model.rows(step).filter((r) => r.to) as row, j (row.from)}
										{#if j}<span class="text-(--text-2)">·</span>{/if}
										<span>{row.from}</span>{#if row.to !== row.from}<span class="text-(--text-2)">→</span><span class="font-semibold">{row.to}</span>{/if}
									{/each}
									{#if canEdit}<Button size="xs" variant="ghost" class="ml-auto" onclick={() => model.edit(step.key)}>Change</Button>{/if}
								</p>
							{/if}
						{:else if step.type === "webhook"}
							{@const own = hooks.filter((h) => h.system === step.system)}
							{@const wait = model.hookWait(step.system)}
							<span class="font-semibold">{step.label ?? `Webhook for ${step.system}`}</span>
							{#if step.help}<p class="m-0 max-w-[68ch] text-(length:--text-sm)/(--lh) text-(--text-2)">{step.help}</p>{/if}
							{#each own as h (h.id)}
								<div class="flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh)">
									<code class="min-w-0 flex-1 truncate rounded-(--r-2) bg-(--panel) px-2 py-1">{h.url}</code>
									<Button size="xs" variant="ghost" onclick={() => model.copy(h.url, "The address")}>Copy address</Button>
								</div>
								{#if model.shown[h.id]}
									<div class="flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh)" data-webhook-secret>
										<span class="text-(--text-2)">Secret, shown this once:</span>
										<code class="min-w-0 flex-1 truncate rounded-(--r-2) bg-(--panel) px-2 py-1">{model.shown[h.id]}</code>
										<Button size="xs" variant="ghost" onclick={() => model.copy(model.shown[h.id]!, "The secret")}>Copy secret</Button>
									</div>
								{/if}
							{/each}
							{#if !own.length}<Button size="sm" variant="secondary" class="w-fit" disabled={!canEdit} loading={busy === `hook:${step.system}`} onclick={() => void makeHook(step.system)}>Make the webhook</Button>{/if}
							{#if wait.state === "waiting"}
								<p class="m-0 flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-webhook-wait="waiting" aria-live="polite"><Spinner size={14} />Waiting for a test event… change anything in the service to send one.</p>
							{:else if wait.state === "received"}
								<p class="m-0 flex items-center gap-2 text-(length:--text-sm)/(--lh)" data-webhook-wait="received" aria-live="polite"><Status variant="icon" tone="ok" label="Received" />Received an event {ago(wait.at)}.</p>
							{:else if wait.state === "refused"}
								<p class="m-0 flex items-center gap-2 text-(length:--text-sm)/(--lh) text-danger" data-webhook-wait="refused" aria-live="polite"><Status variant="icon" tone="danger" label="Refused" />An event came but was refused: {wait.error}</p>
							{/if}
						{/if}
					</div>
				</li>
			{/each}
		</ol>
	</section>
{/if}
