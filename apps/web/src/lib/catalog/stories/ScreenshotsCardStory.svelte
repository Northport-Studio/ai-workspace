<script lang="ts">
	/* The Screenshots card of a project's page: a before and an after, versions of one screen, single pictures, attached ones; and its compare window. */
	import ScreenshotsCard from "#lib/container/ScreenshotsCard.svelte";
	import ScreenshotCompare from "#lib/container/ScreenshotCompare.svelte";
	import { projectScreenshots, screenshotSets } from "#lib/container/project-screenshots.ts";

	interface Props {
		view?: string;
		compare?: boolean;
	}

	let { view = "mixed", compare = $bindable(false) }: Props = $props();

	const SETS: Record<string, string[]> = {
		mixed: [
			".yard/screenshots/bulk-bar-before.png",
			".yard/screenshots/bulk-bar-after.png",
			".yard/screenshots/bulk-bar-after-v2.png",
			".yard/screenshots/billing/invoices-before.png",
			".yard/screenshots/billing/invoices-after.png",
			".yard/screenshots/settings.png",
			".yard/screenshots/settings-v2.png",
			".yard/screenshots/settings-v3.png",
			".yard/screenshots/empty-state.png",
			".yard/screenshots/screenshot-20261018-101500.png",
			"uploads/mockup.png",
		],
		versions: [".yard/screenshots/settings.png", ".yard/screenshots/settings-v2.png", ".yard/screenshots/round-3/settings.png", ".yard/screenshots/settings-phone.png"],
		flat: [".yard/screenshots/screenshot-20261018-101500.png", ".yard/screenshots/screenshot-20261019-090000.png", ".yard/screenshots/home.png"],
	};
	const paths = $derived(projectScreenshots(SETS[view] ?? SETS.mixed!));

	// Stand-in pictures: the catalog has no project files. A page with a list; "after" and later versions add a bar and more rows.
	function src(path: string): string {
		const later = /after|v2|v3|round-3/.test(path);
		const rows = later ? 6 : 4;
		const bar = later ? '<rect x="40" y="150" width="240" height="16" rx="3" fill="#3a6ea5"/>' : ""; // tokens-allow: stand-in screenshot
		const tone = /v3|round-3/.test(path) ? "#2f7d5b" : "#3a6ea5"; // tokens-allow: stand-in screenshot
		const name = path.split("/").pop()!.replace(/\.png$/, "");
		const list = Array.from({ length: rows }, (_, i) => `<rect x="40" y="${50 + i * 15}" width="${200 - (i % 3) * 30}" height="8" rx="2" fill="#d0d4da"/>`).join(""); // tokens-allow: stand-in screenshot
		return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#f6f7f9"/><rect width="320" height="26" fill="${tone}"/><text x="308" y="17" text-anchor="end" font-size="11" fill="#fff" font-family="sans-serif">${name}</text>${list}${bar}</svg>`)}`; // tokens-allow: stand-in screenshots, not UI chrome
	}
	const href = (path: string) => `#${path}`;
	const first = $derived(screenshotSets(paths).find((set) => set.before.length + set.after.length > 1));
</script>

<div class="max-w-[880px]">
	<ScreenshotsCard {paths} srcOf={src} hrefOf={href} />
</div>
{#if compare && first}
	<ScreenshotCompare set={first} srcOf={src} hrefOf={href} onclose={() => (compare = false)} />
{/if}
