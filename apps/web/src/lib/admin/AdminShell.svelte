<script lang="ts">
	/*
	 * The instance admin's frame (plan 2.11): Pane's `.p-shell` with the rail hidden. The sidebar lists the eleven
	 * sections, the main column has the section's head (title, search, feedback, account) over its own scroll.
	 * Below 768px the sidebar is a drawer from the head's menu button and the page is one column.
	 */
	import type { Snippet } from "svelte";
	import { Icon, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import { ADMIN_SECTIONS, adminHref, type AdminSection } from "./sections.ts";

	interface Props {
		/** The section in view. */
		current: AdminSection;
		/** Where "Back to …" leads (the organisation the person was last in), and its name. */
		back: { href: string; label: string };
		/** The signed-in person's name, for the account button. */
		user: string;
		onsearch: () => void;
		onfeedback: () => void;
		onaccount: () => void;
		/** Over the page, under the head: an error line. */
		notice?: Snippet;
		children: Snippet;
	}

	let { current, back, user, onsearch, onfeedback, onaccount, notice, children }: Props = $props();

	let drawer = $state(false); // ui-state: the phone's sidebar drawer
	const GROUPS = [
		{ label: "Instance", ids: ["", "orgs", "users", "runners"] },
		{ label: "Resources", ids: ["public-hosting", "storage", "usage"] },
		{ label: "Support", ids: ["feedback", "email", "audit", "system"] },
	];
	const groups = GROUPS.map((g) => ({ label: g.label, sections: ADMIN_SECTIONS.filter((s) => (g.ids as string[]).includes(s.id)) }));
	const initial = $derived(user.trim().charAt(0).toUpperCase() || "?");
</script>

{#snippet sidebar()}
	<aside class="p-sidebar admin-side" aria-label="Instance admin">
		<div class="p-side-head">
			<span class="p-appmark sm" aria-hidden="true"><Icon name="shield" class="p-i" /></span>
			<span class="admin-name">Instance admin</span>
		</div>
		{#each groups as g (g.label)}
			<SidebarGroup label={g.label}>
				{#each g.sections as s (s.id)}
					<SidebarItem label={s.label} icon={s.icon} href={adminHref(s.id)} active={current.id === s.id} onclick={() => (drawer = false)} />
				{/each}
			</SidebarGroup>
		{/each}
		<div class="admin-foot">
			<SidebarItem label={back.label} icon="arrow-left" href={back.href} />
		</div>
	</aside>
{/snippet}

<div class="p-shell no-side admin-shell" data-page="admin" data-shell="admin">
	<div class="docked">{@render sidebar()}</div>
	<main class="p-main">
		<header class="p-main-head">
			<button type="button" class="p-ib phone-only" aria-label="Open the sections" aria-expanded={drawer} onclick={() => (drawer = true)}><Icon name="panel-left" class="p-i" /></button>
			<h1 class="p-main-title"><Icon name={current.icon} class="p-i p-c3" />{current.label}</h1>
			<div class="p-main-actions">
				<button type="button" class="p-btn sm ghost search" onclick={onsearch} aria-label="Search">
					<Icon name="search" class="p-i" /><span class="wide-only">Search</span><kbd class="p-kbd wide-only">⌘K</kbd>
				</button>
				<button type="button" class="p-ib" aria-label="Send feedback" onclick={onfeedback}><Icon name="message-square" class="p-i" /></button>
				<button type="button" class="account" aria-label="Account settings" title={user} onclick={onaccount}><span class="p-avatar sm" aria-hidden="true">{initial}</span></button>
			</div>
		</header>
		<div class="p-main-body">
			<div class="admin-page">
				{@render notice?.()}
				{@render children()}
			</div>
		</div>
	</main>
	{#if drawer}
		<button type="button" class="scrim" aria-label="Close the sections" onclick={() => (drawer = false)}></button>
		<div class="drawer">{@render sidebar()}</div>
	{/if}
</div>

<style>
	.admin-shell {
		height: 100dvh;
		grid-template-columns: 232px minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
		grid-template-areas: "side main";
	}
	.docked {
		grid-area: side;
		display: contents;
	}
	.admin-side {
		height: 100%;
	}
	.admin-name {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.admin-foot {
		margin-top: auto;
		padding-top: var(--s2);
		border-top: 1px solid var(--line);
	}
	.account {
		display: inline-grid;
		place-items: center;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		cursor: pointer;
		border-radius: 999px;
	}
	.admin-page {
		width: 100%;
		max-width: 1160px;
		margin: 0 auto;
		padding: var(--s5) var(--s6) var(--s6);
		display: flex;
		flex-direction: column;
		gap: var(--s4);
	}
	/* The pages' shared pieces: a lede, the filter bar, a table card with its foot, and the table beside its row detail. */
	.admin-page :global(.admin-lede) {
		margin: 0;
	}
	.admin-page :global(.admin-filters) {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--s3);
	}
	.admin-page :global(.admin-search) {
		flex: 1;
		min-width: 200px;
	}
	.admin-page :global(.admin-split) {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s4);
		align-items: start;
	}
	.admin-page :global(.admin-split.open) {
		grid-template-columns: minmax(0, 1fr) 320px;
	}
	.admin-page :global(.admin-table) {
		overflow-x: auto;
	}
	/* The columns keep their widths and the first one its room; a narrow window scrolls the table sideways. */
	.admin-page :global(.admin-table > .p-table) {
		min-width: 560px;
	}
	.admin-page :global(.admin-table-foot) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		min-height: 36px;
		padding: var(--s1) var(--s3);
		border-top: 1px solid var(--line);
		color: var(--text-3);
	}
	.admin-page :global(.admin-cell) {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.admin-page :global(.admin-cell > *) {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.admin-page :global(.admin-cell > :first-child) {
		font-weight: 500;
	}
	.admin-page :global(.admin-cell > :not(:first-child)) {
		color: var(--text-3);
	}
	@media (max-width: 900px) {
		.admin-page :global(.admin-split.open) {
			grid-template-columns: minmax(0, 1fr);
		}
		.admin-page :global(.p-stats) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 520px) {
		.admin-page :global(.p-stats) {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.phone-only {
		display: none;
	}
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 40;
		border: 0;
		background: color-mix(in srgb, var(--text) 24%, transparent);
	}
	.drawer {
		position: fixed;
		inset: 0 auto 0 0;
		z-index: 41;
		width: min(280px, 86vw);
		display: flex;
		box-shadow: var(--shadow-3);
	}
	.drawer :global(.p-sidebar) {
		width: 100%;
	}
	@media (max-width: 767px) {
		.admin-shell {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: "main";
		}
		.docked {
			display: none;
		}
		.phone-only {
			display: inline-grid;
		}
		.wide-only {
			display: none;
		}
		.admin-page {
			padding: var(--s4) var(--s4) var(--s6);
		}
		/* A thumb's sizes on a phone: the head's buttons and the drawer's rows are 44px. */
		.p-main-head .p-ib,
		.p-main-head .search,
		.account {
			min-width: var(--row-touch, 44px);
			min-height: var(--row-touch, 44px);
		}
		.drawer :global(.p-nav-item) {
			min-height: var(--row-touch, 44px);
		}
	}
</style>
