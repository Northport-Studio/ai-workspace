<script lang="ts">
	import { onMount } from "svelte";
	import { Button, FeatureCard, MarketingNav } from "@horus/shared/ui";
	import { FEATURES, FOOTER_LINKS, HERO, HOW, NAV_LINKS } from "#lib/marketing/content.ts";
	import ProductScene from "#lib/marketing/ProductScene.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";

	// Prerendered signed out; the session is only looked up in the browser.
	let signedIn = $state(false);
	onMount(async () => {
		await auth.ensureIfSeen();
		signedIn = auth.status === "authed";
	});
</script>

<svelte:head>
	<title>Horus · AI workspaces for shipping software</title>
	<meta name="description" content={HERO.lead} />
</svelte:head>

<!-- The violet glow is the gradient from horus-home.dc.html, which has no token. -->
<div
	class="min-h-screen overflow-x-clip bg-bg-deep text-fg"
	style="background-image: radial-gradient(1200px 600px at 70% -10%, rgba(124, 92, 240, 0.22), transparent 60%); background-repeat: no-repeat"
>
	<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">
		<MarketingNav links={NAV_LINKS} signInHref="/signin" startHref={signedIn ? "/app" : "/signup"} {signedIn} />

		<section class="flex max-w-[860px] flex-col items-start gap-[22px] pb-[44px] pt-[56px] md:gap-[26px] md:pb-[64px] md:pt-[96px]">
			<span class="rounded-full border border-accent/35 px-[10px] py-[5px] font-mono text-[10.5px] font-medium tracking-[.06em] text-accent-text min-[480px]:text-[11.5px]">
				{HERO.pill}
			</span>
			<h1 class="m-0 text-balance text-[clamp(40px,4.2vw+23.6px,72px)] font-semibold leading-[1.02] tracking-[-.04em]">{HERO.headline}</h1>
			<p class="m-0 max-w-[640px] text-pretty text-[16.5px] leading-[1.55] text-fg-3 md:text-[19px]">{HERO.lead}</p>
			<div class="flex flex-wrap gap-[10px]">
				<Button variant="light" size="lg" href="/signup">Start a workspace →</Button>
				<Button variant="outline" size="lg" href="/signin">Sign in</Button>
			</div>
		</section>

		<section id="product" class="scroll-mt-[24px] rounded-[16px] border border-line-soft bg-surface p-[6px] shadow-hero md:p-[10px]">
			<ProductScene />
		</section>

		<section id="how" class="flex scroll-mt-[24px] flex-col gap-[28px] pb-[40px] pt-[72px] md:gap-[40px] md:pt-[110px]">
			<div class="flex max-w-[640px] flex-col gap-[10px]">
				<span class="font-mono text-[11px] font-medium tracking-[.08em] text-accent">{HOW.eyebrow}</span>
				<h2 class="m-0 text-[clamp(28px,2vw+20.2px,40px)] font-semibold leading-[1.1] tracking-[-.03em]">{HOW.heading}</h2>
			</div>
			<div class="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-[14px]">
				{#each HOW.steps as step (step.eyebrow)}
					<FeatureCard eyebrow={step.eyebrow} title={step.title} body={step.body} />
				{/each}
			</div>
		</section>

		<section class="mt-[40px] grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[34px] border-t border-line-faint pb-[64px] pt-[48px] md:pb-[100px] md:pt-[60px]">
			{#each FEATURES as feature (feature.title)}
				<div class="flex flex-col gap-[8px]">
					<h3 class="m-0 text-[15px] font-semibold">{feature.title}</h3>
					<p class="m-0 text-[13.5px] leading-[1.55] text-fg-3">{feature.body}</p>
				</div>
			{/each}
		</section>

		<footer class="flex items-center gap-[16px] border-t border-line-faint pb-[40px] pt-[28px] text-[12.5px] text-fg-5">
			<span>© 2026 Horus</span>
			<div class="flex-1"></div>
			{#each FOOTER_LINKS as label (label)}
				<span>{label}</span>
			{/each}
		</footer>
	</div>
</div>
