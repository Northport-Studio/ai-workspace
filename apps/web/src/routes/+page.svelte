<script lang="ts">
	import { onMount } from "svelte";
	import { Button, FeatureCard, Segmented } from "@yard/shared/ui";
	import { DEMOS } from "#lib/docs/demos/index.ts";
	import { CLOSING, DEMO_VIDEO, FAQ, FAQ_HEADING, HERO, HOW, PROBLEM, PRODUCT, SITE, TRUST, TRY, WAITLIST_CTA } from "#lib/marketing/content.ts";
	import { inView } from "#lib/marketing/in-view.ts";
	import ProductScene from "#lib/marketing/ProductScene.svelte";
	import Seo from "#lib/marketing/Seo.svelte";
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import { videoSource } from "#lib/marketing/video.ts";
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

	const video = videoSource(DEMO_VIDEO.url);

	// The demos mount once the section is near the viewport: the prerendered page carries none of them.
	let demosNear = $state(false);
	let demoId = $state(TRY.demos[0]!.id);
	const demo = $derived(DEMOS[demoId]!);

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
	<SiteHeader {signedIn} />
	<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">

		<main>
		<section class="flex max-w-[860px] flex-col items-start gap-[22px] pb-[44px] pt-[48px] md:gap-[26px] md:pb-[64px] md:pt-[88px]">
			<span class="rounded-full border border-accent/35 px-[10px] py-[5px] font-mono text-[11px] font-medium tracking-[.06em] text-accent-text md:text-[11.5px]">{HERO.pill}</span>
			<h1 class="m-0 text-balance text-[clamp(36px,4.2vw+20px,68px)] font-semibold leading-[1.03] tracking-[-.04em]">{HERO.headline}</h1>
			<p class="m-0 max-w-[660px] text-pretty text-[16.5px] leading-[1.55] text-fg-3 md:text-[19px]">{HERO.lead}</p>
			<div class="flex flex-wrap gap-[10px]">
				<Button variant="light" size="lg" href={WAITLIST_CTA.href}>{WAITLIST_CTA.label}</Button>
				<Button variant="outline" size="lg" href={HERO.secondary.href}>{HERO.secondary.label}</Button>
			</div>
		</section>

		<section id="product" aria-label={PRODUCT.label} class="scroll-mt-[92px] rounded-[16px] border border-line-soft bg-surface p-[6px] shadow-hero md:p-[10px]">
			<ProductScene />
		</section>

		<section id="problem" class="flex scroll-mt-[92px] flex-col gap-[18px] pb-[8px] pt-[72px] md:pt-[110px]">
			<span class="font-mono text-[11px] font-medium tracking-[.08em] text-accent">{PROBLEM.eyebrow}</span>
			<h2 class="m-0 max-w-[760px] text-balance text-[clamp(28px,2vw+20.2px,40px)] font-semibold leading-[1.1] tracking-[-.03em]">{PROBLEM.heading}</h2>
			<ul class="m-0 flex max-w-[680px] list-none flex-col gap-[10px] p-0">
				{#each PROBLEM.lines as line (line)}
					<li class="flex gap-[12px] text-[16px] leading-[1.55] text-fg-3 md:text-[17px]"><span class="flex-none text-fg-5" aria-hidden="true">—</span><span>{line}</span></li>
				{/each}
			</ul>
		</section>

		<section id="how" class="flex scroll-mt-[92px] flex-col gap-[28px] pb-[40px] pt-[72px] md:gap-[40px] md:pt-[100px]">
			<div class="flex max-w-[640px] flex-col gap-[10px]">
				<span class="font-mono text-[11px] font-medium tracking-[.08em] text-accent">{HOW.eyebrow}</span>
				<h2 class="m-0 text-balance text-[clamp(28px,2vw+20.2px,40px)] font-semibold leading-[1.1] tracking-[-.03em]">{HOW.heading}</h2>
			</div>
			<ol class="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-[14px] p-0">
				{#each HOW.steps as step (step.eyebrow)}
					<li class="contents"><FeatureCard eyebrow={step.eyebrow} title={step.title} body={step.body} /></li>
				{/each}
			</ol>
		</section>

		<section id="try" class="flex scroll-mt-[92px] flex-col gap-[24px] pb-[64px] pt-[48px] md:gap-[32px] md:pb-[100px] md:pt-[72px]">
			<div class="grid items-center gap-[24px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-[48px]">
			<div class="flex flex-col gap-[10px]">
				<span class="font-mono text-[11px] font-medium tracking-[.08em] text-accent">{TRY.eyebrow}</span>
				<h2 class="m-0 text-balance text-[clamp(28px,2vw+20.2px,40px)] font-semibold leading-[1.1] tracking-[-.03em]">{TRY.heading}</h2>
				<p class="m-0 max-w-[520px] text-[14.5px] leading-[1.55] text-fg-3">{TRY.caption}</p>
			</div>

			<figure class="m-0 flex flex-col gap-[10px]" data-demo-video>
				<div class="aspect-video overflow-hidden rounded-[14px] border border-line bg-surface">
					{#if video.kind === "file"}
						<!-- svelte-ignore a11y_media_has_caption (the track is there once DEMO_VIDEO.captions is set) -->
						<video class="block h-full w-full" controls preload="none" poster={DEMO_VIDEO.poster || undefined} src={video.src} aria-label={DEMO_VIDEO.caption}>
							{#if DEMO_VIDEO.captions}<track kind="captions" src={DEMO_VIDEO.captions} srclang="en" label="English" default />{/if}
						</video>
					{:else if video.kind === "embed"}
						<iframe class="block h-full w-full border-0" src={video.src} title={DEMO_VIDEO.caption} loading="lazy" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>
					{:else}
						<div class="canvas-dots flex h-full w-full items-center justify-center bg-bg font-mono text-[12px] text-fg-4">{DEMO_VIDEO.placeholder}</div>
					{/if}
				</div>
				{#if video.kind !== "none"}<figcaption class="text-[13px] text-fg-4">{DEMO_VIDEO.caption}</figcaption>{/if}
			</figure>
			</div>

			<div class="flex flex-col gap-[14px]" use:inView={() => (demosNear = true)}>
				<div class="max-w-full self-start overflow-x-auto"><Segmented items={TRY.demos.map((d) => ({ value: d.id, label: d.tab }))} value={demoId} onchange={(v) => (demoId = v)} label={TRY.tabsLabel} /></div>
				<!-- The demos are laid out for a docs column; this keeps them at that width. -->
				<div class="w-full max-w-[820px]" data-home-demos>
					{#if demosNear}
						{#key demoId}
							<figure class="demo m-0" data-demo={demoId} aria-label={demo.title}>
								<demo.component />
							</figure>
						{/key}
					{:else}
						<div class="h-[420px] rounded-[14px] border border-line bg-surface"></div>
					{/if}
				</div>
			</div>
		</section>

		<section id="security" class="flex scroll-mt-[92px] flex-col gap-[28px] border-t border-line-faint pb-[64px] pt-[48px] md:gap-[36px] md:pb-[100px] md:pt-[72px]">
			<div class="flex max-w-[640px] flex-col gap-[10px]">
				<span class="font-mono text-[11px] font-medium tracking-[.08em] text-accent">{TRUST.eyebrow}</span>
				<h2 class="m-0 text-balance text-[clamp(28px,2vw+20.2px,40px)] font-semibold leading-[1.1] tracking-[-.03em]">{TRUST.heading}</h2>
			</div>
			<div class="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-x-[34px] gap-y-[28px]">
				{#each TRUST.items as item (item.title)}
					<div class="flex flex-col gap-[8px]">
						<h3 class="m-0 text-[15px] font-semibold">{item.title}</h3>
						<p class="m-0 text-[13.5px] leading-[1.55] text-fg-3">{item.body}</p>
						{#if item.link}<a href={item.link.href} class="text-[13px] text-accent-text hover:underline">{item.link.label} →</a>{/if}
					</div>
				{/each}
			</div>
		</section>

		<section id="faq" class="flex scroll-mt-[92px] flex-col gap-[24px] border-t border-line-faint pb-[64px] pt-[48px] md:pb-[100px] md:pt-[60px]">
			<h2 class="m-0 text-[clamp(24px,1.4vw+18.5px,32px)] font-semibold leading-[1.15] tracking-[-.02em]">{FAQ_HEADING}</h2>
			<dl class="m-0 grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-x-[34px] gap-y-[26px]">
				{#each FAQ as item (item.q)}
					<div class="flex flex-col gap-[8px]">
						<dt class="text-[15px] font-semibold">{item.q}</dt>
						<dd class="m-0 text-[13.5px] leading-[1.6] text-fg-3">{item.a}</dd>
					</div>
				{/each}
			</dl>
		</section>

		<section id="join" class="flex scroll-mt-[92px] flex-col items-start gap-[18px] border-t border-line-faint pb-[72px] pt-[56px] md:pb-[110px] md:pt-[80px]">
			<h2 class="m-0 max-w-[760px] text-balance text-[clamp(28px,2vw+20.2px,40px)] font-semibold leading-[1.1] tracking-[-.03em]">{CLOSING.heading}</h2>
			<p class="m-0 text-[16px] leading-[1.55] text-fg-3">{CLOSING.lead}</p>
			<Button variant="light" size="lg" href={WAITLIST_CTA.href}>{WAITLIST_CTA.label}</Button>
		</section>
		</main>

		<SiteFooter />
	</div>
</div>
