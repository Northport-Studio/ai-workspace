<script lang="ts">
	import { onMount } from "svelte";
	import { Button, Icon } from "@yard/shared/ui";
	import { ACCESS_CTA, CLOSING, DESKTOP, FAQ, FAQ_HEADING, HERO, HOW, SITE, TRUST } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import Shot from "#lib/marketing/Shot.svelte";
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import Horizon from "#lib/marketing/Horizon.svelte";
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

	/** The page column, and the two-column sections (heading left, the rest right; one column under 900px). */
	const COLUMN = "mx-auto box-content max-w-[1080px] px-4 md:px-8";
	const SPLIT = "grid gap-5 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] min-[900px]:gap-8";
	const H2 = "m-0 mb-6 text-h2 font-bold md:text-h1";

	// Prerendered signed out; the session is only looked up in the browser.
	let signedIn = $state(false);
	onMount(async () => {
		await auth.ensureIfSeen();
		signedIn = auth.status === "authed";
	});
</script>

<Seo title={SITE.title} description={SITE.description} path="/" {schema} />

<!-- Lichen and stone: a granite band with the words and the brand's horizon (a striped sun setting behind mown lawn
     stripes), the real Home breaking out of it onto the board's ground, then light sheets. Plain words and the real
     product: no eyebrow, no gradients, no fake cursor, no step numbers. -->
<div class="min-h-dvh bg-bg-subtle text-fg">
	<SiteHeader {signedIn} />
	<main class="text-reading">
		<section class="frame-stone relative overflow-hidden bg-bg pb-24 pt-10 md:pb-[152px] md:pt-[88px]" aria-labelledby="hero">
			<Horizon class="absolute inset-0" />
			<div class="{COLUMN} relative">
				<h1 id="hero" class="m-0 max-w-[15em] text-h1 font-bold md:text-display">{HERO.headline}</h1>
				<p class="m-0 mt-5 max-w-[36em] text-reading text-fg-muted">{HERO.lead}</p>
				<div class="mt-8 flex flex-wrap gap-3 max-sm:flex-col">
					<Button variant="primary" size="lg" href={signedIn ? "/app" : ACCESS_CTA.href}>{signedIn ? "Open the app" : ACCESS_CTA.label}</Button>
					<Button variant="secondary" size="lg" href={HERO.secondary.href}>{HERO.secondary.label}</Button>
				</div>
				<p class="m-0 mt-3 text-small text-fg-muted">{HERO.note}</p>
				<p class="m-0 mt-1 text-small text-fg-muted" data-hero-desktop>{DESKTOP.lead} <a href={DESKTOP.link.href} class="font-medium text-accent-text no-underline hover:underline">{DESKTOP.link.label}</a> {DESKTOP.tail}</p>
			</div>
		</section>
		<figure class="{COLUMN} relative m-0 -mt-16 md:-mt-[104px]" data-bid="scene-container">
			<Shot name={HERO.shot.name} alt={HERO.shot.alt} theme={appearance.theme} eager raised />
		</figure>

		<section id="how" class="scroll-mt-6 pt-14 md:pt-[88px]" aria-labelledby="how-heading">
			<div class={COLUMN}>
				<h2 id="how-heading" class={H2}>{HOW.heading}</h2>
				<!-- One light sheet, a row per step: what it is on the left, how on the right. -->
				<dl class="m-0 flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
					{#each HOW.steps as step (step.title)}
						<div class="grid gap-1 p-4 sm:px-6 sm:py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-8 md:px-8 md:py-6" data-how-step>
							<dt class="font-bold">{step.title}</dt>
							<dd class="m-0 text-fg-muted">{step.body}</dd>
						</div>
					{/each}
				</dl>
			</div>
		</section>

		<section id="security" class="scroll-mt-6 pt-14 md:pt-[88px]" aria-labelledby="security-heading">
			<div class="{COLUMN} {SPLIT}">
				<div>
					<h2 id="security-heading" class="{H2} mb-3!">{TRUST.heading}</h2>
					<p class="m-0 text-fg-muted">{TRUST.lead}</p>
				</div>
				<dl class="m-0 grid gap-5 sm:grid-cols-2 sm:gap-8">
					{#each TRUST.items as item (item.title)}
						<div>
							<dt class="mb-1 font-bold">{item.title}</dt>
							<dd class="m-0 text-fg-muted">
								{item.body}
								{#if item.link}<a href={item.link.href} class="whitespace-nowrap font-medium text-accent-text no-underline hover:underline">{item.link.label}</a>{/if}
							</dd>
						</div>
					{/each}
				</dl>
			</div>
		</section>

		<section id="faq" class="scroll-mt-6 pt-14 md:pt-[88px]" aria-labelledby="faq-heading">
			<div class="{COLUMN} {SPLIT}">
				<h2 id="faq-heading" class={H2}>{FAQ_HEADING}</h2>
				<!-- One quiet list: every question has its answer, the first one open. -->
				<div class="flex flex-col">
					{#each FAQ as item, i (item.q)}
						<details class="group border-t border-line last:border-b" open={i === 0}>
							<summary class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-control py-2.5 font-bold [&::-webkit-details-marker]:hidden">
								<span>{item.q}</span>
								<Icon name="chevron-down" size={18} class="flex-none transition-transform duration-150 group-open:rotate-180" />
							</summary>
							<p class="m-0 pb-4 text-fg-muted">{item.a}</p>
						</details>
					{/each}
				</div>
			</div>
		</section>

		<section class="pb-14 pt-14 md:pb-24 md:pt-[88px]" aria-labelledby="closing">
			<div class={COLUMN}>
				<h2 id="closing" class="{H2} mb-3! max-w-[20em]">{CLOSING.heading}</h2>
				<p class="m-0 text-fg-muted">{CLOSING.lead}</p>
				{#if !signedIn}<div class="mt-8 flex max-sm:flex-col"><Button variant="primary" size="lg" href={ACCESS_CTA.href}>{ACCESS_CTA.label}</Button></div>{/if}
			</div>
		</section>
	</main>
	<SiteFooter theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} />
</div>
