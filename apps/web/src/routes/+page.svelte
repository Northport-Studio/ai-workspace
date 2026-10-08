<script lang="ts">
	import { onMount } from "svelte";
	import { Button, Icon, PresenceCursor } from "@yard/shared/ui";
	import { ACCESS_CTA, CLOSING, DEMO_VIDEO, FAQ, FAQ_HEADING, HERO, HOW, PROBLEM, SITE, TRUST } from "#lib/marketing/content.ts";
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

	// Prerendered signed out; the session is only looked up in the browser.
	let signedIn = $state(false);
	onMount(async () => {
		await auth.ensureIfSeen();
		signedIn = auth.status === "authed";
	});
</script>

<Seo title={SITE.title} description={SITE.description} path="/" {schema} />

<!--
	One visual idea, taken from the product: the video is framed the way Yard draws a block you have selected for the
	agent (the accent ring and corner grips), with a teammate's cursor on it. No decoration that is not in the app.
-->
<div class="min-h-screen overflow-x-clip bg-bg-deep text-fg">
	<SiteHeader {signedIn} />
	<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">
		<main>
			<section class="flex flex-col gap-[22px] pb-[40px] pt-[40px] md:grid md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-end md:gap-[48px] md:pb-[56px] md:pt-[80px]">
				<h1 class="m-0 text-balance text-[clamp(38px,4.2vw+16px,72px)] font-semibold leading-[1.02] tracking-[-.045em]">{HERO.headline}</h1>
				<div class="flex flex-col gap-[22px] md:pb-[6px]">
					<p class="m-0 text-pretty text-[16.5px] leading-[1.55] text-fg-3 md:text-[17px]">{HERO.lead}</p>
					<div class="flex flex-wrap gap-[10px]">
						<Button variant="light" size="lg" href={ACCESS_CTA.href}>{ACCESS_CTA.label}</Button>
						<Button variant="outline" size="lg" href={HERO.secondary.href}><Icon name="play" size={13} />{HERO.secondary.label}</Button>
					</div>
					<p class="m-0 text-[13px] text-fg-4">{HERO.note}</p>
				</div>
			</section>

			<section id="demo" aria-label={DEMO_VIDEO.caption} class="scroll-mt-[92px] pb-[16px] pt-[8px]">
				<figure class="selected-block relative m-0 rounded-[14px]" data-demo-video>
					<div class="relative overflow-hidden rounded-[14px] bg-surface">
						{#if video.kind === "file"}
							<!-- svelte-ignore a11y_media_has_caption (the track is there once DEMO_VIDEO.captions is set) -->
							<video class="block aspect-video h-full w-full" controls preload="none" poster={DEMO_VIDEO.poster || undefined} src={video.src} aria-label={DEMO_VIDEO.caption}>
								{#if DEMO_VIDEO.captions}<track kind="captions" src={DEMO_VIDEO.captions} srclang="en" label="English" default />{/if}
							</video>
						{:else if video.kind === "embed"}
							<iframe class="block aspect-video w-full border-0" src={video.src} title={DEMO_VIDEO.caption} loading="lazy" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>
						{:else}
							<!-- No video yet: the product scene stands in, under a flat scrim, with the placeholder in its lower left. -->
							<div class="relative" role="img" aria-label={DEMO_VIDEO.sceneLabel}>
								<div aria-hidden="true"><ProductScene /></div>
								<div class="absolute inset-0 bg-bg-deep/45"></div>
								<div class="absolute bottom-[14px] left-[14px] flex items-center gap-[12px] rounded-[12px] border border-line bg-bg-deep p-[8px] pr-[16px] md:bottom-[24px] md:left-[24px]">
									<span class="flex size-[36px] items-center justify-center rounded-[8px] bg-fg text-on-light md:size-[44px]"><Icon name="play" size={16} /></span>
									<span class="flex flex-col">
										<span class="text-[13.5px] font-medium text-fg md:text-[14.5px]">{DEMO_VIDEO.placeholder}</span>
										<span class="hidden text-[12.5px] text-fg-4 sm:block">{DEMO_VIDEO.caption}</span>
									</span>
								</div>
							</div>
						{/if}
					</div>
					{#each ["-left-[5px] -top-[5px]", "-right-[5px] -top-[5px]", "-bottom-[5px] -left-[5px]", "-bottom-[5px] -right-[5px]"] as pos (pos)}
						<span class={["pointer-events-none absolute size-[10px] rounded-[3px] border border-accent bg-fg", pos]} aria-hidden="true"></span>
					{/each}
					<div class="pointer-events-none absolute right-[18%] top-[-14px] hidden md:block"><PresenceCursor x={0} y={0} name="Henrik" colorClass="bg-avatar-4" /></div>
				</figure>
			</section>

			<section id="how" class="flex scroll-mt-[92px] flex-col gap-[28px] pb-[48px] pt-[48px] md:gap-[40px] md:pt-[64px]">
				<div class="flex flex-col gap-[8px]">
					<h2 class="m-0 text-balance text-[clamp(26px,1.6vw+20px,36px)] font-semibold leading-[1.1] tracking-[-.03em]">{HOW.heading}</h2>
					<p class="m-0 text-[15px] text-fg-3">{HOW.lead}</p>
				</div>
				<ol class="m-0 grid list-none gap-x-[28px] gap-y-[28px] p-0 sm:grid-cols-2 lg:grid-cols-4">
					{#each HOW.steps as step, i (step.title)}
						<li class="flex flex-col gap-[10px] border-t border-line-2 pt-[18px]">
							<span class="font-mono text-[13px] text-fg-4">{String(i + 1).padStart(2, "0")}</span>
							<h3 class="m-0 text-[16px] font-semibold leading-[1.3]">{step.title}</h3>
							<p class="m-0 text-[14px] leading-[1.6] text-fg-3">{step.body}</p>
						</li>
					{/each}
				</ol>
			</section>

			<section id="problem" class="flex scroll-mt-[92px] flex-col gap-[28px] border-t border-line-faint pb-[56px] pt-[48px] md:gap-[40px] md:pb-[96px] md:pt-[72px]">
				<h2 class="m-0 max-w-[820px] text-balance text-[clamp(28px,2.4vw+18px,48px)] font-semibold leading-[1.08] tracking-[-.035em]">{PROBLEM.heading}</h2>
				<div class="grid gap-[32px] md:grid-cols-2 md:gap-0">
					{#each [PROBLEM.today, PROBLEM.yard] as side, s (side.label)}
						<div class={["flex flex-col gap-[16px]", s === 0 ? "md:pr-[40px]" : "border-l-2 border-accent pl-[20px] md:pl-[40px]"]}>
							<h3 class={["m-0 text-[14px] font-semibold", s === 0 ? "text-fg-4" : "text-fg"]}>{side.label}</h3>
							<ul class="m-0 flex list-none flex-col gap-[14px] p-0">
								{#each side.lines as line (line)}
									<li class={["text-[16px] leading-[1.55]", s === 0 ? "text-fg-4" : "text-fg-2"]}>{line}</li>
								{/each}
							</ul>
						</div>
					{/each}
				</div>
			</section>

			<section id="security" class="flex scroll-mt-[92px] flex-col gap-[28px] border-t border-line-faint pb-[56px] pt-[48px] md:gap-[40px] md:pb-[96px] md:pt-[72px]">
				<div class="flex max-w-[640px] flex-col gap-[8px]">
					<h2 class="m-0 text-balance text-[clamp(26px,1.6vw+20px,36px)] font-semibold leading-[1.1] tracking-[-.03em]">{TRUST.heading}</h2>
					<p class="m-0 text-[15px] text-fg-3">{TRUST.lead}</p>
				</div>
				<dl class="m-0 grid gap-x-[48px] md:grid-cols-2">
					{#each TRUST.items as item (item.title)}
						<div class="flex flex-col gap-[8px] border-t border-line-2 py-[22px]">
							<dt class="text-[16px] font-semibold">{item.title}</dt>
							<dd class="m-0 flex flex-col gap-[8px]">
								<span class="max-w-[520px] text-[14.5px] leading-[1.6] text-fg-3">{item.body}</span>
								{#if item.link}<a href={item.link.href} class="text-[13px] text-fg-2 underline decoration-line-2 underline-offset-[3px] hover:decoration-fg-3">{item.link.label} →</a>{/if}
							</dd>
						</div>
					{/each}
				</dl>
			</section>

			<section id="faq" class="grid scroll-mt-[92px] gap-[24px] border-t border-line-faint pb-[56px] pt-[48px] md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-[48px] md:pb-[96px] md:pt-[72px]">
				<h2 class="m-0 text-[clamp(26px,1.6vw+20px,36px)] font-semibold leading-[1.1] tracking-[-.03em]">{FAQ_HEADING}</h2>
				<div class="flex flex-col">
					{#each FAQ as item (item.q)}
						<details class="faq group border-b border-line-faint">
							<summary class="flex cursor-pointer list-none items-center justify-between gap-[16px] py-[18px] text-[15.5px] font-medium text-fg">
								{item.q}
								<Icon name="plus" size={14} class="flex-none text-fg-4 transition-transform duration-150 group-open:rotate-45" />
							</summary>
							<p class="m-0 max-w-[680px] pb-[20px] text-[14.5px] leading-[1.65] text-fg-3">{item.a}</p>
						</details>
					{/each}
				</div>
			</section>

			<section id="join" class="flex scroll-mt-[92px] flex-col gap-[22px] border-t border-line-faint pb-[72px] pt-[56px] md:flex-row md:items-end md:justify-between md:gap-[48px] md:pb-[112px] md:pt-[88px]">
				<div class="flex max-w-[720px] flex-col gap-[14px]">
					<h2 class="m-0 text-balance text-[clamp(28px,2.4vw+18px,48px)] font-semibold leading-[1.08] tracking-[-.035em]">{CLOSING.heading}</h2>
					<p class="m-0 max-w-[520px] text-[16px] leading-[1.55] text-fg-3">{CLOSING.lead}</p>
				</div>
				<div class="flex-none"><Button variant="light" size="lg" href={ACCESS_CTA.href}>{ACCESS_CTA.label}</Button></div>
			</section>
		</main>

		<SiteFooter />
	</div>
</div>

<style>
	/* The selection ring of a canvas block (BlockFrame's --shadow-selected), without its drop shadow. */
	.selected-block {
		box-shadow: 0 0 0 2px var(--color-accent);
	}
	.faq summary::-webkit-details-marker {
		display: none;
	}
</style>
