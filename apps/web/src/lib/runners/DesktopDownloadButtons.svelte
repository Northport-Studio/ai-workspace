<script lang="ts">
	/*
	 * Yard for desktop's downloads: this system's installer first (secondary buttons), the other systems after it (ghost
	 * buttons, without "Download for "). Each is a plain link to the installer, so the browser downloads it.
	 * In the Connect a machine dialog, the workspace footer's popover and the docs.
	 */
	import { Button, Icon } from "@yard/shared/ui";
	import type { DesktopDownload } from "./register-steps.ts";

	interface Props {
		downloads: { primary: DesktopDownload[]; others: DesktopDownload[] };
		/** Stack them one per row (a narrow popover) instead of wrapping them on a line. */
		stacked?: boolean;
	}

	let { downloads, stacked = false }: Props = $props();
	// Stacked rows read left-aligned, like a menu.
	const row = $derived(stacked ? "justify-start" : "");
</script>

<div class={["flex gap-2", stacked ? "flex-col items-stretch" : "flex-wrap"]} data-desktop-downloads>
	{#each downloads.primary as d (d.href)}<Button variant="secondary" size="md" class={row} href={d.href} data-desktop-download="primary"><Icon name="download" size={16} />{d.label}</Button>{/each}
	{#each downloads.others as d (d.href)}<Button variant="ghost" size="md" class={row} href={d.href} data-desktop-download="other"><Icon name="download" size={16} />{d.label.replace("Download for ", "")}</Button>{/each}
</div>
