<script lang="ts">
	import { onMount } from "svelte";
	import { limitText, money } from "@yard/shared";
	import type { AdminPlan } from "@yard/shared/contract";
	import { Banner, Button, EmptyState, Icon, IconButton, SettingsHeading, Skeleton, Status, TextField, Toggle } from "@yard/shared/ui";
	import { AdminPlansState, draftOf, type VersionDraft } from "#lib/admin/plans.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const catalog = new AdminPlansState();
	onMount(() => void catalog.load());

	let open = $state<string | null>(null);
	let details = $state<{ name: string; summary: string }>({ name: "", summary: "" });
	let draft = $state<VersionDraft>(draftOf());
	let stripeFix = $state<Record<number, { stripePriceMonth: string; stripePriceYear: string }>>({});
	let creating = $state(false);
	let fresh = $state({ id: "", name: "", summary: "", draft: draftOf() });

	function toggle(p: AdminPlan) {
		if (open === p.id) return void (open = null);
		open = p.id;
		details = { name: p.name, summary: p.summary };
		draft = draftOf(p);
		stripeFix = Object.fromEntries(p.versions.map((v) => [v.version, { stripePriceMonth: v.stripePriceMonth ?? "", stripePriceYear: v.stripePriceYear ?? "" }]));
		catalog.preview = null;
	}

	const price = (v: { monthlyCents: number; yearlyCents: number; currency: string }) => (v.monthlyCents === 0 && v.yearlyCents === 0 ? "Free" : `${money(v.monthlyCents, v.currency)}/month, ${money(v.yearlyCents, v.currency)}/year per seat`);
	const limits = (l: AdminPlan["versions"][number]["limits"]) => `${limitText("coversOrg", l.coversOrg)}, ${limitText("minSeats", l.minSeats)}`;
	const orgs = (n: number) => (n === 1 ? "1 org" : `${n} orgs`);

	async function done(ok: boolean, message: string) {
		if (ok) toasts.show(message);
	}
</script>

<SettingsHeading first title="Plans" description="What organizations can buy. A change of price or limits is a new version: organizations on an older one keep their price, and get every limit that got better at once." />

