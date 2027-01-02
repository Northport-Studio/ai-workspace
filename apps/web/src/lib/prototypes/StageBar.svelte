<!--
	The one row under the stage: the item before and after and which one this is, what Comment mode does while it is on,
	then Comment, the page itself instead of its picture, phone size, the zoom and full screen. Stateless.
-->
<script lang="ts">
	import { Icon, IconButton, ZoomControl } from "@yard/shared/ui";

	interface Props {
		name: string;
		/** 0-based; -1 with nothing in the round. */
		index: number;
		count: number;
		percent: number;
		commenting?: boolean;
		canComment?: boolean;
		/** The item has a page, and a picture of it: either may be shown. */
		page?: boolean;
		live?: boolean;
		/** The item has a phone size. */
		phones?: boolean;
		phone?: boolean;
		/** A narrow screen: the zoom is by pinching, its buttons go. */
		narrow?: boolean;
		onstep: (by: number) => void;
		oncomment: () => void;
		onlive: () => void;
		onphone: () => void;
		onzoom: (direction: 1 | -1) => void;
		onactual: () => void;
		onfit: () => void;
		onfullscreen: () => void;
	}

	let { name, index, count, percent, commenting = false, canComment = true, page = false, live = false, phones = false, phone = false, narrow = false, onstep, oncomment, onlive, onphone, onzoom, onactual, onfit, onfullscreen }: Props = $props();
</script>

<div class="bar" role="toolbar" aria-label="Screen" data-proto-bar>
	<IconButton label="Previous" shortcut="←" size={narrow ? 40 : 28} disabled={index <= 0} onclick={() => onstep(-1)} data-proto-prev><Icon name="chevron-left" class="p-i" /></IconButton>
	<IconButton label="Next" shortcut="→" size={narrow ? 40 : 28} disabled={index < 0 || index >= count - 1} onclick={() => onstep(1)} data-proto-next><Icon name="chevron-right" class="p-i" /></IconButton>
	<span class="name p-ell" data-proto-name>{#if index >= 0}<span class="p-c3">{index + 1} of {count}</span>{#if !narrow}{" "}{name}{/if}{/if}</span>
	<span class="hint p-c3 p-ell" data-proto-hint>{#if commenting && !narrow}Click to pin, drag to mark an area{/if}</span>
	{#if canComment}
		<button type="button" class="p-tbtn" class:on={commenting} aria-pressed={commenting} title="Comment on a place (C)" onclick={oncomment} data-proto-comment><Icon name="message-square-plus" size="sm" />Comment</button>
	{/if}
	{#if page}<IconButton label={live ? "Show the picture" : "Use the page itself"} toggle active={live} onclick={onlive} data-proto-live><Icon name="globe" class="p-i" /></IconButton>{/if}
	{#if phones}<IconButton label="Phone size" toggle active={phone} onclick={onphone} data-proto-phone><Icon name="smartphone" class="p-i" /></IconButton>{/if}
	{#if narrow}
		<button type="button" class="p-tbtn" onclick={onfit} data-proto-fit>Fit</button>
	{:else}
		<ZoomControl zoom={percent / 100} onzoomin={() => onzoom(1)} onzoomout={() => onzoom(-1)} onreset={onactual} {onfit} />
		<IconButton label="Full screen" onclick={onfullscreen} data-proto-fullscreen><Icon name="maximize-2" class="p-i" /></IconButton>
	{/if}
</div>

<style>
	.bar {
		display: flex;
		align-items: center;
		gap: 4px;
		height: 44px;
		flex: none;
		padding: 0 10px;
		background: var(--bg);
		border-top: 1px solid var(--line);
		min-width: 0;
	}
	.name {
		flex: 0 1 auto;
		min-width: 0;
		margin-left: 4px;
		font-weight: 500;
	}
	.name .p-c3 {
		font-weight: 400;
		font-variant-numeric: tabular-nums;
	}
	.hint {
		flex: 1 1 0;
		min-width: 0;
		text-align: right;
		padding-right: 8px;
	}
	.on {
		background: var(--accent-soft);
		color: var(--accent-text);
	}
</style>
