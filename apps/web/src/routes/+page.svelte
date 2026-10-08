<script lang="ts">
	import { onMount } from "svelte";
	import { Button, Icon, type IconName } from "@yard/shared/ui";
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

	// The trust cards in a bento grid: wide, narrow / narrow, wide / wide, narrow on large screens.
	const TRUST_ICONS: IconName[] = ["lock", "pull-request", "user", "terminal", "commit", "grid"];
	const wide = (i: number) => i % 4 === 0 || i % 4 === 3;

	// Prerendered signed out; the session is only looked up in the browser.
	let signedIn = $state(false);
	onMount(async () => {
		await auth.ensureIfSeen();
		signedIn = auth.status === "authed";
	});
</script>

<Seo title={SITE.title} description={SITE.description} path="/" {schema} />

<div class="relative min-h-screen overflow-x-clip bg-bg-deep text-fg">
	<!-- The abstract backdrop behind the hero and the video: an aurora of the accent, a fading line grid and grain. -->
	<div class="pointer-events-none absolute inset-x-0 top-0 h-[1100px]" aria-hidden="true">
		<div class="aurora absolute inset-0"></div>
		<div class="grid-lines absolute inset-0"></div>
		<div class="grain absolute inset-0"></div>
	</div>

	<div class="relative">
		<SiteHeader {signedIn} />
		<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">
			<main>
				<section class="mx-auto flex max-w-[980px] flex-col items-center gap-[22px] pb-[48px] pt-[48px] text-center md:gap-[26px] md:pb-[64px] md:pt-[88px]">
					<h1 class="headline m-0 text-balance text-[clamp(38px,4.6vw+18px,76px)] font-semibold leading-[1.02] tracking-[-.045em]">{HERO.headline}</h1>
					<p class="m-0 max-w-[640px] text-pretty text-[16.5px] leading-[1.55] text-fg-3 md:text-[19px]">{HERO.lead}</p>
					<div class="flex flex-wrap justify-center gap-[10px] pt-[4px]">
						<Button variant="light" size="lg" href={ACCESS_CTA.href}>{ACCESS_CTA.label}</Button>
						<Button variant="outline" size="lg" href={HERO.secondary.href}><Icon name="play" size={13} />{HERO.secondary.label}</Button>
					</div>
					<p class="m-0 flex items-center gap-[8px] text-[13px] text-fg-4"><span class="size-[6px] rounded-full bg-green" aria-hidden="true"></span>{HERO.note}</p>
				</section>

				<section id="demo" aria-label={DEMO_VIDEO.caption} class="scroll-mt-[92px]">
					<figure class="video-frame relative m-0 rounded-[18px] p-[1px]" data-demo-video>
						<div class="relative overflow-hidden rounded-[17px] bg-surface">
							{#if video.kind === "file"}
								<!-- svelte-ignore a11y_media_has_caption (the track is there once DEMO_VIDEO.captions is set) -->
								<video class="block aspect-video h-full w-full" controls preload="none" poster={DEMO_VIDEO.poster || undefined} src={video.src} aria-label={DEMO_VIDEO.caption}>
									{#if DEMO_VIDEO.captions}<track kind="captions" src={DEMO_VIDEO.captions} srclang="en" label="English" default />{/if}
								</video>
							{:else if video.kind === "embed"}
								<iframe class="block aspect-video w-full border-0" src={video.src} title={DEMO_VIDEO.caption} loading="lazy" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>
							{:else}
								<!-- No video yet: the product scene stands in, dimmed, with the placeholder over it. -->
								<div class="relative p-[6px] md:p-[10px]" role="img" aria-label={DEMO_VIDEO.sceneLabel}>
									<div class="opacity-50 blur-[1.5px]" aria-hidden="true"><ProductScene /></div>
									<div class="veil absolute inset-0 flex flex-col items-center justify-center gap-[16px]">
										<span class="play flex size-[60px] items-center justify-center rounded-full bg-fg text-on-light md:size-[84px]"><Icon name="play" size={26} /></span>
										<span class="text-[14px] font-medium text-fg md:text-[15px]">{DEMO_VIDEO.placeholder}</span>
									</div>
								</div>
							{/if}
						</div>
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
								<span class="font-mono text-[13px] text-accent-text">{String(i + 1).padStart(2, "0")}</span>
								<h3 class="m-0 text-[16px] font-semibold leading-[1.3]">{step.title}</h3>
								<p class="m-0 text-[14px] leading-[1.6] text-fg-3">{step.body}</p>
							</li>
						{/each}
					</ol>
				</section>

				<section id="problem" class="flex scroll-mt-[92px] flex-col gap-[28px] pb-[56px] pt-[48px] md:gap-[40px] md:pb-[96px] md:pt-[72px]">
					<h2 class="m-0 max-w-[820px] text-balance text-[clamp(28px,2.4vw+18px,48px)] font-semibold leading-[1.08] tracking-[-.035em]">{PROBLEM.heading}</h2>
					<div class="grid gap-[14px] md:grid-cols-2">
						{#each [PROBLEM.today, PROBLEM.yard] as side, s (side.label)}
							<div class={["flex flex-col gap-[16px] rounded-[16px] border p-[22px] md:p-[28px]", s === 0 ? "border-line bg-surface/50" : "accent-card border-accent/30"]}>
								<h3 class={["m-0 text-[13px] font-medium", s === 0 ? "text-fg-4" : "text-accent-text"]}>{side.label}</h3>
								<ul class="m-0 flex list-none flex-col gap-[12px] p-0">
									{#each side.lines as line (line)}
										<li class={["flex gap-[12px] text-[15px] leading-[1.55]", s === 0 ? "text-fg-3" : "text-fg-2"]}>
											<Icon name={s === 0 ? "minus" : "check"} size={14} class={["mt-[4px] flex-none", s === 0 ? "text-fg-6" : "text-accent"].join(" ")} />
											<span>{line}</span>
										</li>
									{/each}
								</ul>
							</div>
						{/each}
					</div>
				</section>

				<section id="security" class="flex scroll-mt-[92px] flex-col gap-[28px] pb-[56px] pt-[24px] md:gap-[40px] md:pb-[96px]">
					<div class="flex max-w-[640px] flex-col gap-[8px]">
						<h2 class="m-0 text-balance text-[clamp(26px,1.6vw+20px,36px)] font-semibold leading-[1.1] tracking-[-.03em]">{TRUST.heading}</h2>
						<p class="m-0 text-[15px] text-fg-3">{TRUST.lead}</p>
					</div>
					<div class="grid gap-[14px] md:grid-cols-3">
						{#each TRUST.items as item, i (item.title)}
							<div class={["bento relative flex flex-col gap-[10px] overflow-hidden rounded-[16px] border border-line bg-surface p-[22px] md:p-[26px]", wide(i) && "md:col-span-2"]}>
								<span class="flex size-[34px] items-center justify-center rounded-[10px] border border-line-2 bg-surface-3 text-accent-text"><Icon name={TRUST_ICONS[i] ?? "lock"} size={16} /></span>
								<h3 class="m-0 pt-[6px] text-[16px] font-semibold">{item.title}</h3>
								<p class="m-0 max-w-[520px] text-[14px] leading-[1.6] text-fg-3">{item.body}</p>
								{#if item.link}<a href={item.link.href} class="mt-auto pt-[4px] text-[13px] text-accent-link hover:text-accent-link-hover">{item.link.label} →</a>{/if}
							</div>
						{/each}
					</div>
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

				<section id="join" class="closing relative mb-[64px] flex scroll-mt-[92px] flex-col items-center gap-[18px] overflow-hidden rounded-[24px] border border-accent/25 px-[22px] py-[56px] text-center md:mb-[96px] md:py-[88px]">
					<div class="grid-lines pointer-events-none absolute inset-0" aria-hidden="true"></div>
					<h2 class="relative m-0 max-w-[720px] text-balance text-[clamp(28px,2.4vw+18px,48px)] font-semibold leading-[1.08] tracking-[-.035em]">{CLOSING.heading}</h2>
					<p class="relative m-0 max-w-[520px] text-[16px] leading-[1.55] text-fg-3">{CLOSING.lead}</p>
					<div class="relative pt-[6px]"><Button variant="light" size="lg" href={ACCESS_CTA.href}>{ACCESS_CTA.label}</Button></div>
				</section>
			</main>

			<SiteFooter />
		</div>
	</div>
</div>

<style>
	/* Abstract shapes from the design tokens only: the accent mixed down to transparent. */
	.aurora {
		background:
			radial-gradient(900px 520px at 50% -8%, color-mix(in oklab, var(--color-accent-strong) 34%, transparent), transparent 65%),
			radial-gradient(520px 380px at 12% 18%, color-mix(in oklab, var(--color-org-4) 16%, transparent), transparent 70%),
			radial-gradient(520px 380px at 88% 22%, color-mix(in oklab, var(--color-org-5) 14%, transparent), transparent 70%);
	}
	.grid-lines {
		background-image:
			linear-gradient(to right, var(--color-line-dim) 1px, transparent 1px),
			linear-gradient(to bottom, var(--color-line-dim) 1px, transparent 1px);
		background-size: 56px 56px;
		background-position: center top;
		mask-image: radial-gradient(ellipse 70% 60% at 50% 20%, black, transparent 75%);
	}
	/* Film grain: a noise texture drawn as an image, so it has no colour of its own. */
	.grain {
		opacity: 0.18;
		mix-blend-mode: overlay;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
		mask-image: linear-gradient(to bottom, black, transparent);
	}
	.headline {
		background: linear-gradient(180deg, var(--color-fg) 30%, var(--color-fg-3));
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
	}
	/* A hairline border that catches the light at the top, and a glow under the frame. */
	.video-frame {
		background: linear-gradient(180deg, color-mix(in oklab, var(--color-accent) 55%, transparent), var(--color-line) 40%, var(--color-line-faint));
		box-shadow:
			0 40px 120px -30px color-mix(in oklab, var(--color-accent-strong) 45%, transparent),
			var(--shadow-popover);
	}
	.veil {
		background: radial-gradient(ellipse 45% 55% at 50% 50%, color-mix(in oklab, var(--color-bg-deep) 85%, transparent), color-mix(in oklab, var(--color-bg-deep) 35%, transparent));
	}
	.play {
		box-shadow:
			0 0 0 10px color-mix(in oklab, var(--color-fg) 10%, transparent),
			0 20px 60px -10px color-mix(in oklab, var(--color-accent-strong) 70%, transparent);
	}
	.accent-card {
		background:
			radial-gradient(420px 220px at 100% 0%, color-mix(in oklab, var(--color-accent-strong) 22%, transparent), transparent 70%),
			var(--color-surface);
	}
	.bento::after {
		content: "";
		position: absolute;
		inset: 0;
		pointer-events: none;
		background: radial-gradient(360px 200px at 100% 0%, color-mix(in oklab, var(--color-accent) 9%, transparent), transparent 70%);
	}
	.faq summary::-webkit-details-marker {
		display: none;
	}
	.closing {
		background:
			radial-gradient(700px 360px at 50% 120%, color-mix(in oklab, var(--color-accent-strong) 40%, transparent), transparent 70%),
			radial-gradient(500px 300px at 0% 0%, color-mix(in oklab, var(--color-org-4) 14%, transparent), transparent 70%),
			var(--color-surface);
	}
</style>