{#if catalog.plans && !catalog.paymentsReady}
	<Banner tone="amber">
		<span data-admin-plans-stripe-off>Stripe is not set up on this instance (STRIPE_SECRET_KEY): limits apply, the free plan works, and paid plans read "Payments are not set up yet". Price ids you paste are saved unchecked.</span>
	</Banner>
{/if}
{#if catalog.error}<Banner tone="red">{catalog.error}</Banner>{/if}

{#if !catalog.plans}
	<Skeleton width={240} />
{:else}
	<div class="flex flex-col gap-[10px]" data-admin-plans>
		{#each catalog.plans as p, i (p.id)}
			{@const current = p.versions[0]!}
			<div class="flex flex-col gap-3 rounded-panel border border-line bg-surface px-4 py-3" data-admin-plan={p.id}>
				<div class="flex flex-wrap items-start gap-3">
					<div class="flex min-w-0 flex-1 flex-col gap-1">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-body font-semibold">{p.name}</span>
							<span class="font-mono text-small text-fg-muted">{p.id}</span>
							{#if p.isDefault}<Status variant="plain" tone="ok" label="Default" />{/if}
							{#if !p.public}<Status variant="plain" tone="neutral" label="Hidden" />{/if}
							{#if p.archivedAt}<Status variant="plain" tone="neutral" label="Archived" />{/if}
							{#if !current.buyable}<Status variant="plain" tone="warn" label="Not buyable yet" />{/if}
						</div>
						<span class="text-small text-fg-muted">
							{price(current)} · {limits(current.limits)} · version {current.version} · {orgs(p.orgs)}{p.grandfathered ? `, ${p.grandfathered} on earlier terms` : ""} · changed {relativeTime(p.updatedAt)}
						</span>
					</div>
					<div class="flex flex-none items-center gap-1">
						<IconButton label="Move {p.name} up" disabled={i === 0 || catalog.busy !== null} onclick={() => void catalog.move(p.id, -1)}><Icon name="chevron-up" size={16} /></IconButton>
						<IconButton label="Move {p.name} down" disabled={i === catalog.plans.length - 1 || catalog.busy !== null} onclick={() => void catalog.move(p.id, 1)}><Icon name="chevron-down" size={16} /></IconButton>
						<Button variant="secondary" size="sm" onclick={() => toggle(p)}>{open === p.id ? "Close" : "Edit"}</Button>
					</div>
				</div>

				{#if open === p.id}
					<div class="flex flex-col gap-3 border-t border-line pt-3" data-admin-plan-editor>
						<div class="grid gap-3 sm:grid-cols-2">
							<TextField label="Name" value={details.name} oninput={(v) => (details.name = v)} />
							<TextField label="Who it is for" value={details.summary} oninput={(v) => (details.summary = v)} />
						</div>
						<div class="flex flex-wrap items-center gap-4">
							<Button variant="secondary" size="sm" loading={catalog.busy === `update:${p.id}`} disabled={catalog.busy !== null || (details.name === p.name && details.summary === p.summary)} onclick={async () => done(await catalog.update(p.id, details), `${details.name} saved`)}>Save name and description</Button>
							<span class="flex items-center gap-2 text-small"><Toggle checked={p.public} label="Shown on the pricing page" disabled={catalog.busy !== null} onchange={(v) => void catalog.update(p.id, { public: v })} />Shown on the pricing page</span>
							<span class="flex items-center gap-2 text-small"><Toggle checked={!!p.archivedAt} label="Archived" disabled={catalog.busy !== null || p.isDefault} onchange={(v) => void catalog.update(p.id, { archived: v })} />Archived: no new subscribers</span>
							{#if !p.isDefault}<Button variant="ghost" size="sm" disabled={catalog.busy !== null || current.monthlyCents > 0 || !!p.archivedAt} onclick={async () => done(await catalog.update(p.id, { isDefault: true }), `${p.name} is the default plan`)}>Make default</Button>{/if}
						</div>

						<h3 class="m-0 text-body font-semibold">New version (version {current.version + 1})</h3>
						<div class="grid gap-3 sm:grid-cols-4">
							<TextField label="Monthly per seat, $" value={draft.monthly} oninput={(v) => (draft.monthly = v)} />
							<TextField label="Yearly per seat, $" value={draft.yearly} oninput={(v) => (draft.yearly = v)} />
							<TextField label="Minimum seats" placeholder="1" value={draft.seats} oninput={(v) => (draft.seats = v)} hint="1 for a license, 10 for Enterprise" />
							<span class="flex items-end gap-2 pb-2 text-small"><Toggle checked={draft.coversOrg} label="Covers the whole organization" onchange={(v) => (draft.coversOrg = v)} />Covers the whole organization (Enterprise)</span>
						</div>
						<div class="grid gap-3 sm:grid-cols-2">
							<TextField label="Stripe price, monthly" mono placeholder="price_…" value={draft.stripePriceMonth} oninput={(v) => (draft.stripePriceMonth = v)} />
							<TextField label="Stripe price, yearly" mono placeholder="price_…" value={draft.stripePriceYear} oninput={(v) => (draft.stripePriceYear = v)} />
						</div>
						<p class="m-0 text-small text-fg-muted">
							Yard never creates prices: make them in <a class="text-accent-text underline underline-offset-2" href={catalog.stripeDashboardUrl} target="_blank" rel="noreferrer">Stripe's dashboard</a> (EUR, recurring monthly and yearly, at these amounts) and paste their ids. A new price always means new Stripe prices.
						</p>
						{#if catalog.preview?.planId === p.id}
							<Banner tone="info"><span data-admin-plan-preview>{catalog.preview.preview.summary}</span></Banner>
						{/if}
						<div class="flex flex-wrap gap-2">
							<Button variant="secondary" size="sm" loading={catalog.busy === `preview:${p.id}`} disabled={catalog.busy !== null} onclick={() => void catalog.previewVersion(p.id, draft)}>Preview</Button>
							<Button variant="primary" size="sm" loading={catalog.busy === `version:${p.id}`} disabled={catalog.busy !== null || catalog.preview?.planId !== p.id} onclick={async () => done(await catalog.saveVersion(p.id, draft), `${p.name} version ${current.version + 1} saved`)}>Save version {current.version + 1}</Button>
						</div>

						<h3 class="m-0 text-body font-semibold">Versions</h3>
						<div class="flex flex-col gap-2" data-admin-plan-versions>
							{#each p.versions as v (v.id)}
								{@const checks = catalog.checks[`${p.id}:${v.version}`]}
								<div class="flex flex-col gap-2 rounded-panel border border-line px-3 py-2">
									<div class="flex flex-wrap items-center gap-2 text-small">
										<span class="font-semibold">Version {v.version}</span>
										<span class="text-fg-muted">{price(v)} · {limits(v.limits)} · {orgs(v.orgs)}, {v.subscribers} paying · {v.createdBy?.name ?? "seeded"} {relativeTime(v.createdAt)}</span>
										{#if !v.buyable}<Status variant="plain" tone="warn" label="Not buyable yet" />{/if}
										{#if catalog.paymentsReady && (v.stripePriceMonth || v.stripePriceYear)}
											<Button variant="ghost" size="sm" loading={catalog.busy === `check:${p.id}:${v.version}`} disabled={catalog.busy !== null} onclick={() => void catalog.check(p.id, v.version)}>Check with Stripe</Button>
										{/if}
									</div>
									{#if checks}
										<ul class="m-0 flex list-none flex-col gap-1 p-0 text-small">
											{#each checks as c (c.priceId)}<li class={c.ok ? "text-fg-muted" : "text-danger-text"}>{c.interval}: {c.ok ? `${c.priceId} matches` : c.problem}</li>{/each}
										</ul>
									{/if}
									{#if v.subscribers === 0 && v.monthlyCents > 0 && stripeFix[v.version]}
										<div class="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
											<TextField size="sm" label="Stripe price, monthly" mono value={stripeFix[v.version]!.stripePriceMonth} oninput={(val) => (stripeFix[v.version]!.stripePriceMonth = val)} />
											<TextField size="sm" label="Stripe price, yearly" mono value={stripeFix[v.version]!.stripePriceYear} oninput={(val) => (stripeFix[v.version]!.stripePriceYear = val)} />
											<Button variant="secondary" size="sm" loading={catalog.busy === `stripe:${p.id}:${v.version}`} disabled={catalog.busy !== null} onclick={async () => done(await catalog.setStripePrices(p.id, v.version, stripeFix[v.version]!), `Stripe prices of version ${v.version} saved`)}>Save prices</Button>
										</div>
									{/if}
								</div>
							{/each}
						</div>
						{#if p.orgs === 0 && !p.isDefault}
							<div><Button variant="ghost" size="sm" disabled={catalog.busy !== null} onclick={async () => done(await catalog.remove(p.id), `${p.name} deleted`)}>Delete plan</Button></div>
						{/if}
					</div>
				{/if}
			</div>
		{:else}
			<EmptyState title="No plans">The migration seeds them; this should not happen.</EmptyState>
		{/each}

		{#if creating}
			<div class="flex flex-col gap-3 rounded-panel border border-line bg-surface px-4 py-3" data-admin-plan-new>
				<div class="grid gap-3 sm:grid-cols-3">
					<TextField label="Id" mono placeholder="team3" value={fresh.id} oninput={(v) => (fresh.id = v)} hint="Lowercase, stays forever" />
					<TextField label="Name" placeholder="Team 3" value={fresh.name} oninput={(v) => (fresh.name = v)} />
					<TextField label="Who it is for" value={fresh.summary} oninput={(v) => (fresh.summary = v)} />
				</div>
				<div class="grid gap-3 sm:grid-cols-4">
					<TextField label="Monthly per seat, $" value={fresh.draft.monthly} oninput={(v) => (fresh.draft.monthly = v)} />
					<TextField label="Yearly per seat, $" value={fresh.draft.yearly} oninput={(v) => (fresh.draft.yearly = v)} />
					<TextField label="Minimum seats" placeholder="1" value={fresh.draft.seats} oninput={(v) => (fresh.draft.seats = v)} />
					<span class="flex items-end gap-2 pb-2 text-small"><Toggle checked={fresh.draft.coversOrg} label="Covers the whole organization" onchange={(v) => (fresh.draft.coversOrg = v)} />Covers the whole organization (Enterprise)</span>
				</div>
				<div class="grid gap-3 sm:grid-cols-2">
					<TextField label="Stripe price, monthly" mono placeholder="price_…" value={fresh.draft.stripePriceMonth} oninput={(v) => (fresh.draft.stripePriceMonth = v)} />
					<TextField label="Stripe price, yearly" mono placeholder="price_…" value={fresh.draft.stripePriceYear} oninput={(v) => (fresh.draft.stripePriceYear = v)} />
				</div>
				<div class="flex gap-2">
					<Button variant="primary" size="sm" loading={catalog.busy === "create"} disabled={catalog.busy !== null || !fresh.id || !fresh.name} onclick={async () => { if (await catalog.create(fresh)) { toasts.show(`${fresh.name} created`); creating = false; fresh = { id: "", name: "", summary: "", draft: draftOf() }; } }}>Create plan</Button>
					<Button variant="ghost" size="sm" onclick={() => (creating = false)}>Cancel</Button>
				</div>
			</div>
		{:else}
			<div><Button variant="secondary" onclick={() => (creating = true)}>New plan</Button></div>
		{/if}
	</div>
{/if}
