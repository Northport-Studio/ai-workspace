<script lang="ts">
	/*
	 * The photos grid (A39, §2.5): one group per day ("Today", Select all), justified rows of tiles at the slider's
	 * height (Pane's `.p-jgrid`, `.p-jrow`, `.p-photo`). A tile has its checkbox, the heart and ⋯ on hover, a video's
	 * length or a Mockup badge. A tile drags out as its file (`setItemDrag`: a chat, a doc, an item take it; with the
	 * selection, all of it). On a phone: three square columns and sticky day heads.
	 * Stateless: the days, the selection and the thumbnails in; what was clicked out. `onwant` asks for a tile's
	 * thumbnail when it comes near the screen.
	 */
	import type { Photo } from "@yard/shared/contract";
	import { Icon, setItemDrag } from "@yard/shared/ui";
	import { durationText, justify, type PhotoDay } from "./photos.svelte.ts";

	interface Props {
		days: PhotoDay[];
		/** Row height in px (the slider). */
		size: number;
		selected: ReadonlySet<string>;
		thumbs: ReadonlyMap<string, string>;
		phone?: boolean;
		/** Recently deleted: no heart, no ⋯. */
		deleted?: boolean;
		onwant?: (id: string) => void;
		ontoggle: (id: string, on?: boolean) => void;
		onselectday: (day: PhotoDay) => void;
		onfavourite?: (photo: Photo) => void;
		onmenu?: (photo: Photo, at: { x: number; y: number }) => void;
		onopen?: (photo: Photo) => void;
	}

	let { days, size, selected, thumbs, phone = false, deleted = false, onwant, ontoggle, onselectday, onfavourite, onmenu, onopen }: Props = $props();

	// ui-state: the grid's own width, measured, so rows can be justified to it.
	let width = $state(0);
	const inner = $derived(Math.max(0, width - 32));

	/** Asks for a tile's thumbnail once it is within a screen of the scroll. */
	function near(node: HTMLElement, id: string) {
		if (typeof IntersectionObserver === "undefined") {
			onwant?.(id);
			return;
		}
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					onwant?.(id);
					io.disconnect();
				}
			},
			{ rootMargin: "600px" },
		);
		io.observe(node);
		return { destroy: () => io.disconnect() };
	}

	function click(e: MouseEvent, photo: Photo) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || selected.size) ontoggle(photo.id);
		else onopen?.(photo);
	}

	function key(e: KeyboardEvent, photo: Photo) {
		if (e.key === " ") {
			e.preventDefault();
			ontoggle(photo.id);
		} else if (e.key === "Enter") {
			// A button's Enter also clicks it: the open is this one, not a second toggle.
			e.preventDefault();
			onopen?.(photo);
		}
	}

	const name = (p: Photo) => p.caption || p.path.split("/").pop() || p.path;
	const fileName = (p: Photo) => p.path.split("/").pop() || p.path;

	/** A tile dragged: its file, or every selected one's when it is in the selection. */
	function dragstart(e: DragEvent, photo: Photo) {
		const all = selected.has(photo.id) ? days.flatMap((d) => d.photos).filter((p) => selected.has(p.id)) : [photo];
		setItemDrag(
			e.dataTransfer,
			all.map((p) => ({ type: "file", id: p.path, label: fileName(p), source: { path: p.path }, data: { photo: p.id } })),
		);
	}
	const allOf = (day: PhotoDay) => day.photos.every((p) => selected.has(p.id));
</script>

