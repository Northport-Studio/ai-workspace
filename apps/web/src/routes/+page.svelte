<script lang="ts">
	import { onMount } from "svelte";
	import { Button, Icon } from "@yard/shared/ui";
	import { ACCESS_CTA, CLOSING, FAQ, FAQ_HEADING, HERO, HOW, SITE, TRUST } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import Shot from "#lib/marketing/Shot.svelte";
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";

	// What search engines are told this page is: the product, who makes it, and the questions it answers.
	const schema = [
		{ "@context": "https://schema.org", "@type": "Organization", name: SITE.name, url: SITE.url, logo: `${SITE.url}/icon-512.png` },
		{ "@context": "https://schema.org", "@type": "WebSite", name: SITE.name, url: SITE.url },
		{
			"@context": "https://schema.org",
			"@type": "SoftwareApplication",
			name: SITE.name,
			applicationCategory: "BusinessApplication",
			operatingSystem: "Web",
			description: SITE.description,
			url: SITE.url,
			featureList: [...HOW.steps.map((step) => step.title), ...TRUST.items.map((item) => item.title)],
		},
		{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) },
	];

	// Prerendered signed out; the session is only looked up in the browser.
	let signedIn = $state(false);
	onMount(async () => {
		await auth.ensureIfSeen();
		signedIn = auth.status === "authed";
	});
</script>

<Seo title={SITE.title} description={SITE.description} path="/" {schema} />

<!-- Lichen and stone: a granite band with the words, the real product breaking out of it onto the board's ground, then
     light sheets. Plain words and the real product: no gradients, no fake cursor, no step numbers. -->
<div class="min-h-dvh bg-bg-subtle text-fg">
	<div class="frame-stone bg-bg pb-28 md:pb-[260px]">
		<SiteHeader {signedIn} />
		<div class="mx-auto box-content max-w-[1080px] px-4 md:px-8">
			<section class="flex flex-col items-start gap-6 pt-12 md:pt-[88px]" aria-labelledby="hero">
				<h1 id="hero" class="m-0 max-w-[22ch] text-h1 font-bold md:text-display">{HERO.headline}</h1>
				<p class="m-0 max-w-[60ch] text-reading text-fg-muted">{HERO.lead}</p>
				<div class="flex flex-wrap gap-3">
					<Button variant="primary" size="lg" href={signedIn ? "/app" : ACCESS_CTA.href}>{signedIn ? "Open the app" : ACCESS_CTA.label}</Button>
					<Button variant="secondary" size="lg" href={HERO.secondary.href}>{HERO.secondary.label}</Button>
				</div>
				<p class="m-0 text-body text-fg-muted">{HERO.note}</p>
			</section>
		</div>
	</div>
	<div class="mx-auto box-content max-w-[1080px] px-4 md:px-8">
		<main class="text-reading">
			<figure class="m-0 -mt-20 md:-mt-[220px]" data-bid="scene-container">
				<Shot name={HERO.shot.name} alt={HERO.shot.alt} theme={appearance.theme} eager raised />
			</figure>

			<section id="how" class="flex scroll-mt-6 flex-col gap-6 pt-20 md:pt-[104px]" aria-labelledby="how-heading">
				<h2 id="how-heading" class="m-0 text-h2 font-bold">{HOW.heading}</h2>
				<!-- One light sheet, a row per step: what it is on the left, how on the right, and its picture under both. -->
				<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
					{#each HOW.steps as step (step.title)}
						<div class="grid gap-2 px-5 py-5 md:grid-cols-[360px_1fr] md:gap-10 md:px-7 md:py-6" data-how-step>
							<h3 class="m-0 text-reading font-bold">{step.title}</h3>
							<p class="m-0 text-reading text-fg-muted">{step.body}</p>
							<!-- A picture of the product at this step, across the row. -->
							{#if step.shot}<figure class="m-0 pt-3 md:col-span-2" data-how-shot={step.shot.name}><Shot name={step.shot.name} alt={step.shot.alt} theme={appearance.theme} /></figure>{/if}
						</div>
					{/each}
				</div>
			</section>

			<section id="security" class="grid scroll-mt-6 gap-8 pt-20 md:grid-cols-[340px_1fr] md:gap-14 md:pt-[104px]" aria-labelledby="security-heading">
				<div class="flex flex-col gap-3">
					<h2 id="security-heading" class="m-0 text-h2 font-bold">{TRUST.heading}</h2>
					<p class="m-0 text-reading text-fg-muted">{TRUST.lead}</p>
				</div>
				<dl class="m-0 grid gap-x-10 gap-y-6 sm:grid-cols-2">
					{#each TRUST.items as item (item.title)}
						<div class="flex flex-col gap-1">
							<dt class="text-reading font-bold">{item.title}</dt>
							<dd class="m-0 text-reading text-fg-muted">
								{item.body}
								{#if item.link}<a href={item.link.href} class="mt-1 block text-accent-text underline underline-offset-4">{item.link.label}</a>{/if}
							</dd>
						</div>
					{/each}
				</dl>
			</section>

			<section id="faq" class="flex scroll-mt-6 flex-col gap-6 pt-20 md:pt-[104px]" aria-labelledby="faq-heading">
				<h2 id="faq-heading" class="m-0 text-h2 font-bold">{FAQ_HEADING}</h2>
				<div class="flex flex-col border-t border-line-strong">
					{#each FAQ as item (item.q)}
						<details class="group border-b border-line-strong">
							<summary class="flex min-h-11 cursor-pointer list-none items-center gap-3 py-3 text-reading font-bold [&::-webkit-details-marker]:hidden">
								<span class="flex-1">{item.q}</span>
								<Icon name="chevron-down" size={20} class="flex-none text-fg-muted transition-transform duration-150 group-open:rotate-180" />
							</summary>
							<p class="m-0 max-w-[68ch] pb-5 text-reading text-fg-muted">{item.a}</p>
						</details>
					{/each}
				</div>
			</section>

			<section class="flex flex-col items-start gap-4 pb-24 pt-24 md:pt-28" aria-labelledby="closing">
				<h2 id="closing" class="m-0 max-w-[30ch] text-h2 font-bold">{CLOSING.heading}</h2>
				<p class="m-0 text-reading text-fg-muted">{CLOSING.lead}</p>
				{#if !signedIn}<Button variant="secondary" size="lg" href={ACCESS_CTA.href}>{ACCESS_CTA.label}</Button>{/if}
			</section>
		</main>
	</div>
	<SiteFooter theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} />
</div>
