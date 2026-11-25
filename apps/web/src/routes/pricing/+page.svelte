<script lang="ts">
	import { onMount } from "svelte";
	import { RECOMMENDED, SIZES, SIZING_DOCS, SIZING_NOTE } from "@yard/shared";
	import { Button, Icon, SizingTable } from "@yard/shared/ui";
	import { ACCESS_CTA, PRICING, SITE, SOURCE } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";

	const sizes = SIZES.map((s) => ({ id: s.id, label: s.id === "minimum" ? "Minimum, 1 agent at a time" : `${s.label}, ${s.agentsAtOnce} agents`, cpus: s.cpus, memoryGb: s.memoryGb, diskGb: s.diskGb, strong: s.id === RECOMMENDED.id }));

	const schema = [
		{ "@context": "https://schema.org", "@type": "SoftwareApplication", name: SITE.name, description: PRICING.description, applicationCategory: "DeveloperApplication", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } },
		{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: PRICING.faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) },
	];

	let signedIn = $state(false);
	onMount(async () => {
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
				<h1 id="pricing" class="m-0 text-h1 font-bold md:text-display">Free, and source-available</h1>
				<p class="m-0 max-w-[64ch] text-reading text-fg-muted">{PRICING.lead}</p>
				<div class="flex flex-wrap gap-3">
					<Button variant="primary" size="lg" href={signedIn ? "/app" : ACCESS_CTA.href}>{signedIn ? "Open the app" : ACCESS_CTA.label}</Button>
					<Button variant="secondary" size="lg" href={SOURCE.repo}>Get the source</Button>
				</div>
			</section>

			<section class="grid gap-6 border-t border-line py-12 md:grid-cols-[1fr_2fr] md:gap-12" aria-labelledby="who">
				<div class="flex flex-col gap-2">
					<h2 id="who" class="m-0 text-h2 font-bold">Who uses it for free</h2>
					<p class="m-0 text-fg-muted"><a class="text-accent-text underline underline-offset-2" href={SOURCE.licensing}>The licensing terms in plain words</a></p>
				</div>
				<dl class="m-0 flex flex-col gap-5" data-pricing-who>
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
					<h2 id="features" class="m-0 text-h2 font-bold">Every feature, for everyone</h2>
					<p class="m-0 text-fg-muted">Nothing is counted or limited: workspaces, projects, agents, monitors and the runners you bring.</p>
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

			<section class="grid gap-6 border-t border-line py-12 md:grid-cols-[1fr_2fr] md:gap-12" aria-labelledby="self-host">
				<h2 id="self-host" class="m-0 text-h2 font-bold">{PRICING.selfHost.heading}</h2>
				<p class="m-0">{PRICING.selfHost.body}</p>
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
