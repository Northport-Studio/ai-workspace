<script lang="ts">
	/* The home page (O41), prerendered: hero and shot, the logo strip, 01 Linked objects, 02 Local and remote, 03 What's
	   new from docs/changelog.md, and the dark call to action. */
	import { onMount } from "svelte";
	import { Icon } from "@yard/shared/ui";
	import { DOWNLOAD, HOME, SITE } from "#lib/marketing/content.ts";
	import Hero from "#lib/marketing/home/Hero.svelte";
	import LinkedObjects from "#lib/marketing/home/LinkedObjects.svelte";
	import LocalRemote from "#lib/marketing/home/LocalRemote.svelte";
	import LogoStrip from "#lib/marketing/home/LogoStrip.svelte";
	import WhatsNew from "#lib/marketing/home/WhatsNew.svelte";
	import Seo from "#lib/marketing/Seo.svelte";
	import { PAGES } from "#lib/marketing/seo.ts";
	import { type ChangeFilter, filterChanges } from "#lib/site/changelog.ts";
	import { CHANGES, YARD_MINOR, YARD_VERSION } from "#lib/site/changelog-source.ts";
	import { SiteSession } from "#lib/site/site-session.svelte.ts";
	import SitePage from "#lib/site/SitePage.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";

	const site = new SiteSession();
	onMount(() => site.start());

	let filter = $state<ChangeFilter>("all"); // ui-state: which kind of change the list shows
	const shown = $derived(filterChanges(CHANGES, filter).slice(0, 8));
	const pill = CHANGES.find((entry) => entry.area !== "Smaller, cleaner, faster")?.area ?? "What's new";

	const schema = [
		{ "@context": "https://schema.org", "@type": "SoftwareApplication", name: SITE.name, description: SITE.description, applicationCategory: "DeveloperApplication", operatingSystem: "macOS, Windows, Linux, Web", softwareVersion: YARD_VERSION, offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" } },
		{ "@context": "https://schema.org", "@type": "Organization", name: SITE.name, url: SITE.url },
	];
</script>

<Seo title={PAGES.home.title} description={PAGES.home.description} path={PAGES.home.path} {schema} />

<SitePage current="/" heroDownload signedIn={site.signedIn} status={site.status.line} theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} page="home">
	<Hero version={YARD_MINOR} {pill} signedIn={site.signedIn} theme={appearance.theme} />
	<LogoStrip />
	<LinkedObjects theme={appearance.theme} />
	<LocalRemote theme={appearance.theme} />
	<WhatsNew entries={shown} total={CHANGES.length} version={YARD_VERSION} {filter} onfilter={(value) => (filter = value)} />
	<section class="p-site-section tight" aria-labelledby="cta-title">
		<div class="p-site-wrap">
			<div class="p-site-cta p-dark">
				<div>
					<h2 class="p-site-h2" id="cta-title">{HOME.cta.title}</h2>
					<p class="p-site-body">{HOME.cta.body}</p>
				</div>
				<div class="p-site-actions" style:margin="0">
					<a class="p-btn xl primary" href={DOWNLOAD.href}><Icon name="download" class="p-i" />{DOWNLOAD.label}</a>
					<a class="p-btn xl" href="/pricing">See pricing</a>
				</div>
			</div>
		</div>
	</section>
</SitePage>
