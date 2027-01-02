<script lang="ts">
	/*
	 * The frame of an object page (plan A1, §2.1): Pane's `.p-main-head` with where the object is (its storage path
	 * when opened from Files, the app's path otherwise), View / Raw (⌥R), the save state, who is here, the comments
	 * toggle with its count, the app's primary action and the ⋯ menu; under it the view, or Raw (`RawView`). Share and
	 * Ask stay in the top bar. On a phone the crumbs go to a row of their own under the head.
	 */
	import type { Snippet } from "svelte";
	import { AvatarStack, Breadcrumbs, Button, Icon, IconButton, ViewRawToggle, type Crumb } from "@yard/shared/ui";
	import ObjectMenu from "./ObjectMenu.svelte";
	import RawView from "./RawView.svelte";
	import { rawCrumbs, saveLabel, type ObjectMenuId, type ObjectSaveState } from "./object-page.svelte.ts";
	import type { RawEditState } from "./raw.svelte.ts";

	interface Props {
		crumbs: Crumb[];
		/** Back to the list it is one of, before the crumbs (a page with no list of its own beside it). Not on a phone: its top bar has Back. */
		back?: { label: string; href: string } | null;
		/** View / Raw; none for an object without files of its own. */
		raw?: RawEditState | null;
		/** The bundle's folder name, for Raw's head (`recorder-spec.ydoc`). */
		bundleName?: string;
		/** What View shows it as: "a doc". */
		viewAs?: string;
		save?: ObjectSaveState | null;
		/** The save state's tooltip: who edited it last, and where it is kept. */
		saveTip?: string;
		people?: { id: string; name: string }[];
		comments?: { count: number; open: boolean; ontoggle: () => void } | null;
		/** The app's primary action (Start work, Run, Publish). */
		actions?: Snippet;
		menu?: readonly ObjectMenuId[];
		menuLabel?: string;
		onmenu?: (id: ObjectMenuId) => void;
		/** Beside the view while comments are open. */
		aside?: Snippet;
		/** What the column beside holds, read out: a doc's holds its Agent changes too (A29). */
		asideLabel?: string;
		children: Snippet;
	}

	let { crumbs, back = null, raw = null, bundleName = "", viewAs, save = null, saveTip, people = [], comments = null, actions, menu = [], menuLabel, onmenu, aside, asideLabel = "Comments", children }: Props = $props();

	// In Raw the crumbs go on to the open file in the bundle.
	const shownCrumbs = $derived(raw?.raw ? rawCrumbs(crumbs, raw.path) : crumbs);

	const saved = $derived(save ? saveLabel(save) : null);
	const isRaw = $derived(!!raw?.raw);
</script>

<div class="object-page" data-object-page={isRaw ? "raw" : "view"}>
	<div class="p-main-head head">
		{#if back}<span class="back"><Button size="sm" variant="ghost" icon="arrow-left" href={back.href} data-object-back>{back.label}</Button></span>{/if}
		<div class="where"><Breadcrumbs items={shownCrumbs} label="Location" /></div>
		{#if raw}
			<ViewRawToggle class="sm" raw={raw.raw} keys="⌥R" disabled={!raw.objectId} onchange={(on) => void raw.toggle(on)} />
		{/if}
		<div class="meta">
			{#if saved}
				<span class={["saved", save]} title={saveTip} data-save-state={save}><Icon name={saved.icon} class="p-i" />{saved.label}</span>
			{/if}
			{#if people.length}<span class="p-presence"><AvatarStack {people} max={4} size={22} /></span>{/if}
			{#if comments}
				<IconButton label={comments.count ? `Comments (${comments.count})` : "Comments"} variant="bare" toggle active={comments.open} onclick={comments.ontoggle} data-object-comments>
					<Icon name="message-square" class="p-i" />{#if comments.count}<span class="count p-num">{comments.count}</span>{/if}
				</IconButton>
			{/if}
			{#if actions}{@render actions()}{/if}
			{#if menu.length && onmenu}<ObjectMenu offered={menu} label={menuLabel} onselect={onmenu} />{/if}
		</div>
	</div>
	<div class="phone-where"><Breadcrumbs items={shownCrumbs} label="Location" /></div>
	<div class="body">
		{#if raw && isRaw}
			<RawView {raw} name={bundleName} {viewAs} />
		{:else}
			<div class="view">{@render children()}</div>
			{#if aside && comments?.open}<aside class="aside" aria-label={asideLabel}>{@render aside()}</aside>{/if}
		{/if}
	</div>
</div>

<style>
	.object-page {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.head {
		gap: var(--s3);
	}
	.where {
		min-width: 0;
		overflow: hidden;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin-left: auto;
	}
	.saved {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: var(--text-sm);
		color: var(--text-3);
		white-space: nowrap;
	}
	.saved :global(.p-i) {
		width: 13px;
		height: 13px;
	}
	.saved.offline {
		color: var(--warning);
	}
	/* With a count the button is as wide as both. */
	.meta :global([data-object-comments]:has(.count)) {
		width: auto;
		padding: 0 6px;
	}
	.count {
		margin-left: 2px;
		font-size: var(--text-sm);
	}
	.phone-where {
		display: none;
	}
	/* A path longer than the row: each step ends in an ellipsis, the steps before the page give way first. */
	.where :global(.p-crumbs),
	.phone-where :global(.p-crumbs) {
		min-width: 0;
		overflow: hidden;
	}
	.where :global(.p-crumbs > a),
	.where :global(.p-crumbs > span),
	.phone-where :global(.p-crumbs > a),
	.phone-where :global(.p-crumbs > span) {
		flex: 0 4 auto;
		min-width: 3ch;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.where :global(.p-crumbs > :last-child),
	.phone-where :global(.p-crumbs > :last-child) {
		flex-shrink: 1;
	}
	.where :global(.p-crumbs > .p-i),
	.phone-where :global(.p-crumbs > .p-i) {
		flex: none;
	}
	.body {
		display: flex;
		flex: 1;
		min-height: 0;
	}
	.view {
		flex: 1;
		min-width: 0;
		overflow: auto;
	}
	.aside {
		width: 320px;
		overflow: auto;
		border-left: 1px solid var(--line);
		background: var(--panel);
	}
	.back {
		flex: none;
	}
	@media (max-width: 640px) {
		.back,
		.where,
		.saved {
			display: none;
		}
		.phone-where {
			display: block;
			padding: var(--s1) var(--s3);
			border-bottom: 1px solid var(--line);
			overflow: hidden;
		}
		.aside {
			display: none;
		}
	}
</style>
