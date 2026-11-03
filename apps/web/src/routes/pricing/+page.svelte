<script lang="ts">
	import { onMount } from "svelte";
	import { RECOMMENDED, SIZES, SIZING_DOCS, SIZING_NOTE, VAT_NOTE } from "@yard/shared";
	import { Button, Icon, PlanTable, SizingTable } from "@yard/shared/ui";
	import { ACCESS_CTA, PRICING, SITE } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { planRows, PublicPlans, updatedText } from "#lib/state/public-plans.svelte.ts";

	let { data } = $props();
	// Built with the plans of the day, then asked again: a change in Admin → Plans shows without a redeploy.
	// svelte-ignore state_referenced_locally
	const catalog = new PublicPlans(data.plans);
	const plans = $derived(planRows(catalog.list));
	const sizes = SIZES.map((s) => ({ id: s.id, label: s.id === "minimum" ? "Minimum, 1 agent at a time" : `${s.label}, ${s.agentsAtOnce} agents`, cpus: s.cpus, memoryGb: s.memoryGb, diskGb: s.diskGb, strong: s.id === RECOMMENDED.id }));

	const schema = $derived([
		{
			"@context": "https://schema.org",
			"@type": "Product",
			name: SITE.name,
			description: PRICING.description,
			offers: (catalog.list?.plans ?? []).map((p) => ({ "@type": "Offer", name: p.name, price: (p.monthlyCents / 100).toFixed(2), priceCurrency: (p.currency ?? "usd").toUpperCase() })),
		},
		{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: PRICING.faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) },
	]);

	let signedIn = $state(false);
	onMount(async () => {
		void catalog.load();
		await auth.ensureIfSeen();
		signedIn = auth.status === "authed";
	});
</script>

<Seo title={PRICING.title} description={PRICING.description} path="/pricing" {schema} />

<div class="min-h-dvh bg-bg text-fg">
	<SiteHeader {signedIn} />
	<div class="mx-auto box-content max-w-[1080px] px-4 md:px-8">
		<main class="text-reading" data-page="pricing">
			<section class="flex flex-col gap-6 pb-12 pt-12 md:pt-16" aria-labelledby="pricing">
				<h1 id="pricing" class="m-0 text-h1 font-bold md:text-display">Pricing</h1>
				<p class="m-0 max-w-[64ch] text-reading text-fg-muted">{PRICING.lead}</p>
				<PlanTable {plans} updated={updatedText(catalog.list)} empty={catalog.failed ? "The plans could not be loaded. Try again in a moment." : "Loading the plans…"} note="{VAT_NOTE} {PRICING.tableNote}" />
				<div class="flex flex-wrap gap-3">
					<Button variant="primary" size="lg" href={signedIn ? "/app" : ACCESS_CTA.href}>{signedIn ? "Open the app" : ACCESS_CTA.label}</Button>
					<Button variant="secondary" size="lg" href="/docs/features/billing">Read how licenses work</Button>
				</div>
			</section>

			<section class="grid gap-6 border-t border-line py-12 md:grid-cols-[1fr_2fr] md:gap-12" aria-labelledby="fair">
				<h2 id="fair" class="m-0 text-h2 font-bold">Fair by design</h2>
				<dl class="m-0 flex flex-col gap-5">
					{#each PRICING.promises as item (item.title)}
						<div class="flex flex-col gap-1">
							<dt class="font-semibold">{item.title}</dt>
							<dd class="m-0 text-fg-muted">{item.body}</dd>
						</div>
					{/each}
				</dl>
			</section>

			<section class="grid gap-6 border-t border-line py-12 md:grid-cols-[1fr_2fr] md:gap-12" aria-labelledby="features">
				<div class="flex flex-col gap-2">
					<h2 id="features" class="m-0 text-h2 font-bold">Every feature with every license</h2>
					<p class="m-0 text-fg-muted">A license only decides who can edit. Monitors, workspaces, projects, agents and the runners you bring are never counted or limited.</p>
				</div>
				<dl class="m-0 grid gap-x-6 gap-y-4 sm:grid-cols-[200px_1fr]">
					{#each PRICING.features as item (item.title)}
						<dt class="font-semibold">{item.title}</dt>
						<dd class="m-0 text-fg-muted">{item.body}</dd>
					{/each}
				</dl>
			</section>

			<section class="grid gap-6 border-t border-line py-12 md:grid-cols-[1fr_2fr] md:gap-12" aria-labelledby="server">
				<div class="flex flex-col gap-2">
					<h2 id="server" class="m-0 text-h2 font-bold">{PRICING.server.heading}</h2>
					<p class="m-0 text-fg-muted">{PRICING.server.body}</p>
				</div>
				<div class="flex min-w-0 flex-col gap-3">
					<SizingTable rows={sizes} />
					<p class="m-0 text-small text-fg-muted">{SIZING_NOTE} <a class="text-accent-text underline underline-offset-2" href={SIZING_DOCS}>Sizes and example servers</a></p>
				</div>
			</section>

			<section class="grid gap-6 border-t border-line py-12 md:grid-cols-[1fr_2fr] md:gap-12" aria-labelledby="hosting">
				<h2 id="hosting" class="m-0 text-h2 font-bold">{PRICING.hosting.heading}</h2>
				<div class="flex flex-col gap-3">
					<p class="m-0">{PRICING.hosting.body}</p>
					<p class="m-0 text-fg-muted">{PRICING.hosting.coming}</p>
				</div>
			</section>

			<section class="grid gap-6 border-t border-line py-12 md:grid-cols-[1fr_2fr] md:gap-12" aria-labelledby="questions">
				<h2 id="questions" class="m-0 text-h2 font-bold">Questions</h2>
				<div class="flex flex-col border-t border-line">
					{#each PRICING.faq as item, i (item.q)}
						<details class="group border-b border-line" open={i === 0}>
							<summary class="flex min-h-11 cursor-pointer list-none items-center gap-3 py-3 font-bold [&::-webkit-details-marker]:hidden">
								<span class="flex-1">{item.q}</span>
								<Icon name="chevron-down" size={20} class="flex-none text-fg-muted transition-transform duration-150 group-open:rotate-180" />
							</summary>
							<p class="m-0 pb-4 text-fg-muted">{item.a}</p>
						</details>
					{/each}
				</div>
			</section>
		</main>
	</div>
	<SiteFooter theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} />
</div>
