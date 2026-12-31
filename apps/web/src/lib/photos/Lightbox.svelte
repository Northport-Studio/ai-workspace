<script lang="ts">
	/*
	 * The photo lightbox (A40, §2.5), Pane's `.p-scrim.p-lightbox`. The bar: "name 12 of 148", then Zoom, Rotate, Crop,
	 * Favourite, Download, Share, Ask ⌘J, Delete and Close (Esc). The stage: the photo with its numbered pins, Prev /
	 * Next and the filmstrip; the crop tool takes the stage's place while it is open (A41). The side: Info, Comments n
	 * (Open / Resolved; while it is open a click on the photo pins a comment there) and History (the file's versions).
	 * Keys: Space (zoom), ← →, F, R, C, + −, 0, ⌘⌫, Esc, ⌘J. Stateless: the route makes the `LightboxState`.
	 */
	import type { ObjectBacklinks, Photo } from "@yard/shared/contract";
	import Chip from "#lib/shell/chip/Chip.svelte";
	import type { ObjectCache } from "#lib/shell/chip/resolve.svelte.ts";
	import { AskButton, Icon, IconButton, Spinner, TabBar } from "@yard/shared/ui";
	import ObjectCommentsView from "#lib/comments/ObjectCommentsView.svelte";
	import type { CommentMember } from "#lib/comments/thread-items.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import CropTool from "./CropTool.svelte";
	import { photoName, stripWindow, type LightboxState, type LightboxTab } from "./lightbox.svelte.ts";
	import PinLayer from "./PinLayer.svelte";
	import { durationText, type PhotosState } from "./photos.svelte.ts";

	interface Props {
		lb: LightboxState;
		photos: PhotosState;
		canEdit?: boolean;
		phone?: boolean;
		/** Drawn inside its parent (a story's frame), not over the page. */
		contained?: boolean;
		members?: readonly CommentMember[];
		me?: string;
		ondownload?: (photo: Photo) => void;
		onshare?: (photo: Photo) => void;
		onask?: (photo: Photo) => void;
		ondelete?: (photo: Photo) => void;
		/** Info's "Linked in N": what links to the photo's object (the route reads it). */
		links?: ObjectBacklinks | null;
		org?: string;
		inProject?: string | null;
		cache?: ObjectCache;
	}

	let { lb, photos, canEdit = false, phone = false, contained = false, members = [], me, ondownload, onshare, onask, ondelete, links = null, org = "", inProject = null, cache }: Props = $props();
	const WHERE_ICON = { primary: "laptop", on_demand: "cloud", runner_only: "server" } as const;

	const photo = $derived(lb.photo);
	const name = $derived(photo ? photoName(photo) : "");
	const strip = $derived(stripWindow(lb.list, lb.index));
	const tabs = $derived([
		{ value: "info", label: "Info" },
		{ value: "comments", label: "Comments", count: lb.comments.open.length },
		{ value: "history", label: "History" },
	]);
	const aspect = $derived(photo?.width && photo.height ? `${photo.width} / ${photo.height}` : "3 / 2");
	const editable = $derived(canEdit && photo?.kind === "photo");
	const pendingAnchor = $derived(lb.comments.pending?.anchor ?? null);

	const taken = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Unknown");
	const camera = (p: Photo) => [p.exif?.make, p.exif?.model].filter(Boolean).join(" ") || null;
	const settings = (p: Photo) => [p.exif?.aperture ? `ƒ/${p.exif.aperture}` : null, p.exif?.exposure ? `${p.exif.exposure} s` : null, p.exif?.iso ? `ISO ${p.exif.iso}` : null, p.exif?.focalLength ? `${p.exif.focalLength} mm` : null].filter(Boolean).join(" · ") || null;

	function typing(target: EventTarget | null): boolean {
		const el = target as HTMLElement | null;
		return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
	}

	function key(e: KeyboardEvent) {
		if (!photo) return;
		const mod = e.metaKey || e.ctrlKey;
		if (e.key === "Escape") {
			e.preventDefault();
			if (lb.confirmReplace) return;
			if (lb.cropping) lb.closeCrop();
			else if (lb.comments.pending && typing(e.target)) lb.comments.pending = null;
			else lb.close();
			return;
		}
		if (mod && e.key.toLowerCase() === "j") {
			e.preventDefault();
			onask?.(photo);
			return;
		}
		if (typing(e.target) || lb.cropping) return;
		const act = (fn: () => void) => {
			e.preventDefault();
			fn();
		};
		if (mod && e.key === "Backspace") return canEdit ? act(() => ondelete?.(photo)) : undefined;
		if (mod || e.altKey) return;
		switch (e.key) {
			case "ArrowLeft":
				return act(lb.prev);
			case "ArrowRight":
				return act(lb.next);
			case " ":
				return act(() => lb.toggleZoom());
			case "f":
			case "F":
				return act(() => void photos.favourite(photo));
			case "r":
			case "R":
				return editable ? act(() => lb.startCrop(true)) : undefined;
			case "c":
			case "C":
				return editable ? act(() => lb.startCrop()) : undefined;
			case "+":
			case "=":
				return act(() => lb.zoomIn());
			case "-":
				return act(() => lb.zoomOut());
			case "0":
				return act(() => lb.zoomReset());
		}
	}
