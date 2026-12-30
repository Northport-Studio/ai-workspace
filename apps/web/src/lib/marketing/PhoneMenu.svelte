<script lang="ts">
	/*
	 * The site's menu on a phone (O40): Pane's full-height `.p-sheet.p-site-msheet`. Product opens as an accordion of
	 * its columns, then Resources, the plain links, and a sticky Download / Sign in at the foot. Esc closes it.
	 */
	import { Icon } from "@yard/shared/ui";
	import type { NavLink } from "@yard/shared/ui";
	import type { SiteMenuColumn, SiteMenuItem } from "./content.ts";

	interface Props {
		open: boolean;
		product: SiteMenuColumn[];
		resources: SiteMenuItem[];
		links: NavLink[];
		/** The version for the Changelog row's badge. */
		version: string;
		signIn: NavLink;
		download: NavLink;
		mark: string;
		onclose: () => void;
	}

	let { open, product, resources, links, version, signIn, download, mark, onclose }: Props = $props();
</script>

<div class={["p-sheet p-site-msheet", open && "is-open"]} role="dialog" aria-modal="true" aria-label="Menu" hidden={!open} data-phone-menu>
	<div class="p-site-msheet-head">
		<a class="p-site-brand" href="/" onclick={onclose}><span class="p-appmark"><img src={mark} alt="" width="24" height="24" /></span>Yard</a>
		<button type="button" class="p-ib" aria-label="Close menu" onclick={onclose}><Icon name="x" class="p-i" /></button>
	</div>
	<nav class="p-site-msheet-body" aria-label="Menu">
		<details class="p-site-mgroup" open>
			<summary>Product<Icon name="chevron-right" class="p-i caret" /></summary>
			<div class="p-site-mgroup-body">
				{#each product as column, i (column.heading)}
					<details class="p-site-mgroup" open={i === 0}>
						<summary>{column.heading}<Icon name="chevron-right" class="p-i caret" /></summary>
						<div class="p-site-mgroup-body">
							{#each column.items as item (item.label)}
								<a class="p-site-mlink" href={item.href} onclick={onclose}>
									<span class="p-site-mi-ic"><Icon name={item.icon} class={["p-i", item.tone].filter(Boolean).join(" ")} /></span>
									<span class="p-site-mi-text"><b>{item.label}</b>{#if item.note}<small>{item.note}</small>{/if}</span>
								</a>
							{/each}
						</div>
					</details>
				{/each}
			</div>
		</details>
		<details class="p-site-mgroup">
			<summary>Resources<Icon name="chevron-right" class="p-i caret" /></summary>
			<div class="p-site-mgroup-body">
				{#each resources as item (item.label)}
					<a class="p-site-mlink" href={item.href} onclick={onclose}>
						<span class="p-site-mi-ic"><Icon name={item.icon} class="p-i" /></span>
						<span class="p-site-mi-text"><b>{item.label}</b></span>
					</a>
				{/each}
			</div>
		</details>
		{#each links as link (link.href)}
			<a class="p-site-mrow" href={link.href} onclick={onclose}>
				{link.label}
				{#if link.label === "Changelog"}<span class="p-badge">{version}</span>{/if}
				<Icon name="chevron-right" class="p-i caret" />
			</a>
		{/each}
	</nav>
	<div class="p-site-msheet-foot">
		<a class="p-btn lg" href={signIn.href} onclick={onclose}>{signIn.label}</a>
		<a class="p-btn lg primary" href={download.href} onclick={onclose}><Icon name="download" class="p-i" />{download.label}</a>
	</div>
</div>