{#snippet tile(photo: Photo, ar: number, fixed: number | null = null)}
	{@const on = selected.has(photo.id)}
	{@const src = thumbs.get(photo.id)}
	{@const length = photo.kind === "video" ? durationText(photo.durationMs) : null}
	<!-- The tile is a group; its press is the open button that covers it, so the checkbox, the heart and ⋯ are beside that button, not inside it. -->
	<div
		class={["p-photo", { "is-selected": on }]}
		style:--ar={ar}
		style:flex={fixed ? `0 0 ${fixed}px` : undefined}
		role="group"
		aria-label={name(photo)}
		data-photo={photo.id}
		draggable={!deleted}
		data-obj-label={fileName(photo)}
		ondragstart={(e) => dragstart(e, photo)}
		use:near={photo.id}
	>
		{#if src}<img {src} alt="" loading="lazy" draggable="false" />{:else}<span class="ph" aria-hidden="true"><Icon name={photo.kind === "video" ? "film" : "image"} class="p-i" /></span>{/if}
		<button
			type="button"
			class="p-photo-open"
			aria-label={name(photo)}
			aria-pressed={on}
			onclick={(e) => click(e, photo)}
			onkeydown={(e) => key(e, photo)}
			oncontextmenu={(e) => {
				if (!onmenu) return;
				e.preventDefault();
				onmenu(photo, { x: e.clientX, y: e.clientY });
			}}
		></button>
		<label class="p-check" onclick={(e) => e.stopPropagation()}>
			<input type="checkbox" checked={on} aria-label="Select {name(photo)}" onchange={(e) => ontoggle(photo.id, e.currentTarget.checked)} /><span class="p-box"></span>
		</label>
		{#if !deleted && (onfavourite || onmenu)}
			<div class="p-photo-acts">
				{#if onfavourite}
					<button type="button" class="p-ib" aria-label={photo.favourite ? "Unfavourite" : "Favourite"} aria-pressed={photo.favourite} onclick={(e) => (e.stopPropagation(), onfavourite(photo))}>
						<Icon name="heart" class={photo.favourite ? "p-i fav" : "p-i"} />
					</button>
				{/if}
				{#if onmenu}
					<button type="button" class="p-ib" aria-label="More" onclick={(e) => (e.stopPropagation(), onmenu(photo, { x: e.clientX, y: e.clientY }))}><Icon name="ellipsis" class="p-i" /></button>
				{/if}
			</div>
		{/if}
		{#if !phone}
			<div class="p-photo-cap"><span>{name(photo)}</span>{#if photo.source}<span class="from" title="From {photo.source.name}" data-photo-source={photo.source.id}><Icon name={photo.source.kind === "phone" ? "smartphone" : photo.source.kind === "box" ? "server" : "laptop"} class="p-i sm" />{photo.source.name}</span>{/if}{#if photo.favourite}<Icon name="heart" class="p-i fav" />{/if}</div>
		{/if}
		{#if length || photo.kind === "mockup"}
			<span class="p-photo-tag"><span class="p-badge">{#if length}<Icon name="play" class="p-i sm" />{length}{:else}Mockup{/if}</span></span>
		{/if}
		{#if photo.favourite && phone}<span class="fav-dot" aria-hidden="true"><Icon name="heart" class="p-i sm fav" /></span>{/if}
	</div>
{/snippet}

<div class={["p-jgrid", { phone }]} bind:clientWidth={width} data-photos-grid>
	{#each days as day (day.key)}
		<div class="p-jgrid-head" data-photos-day={day.key}>
			<span>{day.label}</span>{#if day.place}<span class="p-c2 place" data-photos-day-place><Icon name="map-pin" class="p-i sm" />{day.place}</span>{/if}<span class="p-c3">{day.photos.length}</span>
			<label class="p-check">
				<input type="checkbox" checked={allOf(day)} onchange={() => onselectday(day)} /><span class="p-box"></span>Select all
			</label>
		</div>
		{#if phone}
			<div class="squares">
				{#each day.photos as photo (photo.id)}{@render tile(photo, 1)}{/each}
			</div>
		{:else}
			{#each justify(day.photos, inner, size) as row, i (i)}
				<div class="p-jrow" style:--jh="{row.height}px">
					<!-- A day's short last row keeps the slider's height: its tiles are as wide as their shape asks. -->
					{#each row.tiles as t (t.photo.id)}{@render tile(t.photo, t.ar, row.full ? null : Math.round(t.ar * row.height))}{/each}
				</div>
			{/each}
		{/if}
	{/each}
</div>

<style>
	.p-photo > img,
	.ph {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: grid;
		place-items: center;
		color: var(--text-4);
		transition: transform 160ms var(--ease);
	}
	.p-photo:global(.is-selected) > img {
		transform: scale(0.9);
	}
	.from,
	.place {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		flex: none;
		max-width: 50%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		opacity: 0.85;
	}
	.place {
		max-width: none;
		opacity: 1;
	}
	.p-photo :global(.fav) {
		color: var(--danger);
		fill: currentColor;
	}
	.phone {
		padding: 0 0 16px;
		gap: 0;
	}
	.phone .p-jgrid-head {
		position: sticky;
		top: 0;
		z-index: 3;
		padding: 10px 12px 6px;
		background: var(--surface);
	}
	.squares {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2px;
	}
	.squares .p-photo {
		aspect-ratio: 1;
		border-radius: 0;
	}
	.fav-dot {
		position: absolute;
		right: 4px;
		bottom: 4px;
		z-index: 2;
	}
</style>
