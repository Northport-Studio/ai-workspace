<script lang="ts">
	/*
	 * The Register runner dialog's first option: this computer, with Yard for desktop. The app signs in, installs what
	 * the computer lacks and registers it as the person's own runner itself, so there is nothing to name or copy here.
	 */
	import { Button, Icon } from "@yard/shared/ui";
	import { DESKTOP_DOCS, type DesktopDownload } from "./register-steps.ts";

	interface Props {
		/** The visitor's system first; null when this instance publishes no desktop build. */
		downloads: { primary: DesktopDownload[]; others: DesktopDownload[] } | null;
	}
	let { downloads }: Props = $props();
</script>

<section class="flex flex-col gap-[10px] rounded-panel border border-line bg-bg px-[14px] py-[12px]" data-register-desktop>
	<div class="flex items-start gap-[10px]">
		<span class="mt-[2px] flex-none text-fg-muted"><Icon name="monitor" size={18} /></span>
		<div class="flex min-w-0 flex-col gap-[4px]">
			<span class="text-body font-semibold text-fg">This computer, with Yard for desktop</span>
			<span class="text-small text-fg-muted">Open the app and sign in: it checks the computer, installs what is missing when you say so, and connects it through your browser, where you pick who may use it. No terminal, no token, and you choose what Yard may do on it.</span>
		</div>
	</div>
	{#if downloads}
		<div class="flex flex-wrap items-center gap-[8px]">
			<!-- Secondary: the dialog's one accent button stays "Create runner". -->
			{#each downloads.primary as d (d.href)}
				<Button size="sm" href={d.href} external><Icon name="download" size={16} />{d.label}</Button>
			{/each}
			{#each downloads.others as d (d.href)}
				<a class="text-small text-fg-muted underline" href={d.href}>{d.label.replace("Download for ", "")}</a>
			{/each}
		</div>
	{:else}
		<span class="text-small text-fg-muted" data-register-desktop-none>No desktop download is published on this Yard yet. <a class="text-accent-text underline" href={DESKTOP_DOCS}>Read about Yard for desktop</a></span>
	{/if}
</section>
