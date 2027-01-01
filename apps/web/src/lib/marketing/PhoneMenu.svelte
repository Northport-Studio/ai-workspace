<script lang="ts">
	/*
	 * The site's menu on a phone (O40): Pane's full-height `.p-sheet.p-site-msheet`. Product opens as an accordion of
	 * its columns, then Resources, the plain links, and a sticky Download / Sign in at the foot. Esc closes it.
	 */
	import { Icon } from "@yard/shared/ui";
	import type { NavLink } from "@yard/shared/ui";
	import type { DocsPaletteRow } from "#lib/docs/search.svelte.ts";
	import { CHANGES } from "#lib/site/changelog-source.ts";
	import type { StatusLine } from "#lib/site/status-strip.svelte.ts";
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
		/** The foot's status line ("All systems normal"), from the bar's. */
		status?: StatusLine;
		/** The foot's Theme button; absent, there is none. */
		ontheme?: () => void;
		onclose: () => void;
	}

	let { open, product, resources, links, version, signIn, download, mark, status, ontheme, onclose }: Props = $props();

	// "Search docs and changelog": the docs index is big, so it is read the first time something is typed.
	let query = $state(""); // ui-state: what is typed in the menu's search field
	let rows = $state.raw<DocsPaletteRow[]>([]); // ui-state: the matching docs pages and changelog entries
	let find: ((q: string) => DocsPaletteRow[]) | null = null;

	async function search(value: string) {
		query = value;
		if (!value.trim()) return void (rows = []);
		if (!find) {
			const [{ docSearchIndex }, { docsPaletteRows, searchChanges, searchDocs }] = await Promise.all([import("#lib/docs/docs.ts"), import("#lib/docs/search.svelte.ts")]);
			const index = docSearchIndex();
			find = (q) => docsPaletteRows(searchDocs(index, q), searchChanges(CHANGES, q), q, false).slice(0, 6);
		}
		if (query === value) rows = find(value);
	}
	const STATUS_ICON = { ok: "circle-check", warning: "triangle-alert", danger: "octagon-alert", muted: "activity" } as const;
</script>

<div class={["p-sheet p-site-msheet", open && "is-open"]} role="dialog" aria-modal="true" aria-label="Menu" hidden={!open} data-phone-menu>
	<div class="p-site-msheet-head">
		<a class="p-site-brand" href="/" onclick={onclose}><span class="p-appmark"><img src={mark} alt="" width="24" height="24" /></span>Yard</a>
		<button type="button" class="p-ib" aria-label="Close menu" onclick={onclose}><Icon name="x" class="p-i" /></button>
	</div>
	<nav class="p-site-msheet-body" aria-label="Menu">
		<form class="msearch" role="search" onsubmit={(e) => (e.preventDefault(), rows[0] && (window.location.href = rows[0].href))} data-phone-menu-search>
			<label class="p-search"><Icon name="search" class="p-i" /><input type="search" value={query} placeholder="Search docs and changelog" aria-label="Search docs and changelog" enterkeyhint="search" oninput={(e) => void search(e.currentTarget.value)} /></label>
		</form>
		{#if query.trim()}
			<div class="mresults" aria-live="polite">
				{#each rows as row (row.id)}
					<a class="p-site-mlink" href={row.href} onclick={onclose}>
						<span class="p-site-mi-ic"><Icon name={row.icon ?? "file-text"} class="p-i" /></span>
						<span class="p-site-mi-text"><b>{row.label}</b><small>{row.type ?? row.group}</small></span>
					</a>
				{:else}
					<p class="mnone">Nothing in the docs or changelog matches “{query.trim()}”.</p>
				{/each}
			</div>
		{/if}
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
		{#if status || ontheme}
			<div class="row">
				{#if status}
					<a class="mstatus" href={status.href} onclick={onclose} data-site-status={status.tone}><Icon name={STATUS_ICON[status.tone]} class={["p-i", status.tone === "ok" && "p-t-success", status.tone === "warning" && "p-t-warning", status.tone === "danger" && "p-t-danger"].filter(Boolean).join(" ")} />{status.label}</a>
				{/if}
				{#if ontheme}<button type="button" class="p-btn" onclick={ontheme} data-theme-toggle><Icon name="contrast" class="p-i" />Theme</button>{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.msearch {
		margin: 4px 0 8px;
	}
	.msearch .p-search {
		height: 44px;
	}
	.msearch input {
		font-size: var(--text-lg);
	}
	.mresults {
		display: flex;
		flex-direction: column;
		margin-bottom: 8px;
	}
	.mnone {
		margin: 4px 0 8px;
		font-size: var(--text-md);
		color: var(--text-3);
	}
	.mstatus {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		color: inherit;
		text-decoration: none;
	}
</style>
