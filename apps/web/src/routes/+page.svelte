<script lang="ts">
	import { onMount } from "svelte";
	import { Button, Icon, Status } from "@yard/shared/ui";
	import { ACCESS_CTA, CLOSING, COMMANDS, DESKTOP, FAQ, FAQ_HEADING, HERO, HOW, LIVE, PRICING_TEASER, SITE, TOUR, TRUST } from "#lib/marketing/content.ts";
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
			featureList: [...HOW.steps.map((step) => step.title), ...TOUR.stops.map((stop) => stop.title), ...TRUST.items.map((item) => item.title)],
		},
		{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) },
	];

	/** The page column, and the two-column sections (heading left, the rest right; one column under 900px). */
	const COLUMN = "mx-auto box-content max-w-[1180px] px-4 md:px-8";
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

<!-- Plain words and the real product: one marked word, an example of what a workspace looks like right now, a tour of
     the places with their keys, the commands behind the buttons. The hero band ends on the brand's horizon (a striped
     sun setting behind mown lawn stripes). No gradients or glows. -->
<div class="min-h-dvh bg-bg-subtle text-fg">
	<SiteHeader {signedIn} />
	<main class="text-reading">
		<section class="relative overflow-hidden bg-bg pb-28 pt-10 md:pb-[200px] md:pt-20" aria-labelledby="hero">
			<Horizon class="absolute inset-0" />
			<div class="{COLUMN} relative">
				<div class="grid items-center gap-10 min-[1000px]:grid-cols-[minmax(0,1fr)_440px] min-[1000px]:gap-14">
					<div>
						<h1 id="hero" class="m-0 max-w-[13em] text-h1 font-bold md:text-display" aria-label={HERO.headline}>
							{HERO.before} <span class="rounded-panel bg-accent px-2 text-accent-contrast">{HERO.mark}</span> {HERO.after}
						</h1>
						<p class="m-0 mt-5 max-w-[36em] text-reading text-fg-muted">{HERO.lead}</p>
						<div class="mt-8 flex flex-wrap gap-3 max-sm:flex-col">
							<Button variant="primary" size="lg" href={signedIn ? "/app" : ACCESS_CTA.href}>{signedIn ? "Open the app" : ACCESS_CTA.label}</Button>
							<Button variant="secondary" size="lg" href={HERO.secondary.href}>{HERO.secondary.label}</Button>
						</div>
						<p class="m-0 mt-3 text-small text-fg-muted">{HERO.note}</p>
						<p class="m-0 mt-1 text-small text-fg-muted" data-hero-desktop>{DESKTOP.lead} <a href={DESKTOP.link.href} class="font-medium text-accent-text no-underline hover:underline">{DESKTOP.link.label}</a> {DESKTOP.tail}</p>
					</div>
					<!-- An example, not live data: the states a workspace's projects are in. -->
					<figure class="m-0 overflow-hidden rounded-panel border border-line bg-surface shadow-overlay" data-hero-live aria-label="An example workspace right now">
						<figcaption class="flex items-center gap-2 border-b border-line px-4 py-2.5 text-small text-fg-muted">
							<Icon name="activity" size={14} />{LIVE.label}<span class="ml-auto font-mono">{LIVE.meta}</span>
						</figcaption>
						<ul class="m-0 list-none divide-y divide-line p-0">
							{#each LIVE.rows as row (row.title)}
								<li class="flex min-h-14 items-center gap-3 px-4 py-2.5">
									<Status label={row.tone === "warn" ? "Needs you" : "Working"} tone={row.tone} variant="icon" />
									<div class="min-w-0 flex-1">
										<div class="truncate font-bold">{row.title}</div>
										<div class="truncate text-small text-fg-muted">{row.detail}</div>
									</div>
									{#if row.action}<span class="flex-none rounded-control border border-line px-2.5 py-1 text-small font-medium">{row.action}</span>{:else}<span class="flex-none text-small text-fg-muted">{row.time}</span>{/if}
								</li>
							{/each}
						</ul>
					</figure>

				</div>
				<figure class="m-0 mt-12 md:mt-14" data-bid="scene-container">
					<Shot name={HERO.shot.name} alt={HERO.shot.alt} theme={appearance.theme} eager raised />
				</figure>
			</div>
		</section>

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

		<section id="tour" class="scroll-mt-6 pt-14 md:pt-[112px]" aria-labelledby="tour-heading">
			<div class={COLUMN}>
				<div class="max-w-[640px]">
					<h2 id="tour-heading" class="{H2} mb-3!">{TOUR.heading}</h2>
					<p class="m-0 text-fg-muted">{TOUR.lead}</p>
				</div>
				<div class="mt-10 border-t border-line">
					{#each TOUR.stops as stop, i (stop.place)}
						<article class="grid items-start gap-6 border-b border-line py-10 md:py-16 min-[1000px]:grid-cols-[320px_minmax(0,1fr)] min-[1000px]:gap-14" data-tour-stop={stop.shot.name}>
							<div>
								<p class="m-0 mb-3 flex items-center gap-2 font-mono text-small text-fg-muted"><span class="rounded-control bg-fg px-1.5 font-bold text-bg">{String(i + 1).padStart(2, "0")}</span>{stop.place}</p>
								<h3 class="m-0 mb-3 text-h2 font-bold">{stop.title}</h3>
								<p class="m-0 mb-5 text-fg-muted">{stop.body}</p>
								<dl class="m-0 flex flex-col gap-1.5 border-t border-line pt-3.5 text-small">
									{#each stop.keys as key (key.k)}
										<div class="flex items-baseline gap-2.5">
											<dt class="min-w-16 flex-none rounded-control border border-line bg-bg-subtle px-1.5 text-center font-mono">{key.k}</dt>
											<dd class="m-0">{key.what}</dd>
										</div>
									{/each}
								</dl>
							</div>
							<Shot name={stop.shot.name} alt={stop.shot.alt} theme={appearance.theme} />
						</article>
					{/each}
				</div>
			</div>
		</section>

		<section class="pt-14 md:pt-[112px]" aria-labelledby="commands-heading">
			<div class={COLUMN}>
				<div class="max-w-[640px]">
					<h2 id="commands-heading" class="{H2} mb-3!">{COMMANDS.heading}</h2>
					<p class="m-0 text-fg-muted">{COMMANDS.lead}</p>
				</div>
				<!-- Like a terminal: the inverse of the page, in both themes. -->
				<div class="mt-8 overflow-hidden rounded-panel bg-fg text-bg">
					<table class="w-full border-collapse font-mono text-small md:text-body" data-commands>
						<thead class="sr-only"><tr><th scope="col">In the app</th><th scope="col">Key</th><th scope="col">Command</th></tr></thead>
						<tbody>
							{#each COMMANDS.rows as row (row.cmd)}
								<tr class="border-b border-fg-muted last:border-b-0 max-md:flex max-md:flex-col max-md:gap-0.5 max-md:py-3">
									<td class="px-4 font-sans font-bold md:w-[300px] md:py-2.5 md:pl-7">{row.ui}</td>
									<td class="px-4 max-md:hidden md:w-[90px]">{row.key}</td>
									<td class="break-words px-4 md:pr-7"><span class="opacity-75">$</span> <b class="font-medium">{row.cmd}</b><span class="opacity-75">{row.args ? ` ${row.args}` : ""}</span></td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		</section>

		<section id="security" class="scroll-mt-6 pt-14 md:pt-[112px]" aria-labelledby="security-heading">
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

		<section class="pt-14 md:pt-[88px]" aria-labelledby="pricing-heading">
			<div class="{COLUMN}">
				<div class="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-panel border border-line bg-surface p-5 md:px-8" data-pricing-teaser>
					<div class="min-w-0 flex-1">
						<h2 id="pricing-heading" class="m-0 text-h3 font-bold">{PRICING_TEASER.heading}</h2>
						<p class="m-0 mt-1 text-fg-muted">{PRICING_TEASER.body}</p>
					</div>
					<Button variant="secondary" href={PRICING_TEASER.link.href}>{PRICING_TEASER.link.label}</Button>
				</div>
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
				<p class="m-0 max-w-[40em] text-fg-muted">{CLOSING.lead}</p>
				<div class="mt-8 flex gap-3 max-sm:flex-col">
					<Button variant="primary" size="lg" href={signedIn ? "/app" : ACCESS_CTA.href}>{signedIn ? "Open the app" : ACCESS_CTA.label}</Button>
					<Button variant="secondary" size="lg" href={HERO.secondary.href}>{HERO.secondary.label}</Button>
				</div>
			</div>
		</section>
	</main>
	<SiteFooter theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} />
</div>
