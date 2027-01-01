<script lang="ts">
	/* The Download page (O41): Yard for desktop's installers for this system first (DesktopDownloadsLive reads them from
	   the public releases), what the app does, the three ways to use Yard (SERVER_MODES, the same words as the desktop's first screen), and
	   the other ways in: the browser and the CLI. */
	import { onMount } from "svelte";
	import { SERVER_MODES, type ServerKind } from "@yard/shared/desktop";
	import { Icon } from "@yard/shared/ui";
	import { SITE } from "#lib/marketing/content.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import { PAGES } from "#lib/marketing/seo.ts";
	import { DesktopDownloadsLiveState } from "#lib/runners/desktop-downloads-live.svelte.ts";
	import DesktopDownloadsLive from "#lib/runners/DesktopDownloadsLive.svelte";
	import { YARD_VERSION } from "#lib/site/changelog-source.ts";
	import { SiteSession } from "#lib/site/site-session.svelte.ts";
	import SitePage from "#lib/site/SitePage.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";

	/**
	 * "No build yet" quietly: `GET /v1/desktop/latest` answers 404 while no desktop build is published, and the browser
	 * logs every 404. So the version is asked only once `/v1/runner/releases` says there are installers; without them
	 * the answer is a local 404 that never goes out, and the buttons say there is nothing to download yet.
	 */
	class QuietDownloads extends DesktopDownloadsLiveState {
		override load(userAgent: string, get: typeof fetch = fetch): () => void {
			let answer: (has: boolean) => void = () => {};
			const releases = new Promise<boolean>((done) => (answer = done));
			const hasDesktop = (res: Response) =>
				res
					.clone()
					.json()
					.then((body: { desktop?: unknown }) => !!body?.desktop)
					.catch(() => false);
			const quiet = (async (input: RequestInfo | URL, init?: RequestInit) => {
				const url = String(input);
				// The version waits for the releases' answer: no installers, no build, so nothing is asked.
				if (url.endsWith("/v1/desktop/latest")) return (await releases) ? get(input, init) : new Response(null, { status: 404 });
				if (!url.endsWith("/v1/runner/releases")) return get(input, init);
				try {
					const res = await get(input, init);
					answer(res.ok && (await hasDesktop(res)));
					return res;
				} catch (err) {
					answer(false);
					throw err;
				}
			}) as typeof fetch;
			return super.load(userAgent, quiet);
		}
	}

	const site = new SiteSession();
	const live = new QuietDownloads();
	onMount(() => site.start());

	const schema = [{ "@context": "https://schema.org", "@type": "SoftwareApplication", name: `${SITE.name} for desktop`, applicationCategory: "DeveloperApplication", operatingSystem: "macOS, Windows, Linux", softwareVersion: YARD_VERSION, offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" } }];

	const FIRST_RUN = [
		{ icon: "download" as const, b: "Install and press Connect", text: "The app checks this computer and offers to install or start Docker if it is missing." },
		{ icon: "user" as const, b: "Sign up in the browser", text: "Confirm the code it shows. This computer is added as your machine." },
		{ icon: "folder" as const, b: "Name your organization", text: "Its first project is made on this computer. Sign in to an agent now or later." },
	];

	const MODE_ICON: Record<ServerKind, "laptop" | "globe" | "server"> = { local: "laptop", official: "globe", custom: "server" };
	const MODE_KICKER: Record<ServerKind, string> = { local: "Private", official: "The default", custom: "Self-hosted" };

	const POINTS = [
		{ icon: "laptop" as const, b: "Runs on your computer", text: "projects, agents and their files stay on your disk" },
		{ icon: "activity" as const, b: "Lives in the tray", text: "see what is running and stop it from the menu bar" },
		{ icon: "refresh-cw" as const, b: "Updates itself", text: "and asks before it restarts a running agent" },
	];
</script>

<Seo title={PAGES.download.title} description={PAGES.download.description} path={PAGES.download.path} {schema} />

<SitePage current="/download" signedIn={site.signedIn} status={site.status.line} theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} page="download">
	<section class="p-site-hero" aria-labelledby="download-title" style:padding-bottom="48px">
		<div class="p-site-wrap">
			<span class="p-site-pill"><span class="p-badge accent">{YARD_VERSION}</span>Yard for desktop</span>
			<h1 class="p-site-display" id="download-title">Download Yard.</h1>
			<p class="p-site-lede">Free for macOS, Windows and Linux. Install it, press Connect, sign up in the browser: your computer becomes your first machine, agents run on it, and your files never leave it.</p>
		</div>
	</section>
	<section class="p-site-section tight">
		<div class="p-site-wrap site-download">
			<div class="p-site-tile" data-download-buttons>
				<span class="p-site-kicker"><Icon name="download" class="p-i" />For this computer</span>
				<h2 class="p-site-h3">Yard for desktop</h2>
				<DesktopDownloadsLive {live} />
				<p class="p-site-body" style:font-size="13px">Other systems and checksums are in <a href="/docs/install/desktop">Install Yard for desktop</a>.</p>
			</div>
			<div class="p-site-feature-text">
				<ul class="p-site-points">
					{#each POINTS as point (point.b)}<li><Icon name={point.icon} class="p-i" /><span><b>{point.b}</b>, {point.text}</span></li>{/each}
				</ul>
			</div>
		</div>
	</section>
	<section class="p-site-section lined" aria-labelledby="first-run">
		<div class="p-site-wrap">
			<h2 class="p-site-h2" id="first-run" style:margin-bottom="24px">Three steps to your first project</h2>
			<div class="p-site-grid cols-3">
				{#each FIRST_RUN as s, i (s.b)}
					<div class="p-site-tile" data-first-run-step>
						<span class="p-site-kicker"><Icon name={s.icon} class="p-i" />Step {i + 1}</span>
						<h3 class="p-site-h3">{s.b}</h3>
						<p class="p-site-body">{s.text}</p>
					</div>
				{/each}
			</div>
			<p class="p-site-body" style:margin-top="16px">No GitHub, hosting or cloud account needed: projects keep their files on your computer. Repositories, backups and hosting are optional, under Settings. <a href="/docs/getting-started">Getting started</a> walks through each screen.</p>
		</div>
	</section>
	<section class="p-site-section lined" aria-labelledby="modes">
		<div class="p-site-wrap">
			<h2 class="p-site-h2" id="modes" style:margin-bottom="24px">Three ways to use Yard</h2>
			<div class="p-site-grid cols-3">
				{#each SERVER_MODES as m (m.kind)}
					<div class="p-site-tile" data-mode={m.kind}>
						<span class="p-site-kicker"><Icon name={MODE_ICON[m.kind]} class="p-i" />{MODE_KICKER[m.kind]}</span>
						<h3 class="p-site-h3">{m.label}</h3>
						<p class="p-site-body">{m.description}</p>
					</div>
				{/each}
			</div>
			<p class="p-site-body" style:margin-top="16px">The desktop app shows the choice on its first screen, under <b>Yard server</b>, and you can change it later. <a href="/docs/getting-started#modes">Getting started</a> explains each one.</p>
		</div>
	</section>
	<section class="p-site-section lined" aria-labelledby="other-ways">
		<div class="p-site-wrap">
			<h2 class="p-site-h2" id="other-ways" style:margin-bottom="24px">Other ways in</h2>
			<div class="p-site-grid cols-2">
				<div class="p-site-tile">
					<span class="p-site-kicker"><Icon name="globe" class="p-i" />In the browser</span>
					<h3 class="p-site-h3">Nothing to install</h3>
					<p class="p-site-body">Open Yard in any browser. Projects run on a machine you connect: this computer through the desktop app, or a server through the CLI.</p>
					<a class="p-site-more" href={site.signedIn ? "/app" : "/signup"}>{site.signedIn ? "Open the app" : "Create an account"}<Icon name="arrow-right" class="p-i" /></a>
				</div>
				<div class="p-site-tile">
					<span class="p-site-kicker"><Icon name="square-terminal" class="p-i" />On a server</span>
					<h3 class="p-site-h3">The yard CLI</h3>
					<p class="p-site-body">One executable connects a server or a remote box, and can serve the whole of Yard itself.</p>
					<a class="p-site-more" href="/docs/install/cli">Install the CLI<Icon name="arrow-right" class="p-i" /></a>
				</div>
			</div>
		</div>
	</section>
</SitePage>