</script>

<svelte:window onkeydown={contained ? undefined : key} />

{#if photo}
	<div class="p-scrim p-lightbox is-open" class:phone class:contained data-open data-static role="dialog" aria-modal="true" aria-label={name} data-lightbox={photo.id}>
		<div class="p-lb">
			<div class="p-lb-stage" class:cropping={lb.cropping}>
				<div class="p-lb-bar">
					<span class="p-lb-title" data-lightbox-title>{name}</span>
					<span class="p-c3" data-lightbox-counter>{lb.counter}</span>
					<span class="grow"></span>
					<IconButton label="Zoom" shortcut="+" active={lb.zoom > 1} onclick={() => lb.toggleZoom()} data-lb-zoom><Icon name="zoom-in" /></IconButton>
					{#if editable}
						<IconButton label="Rotate" shortcut="R" onclick={() => lb.startCrop(true)} data-lb-rotate><Icon name="rotate-cw" /></IconButton>
						<IconButton label="Crop" shortcut="C" active={lb.cropping} onclick={() => (lb.cropping ? lb.closeCrop() : lb.startCrop())} data-lb-crop><Icon name="crop" /></IconButton>
					{/if}
					<IconButton label={photo.favourite ? "Favourite (on)" : "Favourite"} shortcut="F" toggle active={photo.favourite} onclick={() => void photos.favourite(photo)} data-lb-favourite><Icon name="heart" /></IconButton>
					<IconButton label="Download" onclick={() => ondownload?.(photo)} data-lb-download><Icon name="download" /></IconButton>
					<IconButton label="Share" onclick={() => onshare?.(photo)} data-lb-share><Icon name="share" /></IconButton>
					<AskButton shortcut="⌘J" onpress={() => onask?.(photo)} />
					{#if canEdit}
						<IconButton label="Delete" shortcut="⌘⌫" onclick={() => ondelete?.(photo)} data-lb-delete><Icon name="trash-2" /></IconButton>
					{/if}
					<IconButton label="Close" shortcut="Esc" onclick={() => lb.close()} data-lb-close><Icon name="x" /></IconButton>
				</div>
				{#if lb.cropping}
					<div class="crop-slot">
						<CropTool
							src={lb.src}
							width={photo.width ?? 3}
							height={photo.height ?? 2}
							crop={lb.crop}
							rotate={lb.rotate}
							straighten={lb.straighten}
							aspect={lb.aspect}
							changed={lb.edit !== null}
							saving={lb.saving}
							confirmReplace={lb.confirmReplace}
							{name}
							onaspect={(id) => lb.setAspect(id)}
							onturn={() => lb.turn()}
							onstraighten={(d) => lb.setStraighten(d)}
							ondrag={(from, h, dx, dy) => lb.dragCrop(from, h, dx, dy)}
							onreset={() => lb.resetCrop()}
							onsave={(s) => void lb.save(s)}
							oncancelreplace={() => (lb.confirmReplace = false)}
							oncancel={() => lb.closeCrop()}
						/>
					</div>
				{:else}
					<div class="p-lb-view">
						<div class="p-lb-img" style={`aspect-ratio: ${aspect}; max-width: min(100%, calc((100vh - 160px) * ${photo.width && photo.height ? photo.width / photo.height : 1.5}))`} data-lightbox-image>
							<div class="zoom" style={`transform: scale(${lb.zoom})`}>
								{#if photo.kind === "video"}
									<div class="ph"><Icon name="film" /><span>{durationText(photo.durationMs) ?? "Video"}</span></div>
								{:else if lb.src}
									<img src={lb.src} alt={photo.caption ?? name} draggable="false" />
								{:else}
									<div class="ph"><Spinner /></div>
								{/if}
								<PinLayer pins={lb.shownPins} pending={pendingAnchor} pendingNumber={lb.pins.length + 1} focused={lb.comments.focused} pinning={lb.pinning} onplace={(x, y, w, h) => lb.pinAt(x, y, w, h)} onpin={(p) => lb.focusPin(p)} />
							</div>
						</div>
						{#if lb.list.length > 1}
							<IconButton label="Previous" shortcut="←" class="p-lb-nav prev" onclick={lb.prev} data-lb-prev><Icon name="chevron-left" /></IconButton>
							<IconButton label="Next" shortcut="→" class="p-lb-nav next" onclick={lb.next} data-lb-next><Icon name="chevron-right" /></IconButton>
						{/if}
					</div>
					<div class="p-filmstrip" role="listbox" aria-label="Photos">
						{#each strip.items as p, i (p.id)}
							{@const thumb = photos.thumbs.get(p.id)}
							<button type="button" role="option" aria-selected={p.id === photo.id} aria-current={p.id === photo.id ? "true" : undefined} aria-label={`${photoName(p)}, ${strip.start + i + 1} of ${lb.list.length}`} onclick={() => lb.open(p.id)} data-filmstrip={p.id}>
								{#if thumb}<img src={thumb} alt="" />{:else}<span class="ph small"><Icon name={p.kind === "video" ? "film" : "image"} /></span>{/if}
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<aside class="p-lb-side" aria-label="About this photo">
				<TabBar items={tabs} value={lb.tab} label="About this photo" onchange={(v) => lb.setTab(v as LightboxTab)} />
				<div class="p-lb-side-body">
					{#if lb.tab === "info"}
						<section class="p-lb-sec" data-lb-info>
							<h4 class="p-h4">{name}</h4>
							{#if photo.caption}<p class="p-c2">{photo.caption}</p>{/if}
							<dl class="facts">
								<dt>Taken</dt>
								<dd>{taken(photo.takenAt)}</dd>
								{#if photo.width && photo.height}<dt>Size</dt><dd>{photo.width} × {photo.height}</dd>{/if}
								{#if photo.shotBy}<dt>By</dt><dd>{photo.shotBy}</dd>{/if}
								{#if camera(photo)}<dt>Camera</dt><dd>{camera(photo)}</dd>{/if}
								{#if settings(photo)}<dt>Settings</dt><dd>{settings(photo)}</dd>{/if}
								{#if photo.exif?.lens}<dt>Lens</dt><dd>{photo.exif.lens}</dd>{/if}
								{#if photo.place}<dt>Place</dt><dd data-lb-place>{photo.place}</dd>{/if}
								{#if photo.source}<dt>From</dt><dd data-lb-source>{photo.source.name}</dd>{/if}
								{#if photo.favourites}<dt>Favourites</dt><dd>{photo.favourites}</dd>{/if}
								<dt>File</dt>
								<dd class="path">{photo.path}</dd>
							</dl>
						</section>
						{#if lb.copies.length}
							<section class="p-lb-sec" data-lb-stored>
								<h4 class="p-h4">Stored on</h4>
								<div class="p-chips">
									{#each lb.copies as c (c.machineId)}
										<span class="p-chip" title={c.label}><Icon name={WHERE_ICON[c.role]} size={14} />{c.name}{#if c.state === "on_demand"}<span class="p-c3">· on demand</span>{/if}</span>
									{/each}
								</div>
							</section>
						{/if}
						{#if links?.backlinks.length && org}
							<section class="p-lb-sec" data-lb-links>
								<h4 class="p-h4">Linked in <span class="p-c3 n">{links.backlinks.length}{links.truncated ? "+" : ""}</span></h4>
								<div class="p-chips">
									{#each links.backlinks as l (l.id)}<Chip {org} object={l.object.id} {inProject} {cache} />{/each}
								</div>
							</section>
						{/if}
						{#if lb.comments.open.length}
							<section class="p-lb-sec" data-lb-info-comments>
								<h4 class="p-h4">Comments <span class="p-c3 n">{lb.comments.open.length}</span></h4>
								{#each lb.comments.open.slice(0, 3) as t (t.id)}
									{@const first = t.comments[0]}
									{#if first}<p class="p-sm said"><b>{first.author?.name ?? "Someone"}</b> <span class="p-c2">{first.body}</span></p>{/if}
								{/each}
								<button type="button" class="p-tbtn" onclick={() => lb.setTab("comments")} data-lb-see-comments>See all</button>
							</section>
						{/if}
					{:else if lb.tab === "comments"}
						<div class="comments" data-lb-comments>
							{#if lb.pinning && !lb.comments.pending}
								<p class="hint p-c3"><Icon name="map-pin" size={14} /> Click the photo to pin a comment to that spot.</p>
							{/if}
							<ObjectCommentsView comments={lb.comments} title={name} {members} {me} canWrite={!!me} filter placeholder="Comment, pin one on the photo, @ to ask an agent" />
						</div>
					{:else}
						<section class="p-lb-sec" data-lb-history>
							<h4 class="p-h4"><Icon name="history" size={14} /> Versions</h4>
							{#if lb.versionsLoading}
								<Spinner />
							{:else if lb.versions.length === 0}
								<p class="p-c3">No versions of this file yet: edits saved as a copy leave it as it is.</p>
							{:else}
								<ol class="versions">
									{#each lb.versions as v (v.id)}
										<li>
											<span class="msg">{v.message}</span>
											<span class="p-c3">{v.author} · {relativeTime(v.date)}{v.short ? ` · ${v.short}` : ""}</span>
										</li>
									{/each}
								</ol>
							{/if}
						</section>
					{/if}
				</div>
			</aside>
		</div>
	</div>
{/if}

<style>
	.grow {
		flex: 1;
	}
	.p-lb-stage.cropping {
		grid-template-rows: 44px minmax(0, 1fr);
	}
	.crop-slot {
		min-height: 0;
	}
	.p-lb-img {
		height: auto;
	}
	.zoom {
		position: absolute;
		inset: 0;
		transition: transform var(--t) var(--ease);
	}
	.zoom img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
		user-select: none;
	}
	.ph {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		align-content: center;
		gap: 6px;
		color: var(--media-text-2);
		background: var(--media-bg);
	}
	.p-filmstrip > button > img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.said {
		margin: 0 0 6px;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.n {
		font-weight: 400;
	}
	.facts {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 4px 12px;
		margin: 0;
	}
	.facts dt {
		color: var(--text-3);
	}
	.facts dd {
		margin: 0;
		min-width: 0;
	}
	.path {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.comments {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.hint {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 10px 14px 0;
		margin: 0;
	}
	.versions {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.versions li {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.msg {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.phone :global(.p-lb) {
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr) auto;
	}
	.phone .p-lb-side {
		max-height: 40vh;
		border-left: 0;
		border-top: 1px solid var(--line);
	}
	.phone .p-lb-view {
		padding: 8px;
	}
</style>
