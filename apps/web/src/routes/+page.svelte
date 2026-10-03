<script lang="ts">
	import { onMount } from "svelte";
	import { Button, FeatureCard, MarketingNav } from "@yard/shared/ui";
	import { CANVAS, FAQ, FEATURES, HERO, NAV_LINKS, SITE, TEAMS } from "#lib/marketing/content.ts";
	import ProductScene from "#lib/marketing/ProductScene.svelte";
	import Seo from "#lib/marketing/Seo.svelte";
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
			featureList: [...CANVAS.items.map((item) => item.title), ...FEATURES.map((feature) => feature.title)],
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

<!-- The violet glow is the gradient from yard-home.dc.html, which has no token. -->
<div
	class="min-h-screen overflow-x-clip bg-bg-deep text-fg"
	style="background-image: radial-gradient(1200px 600px at 70% -10%, rgba(124, 92, 240, 0.22), transparent 60%); background-repeat: no-repeat"
>
	<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">
		<header><MarketingNav links={NAV_LINKS} signInHref="/signin" startHref={signedIn ? "/app" : "/signup"} {signedIn} /></header>

		<main>
		<section class="flex max-w-[860px] flex-col items-start gap-[22px] pb-[44px] pt-[56px] md:gap-[26px] md:pb-[64px] md:pt-[96px]">
			<h1 class="m-0 text-balance text-[clamp(40px,4.2vw+23.6px,72px)] font-semibold leading-[1.02] tracking-[-.04em]">{HERO.headline}</h1>
			<p class="m-0 max-w-[640px] text-pretty text-[16.5px] leading-[1.55] text-fg-3 md:text-[19px]">{HERO.lead}</p>
			<div class="flex flex-wrap gap-[10px]">
				<Button variant="light" size="lg" href="/signup">Start a workspace →</Button>
				<Button variant="outline" size="lg" href="/signin">Sign in</Button>
			</div>
		</section>

		<section id="product" aria-label="A Yard workspace: a shared canvas with notes, an image, a file, a link, a repository and a project, with teammates' cursors" class="scroll-mt-[24px] rounded-[16px] border border-line-soft bg-surface p-[6px] shadow-hero md:p-[10px]">
			<ProductScene />
		</section>

		<section id="canvas" class="flex scroll-mt-[24px] flex-col gap-[28px] pb-[40px] pt-[72px] md:gap-[40px] md:pt-[110px]">
			<div class="flex max-w-[640px] flex-col gap-[10px]">
				<span class="font-mono text-[11px] font-medium tracking-[.08em] text-accent">{CANVAS.eyebrow}</span>
				<h2 class="m-0 text-[clamp(28px,2vw+20.2px,40px)] font-semibold leading-[1.1] tracking-[-.03em]">{CANVAS.heading}</h2>
			</div>
			<div class="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-[14px]">
				{#each CANVAS.items as item (item.eyebrow)}
					<FeatureCard eyebrow={item.eyebrow} title={item.title} body={item.body} />
				{/each}
			</div>
		</section>

		<section id="teams" class="mt-[40px] flex scroll-mt-[24px] flex-col gap-[24px] border-t border-line-faint pb-[64px] pt-[48px] md:pb-[100px] md:pt-[60px]">
			<h2 class="m-0 text-[clamp(24px,1.4vw+18.5px,32px)] font-semibold leading-[1.15] tracking-[-.02em]">{TEAMS.heading}</h2>
			<div class="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[34px]">
				{#each TEAMS.groups as group (group.title)}
					<div class="flex flex-col gap-[8px]">
						<h3 class="m-0 text-[15px] font-semibold">{group.title}</h3>
						<p class="m-0 text-[13.5px] leading-[1.55] text-fg-3">{group.body}</p>
					</div>
				{/each}
			</div>
		</section>

		<section class="flex flex-col gap-[24px] border-t border-line-faint pb-[64px] pt-[48px] md:pb-[100px] md:pt-[60px]">
			<span class="font-mono text-[11px] font-medium tracking-[.08em] text-accent">UNDER THE HOOD</span>
			<div class="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[34px]">
				{#each FEATURES as feature (feature.title)}
					<div class="flex flex-col gap-[8px]">
						<h3 class="m-0 text-[15px] font-semibold">{feature.title}</h3>
						<p class="m-0 text-[13.5px] leading-[1.55] text-fg-3">{feature.body}</p>
					</div>
				{/each}
			</div>
		</section>

		<section id="faq" class="flex scroll-mt-[24px] flex-col gap-[24px] border-t border-line-faint pb-[64px] pt-[48px] md:pb-[100px] md:pt-[60px]">
			<h2 class="m-0 text-[clamp(24px,1.4vw+18.5px,32px)] font-semibold leading-[1.15] tracking-[-.02em]">Questions</h2>
			<dl class="m-0 grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-x-[34px] gap-y-[26px]">
				{#each FAQ as item (item.q)}
					<div class="flex flex-col gap-[8px]">
						<dt class="text-[15px] font-semibold">{item.q}</dt>
						<dd class="m-0 text-[13.5px] leading-[1.6] text-fg-3">{item.a}</dd>
					</div>
				{/each}
			</dl>
		</section>
		</main>

		<SiteFooter />
	</div>
</div>
