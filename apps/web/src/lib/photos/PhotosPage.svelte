<script lang="ts">
	/*
	 * The Photos app (A39, A42, §2.5). The column: Library (All photos, Favourites, Recently added), Albums with +,
	 * "Shared with <client>" for the albums a client's group sees, Recently deleted with its count. The page: the place
	 * and its count with Add photos; the toolbar (search, the kind chips, the selection's count, the thumbnail-size
	 * slider, the sort); the grid by day; the bulk bar (Download, Add to album, Link to issue, Ask Claude, Delete); the
	 * Delete dialog. On a phone the column is a row of chips over a three-column grid.
	 * Stateless: the route makes the `PhotosState` and the links; what is only on screen (menus, the album name being
	 * typed, the share dialog) is marked ui-state.
	 */
	import type { Album, Photo } from "@yard/shared/contract";
	import { Breadcrumbs, BulkBar, type BulkAction, Button, ConfirmDialog, type Crumb, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, PageShell, SearchField, SidebarGroup, SidebarItem, TextField } from "@yard/shared/ui";
	import JustifiedGrid from "./JustifiedGrid.svelte";
	import { DATE_RANGES, type KindFilter, type PhotosPlace, type PhotosState, samePlace, shotByNames, SIZE_MAX, SIZE_MIN, spanLabel } from "./photos.svelte.ts";

	/** A machine the photos' folder has a copy on, for the Sources group. */
	export interface PhotoSource {
		id: string;
		name: string;
		where: "local" | "remote" | "cloud";
	}

	interface Props {
		photos: PhotosState;
		projectName: string;
		placeHref: (place: PhotosPlace) => string;
		phone?: boolean;
		/** Editors only: guests and viewers see the photos and nothing that changes them. */
		canEdit?: boolean;
		/** Add photos: where the project's files take an upload. */
		addHref?: string | null;
		onopen?: (photo: Photo) => void;
		ondownload?: (photos: Photo[]) => void;
		onlinkissue?: (photos: Photo[]) => void;
		onask?: (photos: Photo[]) => void;
		/** Org › Project › Photos › Album, over the title. */
		crumbs?: Crumb[];
		/** The machines with a copy of the photos' folder. */
		sources?: readonly PhotoSource[];
		/** Share outside an album: a link to this place. */
		onsharepage?: () => void;
	}

	let { photos, projectName, placeHref, phone = false, canEdit = true, addHref = null, onopen, ondownload, onlinkissue, onask, crumbs = [], sources = [], onsharepage }: Props = $props();

	// ui-state: the toolbar menu open (the date chip, + Filter, Kind, Sort) and its anchor.
	let barMenu = $state<{ id: "date" | "filter" | "kind" | "sort"; anchor: HTMLElement } | null>(null);
	const openBar = (id: "date" | "filter" | "kind" | "sort", e: MouseEvent) => (barMenu = { id, anchor: e.currentTarget as HTMLElement });
	const people = $derived(shotByNames(photos.photos));
	const dateText = $derived(photos.range === "any" ? (spanLabel(photos.shown, photos.sort) ?? "Any date") : DATE_RANGES.find((r) => r.value === photos.range)!.label);
	const WHERE = { local: "Local", remote: "Remote", cloud: "Cloud" } as const;

	/** The tile menu's Add to album…: the photo is the selection, the album menu opens at its tile. */
	function tileAlbum(p: Photo) {
		photos.selected = new Set([p.id]);
		albumMenu = document.querySelector<HTMLElement>(`[data-photo="${p.id}"]`);
	}

	// ui-state: the Add to album menu's anchor while it is open.
	let albumMenu = $state<HTMLElement | null>(null);
	// ui-state: a tile's ⋯ menu, at the pointer.
	let tileMenu = $state<{ photo: Photo; x: number; y: number } | null>(null);
	// ui-state: the new album's name while it is typed (null: the field is closed).
	let naming = $state<string | null>(null);
	// ui-state: the share dialog's album and the client group typed in it.
	let sharing = $state<{ album: Album; group: string } | null>(null);

	const place = $derived(photos.place);
	const deleted = $derived(place === "deleted");
	const inAlbum = $derived(photos.album);
	const count = $derived(photos.shown.length);
	const KINDS: { value: KindFilter; label: string }[] = [
		{ value: "all", label: "All kinds" },
		{ value: "photo", label: "Photos" },
		{ value: "video", label: "Videos" },
		{ value: "mockup", label: "Mockups" },
	];

	const bulkActions = $derived.by((): BulkAction[] => {
		if (deleted) return canEdit ? [{ id: "restore", label: "Restore", icon: "undo-2" }] : [];
		const list: BulkAction[] = [{ id: "download", label: "Download", icon: "download" }];
		if (canEdit) list.push({ id: "album", label: "Add to album", icon: "images" });
		if (canEdit && inAlbum && !inAlbum.smartQuery) list.push({ id: "unalbum", label: "Remove from album", icon: "minus" });
		if (canEdit) list.push({ id: "issue", label: "Link to issue", icon: "link" }, { id: "ask", label: "Ask Claude", icon: "bot" }, { id: "delete", label: "Delete", icon: "trash-2", danger: true });
		return list;
	});

	function act(id: string) {
		const chosen = photos.selectedPhotos;
		if (id === "download") ondownload?.(chosen);
		else if (id === "album") albumMenu = document.querySelector<HTMLElement>("[data-photos-bulk]");
		else if (id === "unalbum") void photos.removeFromAlbum();
		else if (id === "issue") onlinkissue?.(chosen);
		else if (id === "ask") onask?.(chosen);
		else if (id === "delete") photos.confirmDelete = true;
		else if (id === "restore") void photos.restore();
	}

	async function makeAlbum() {
		if (naming === null) return;
		const made = await photos.newAlbum(naming);
		if (made) naming = null;
	}

	const countText = (n: number) => (n === 1 ? "1 photo" : `${n} photos`);
	const selectionText = $derived(`${photos.selected.size} selected`);
	const emptyTitle = $derived(deleted ? "Nothing in Recently deleted" : `No photos in ${inAlbum ? inAlbum.title : projectName} yet`);
</script>

{#snippet column()}
	<nav class="side" aria-label="Photos" data-photos-sidebar>
		<SidebarGroup label="Library">
			<SidebarItem label="All photos" icon="images" count={photos.counts?.all || undefined} href={placeHref("all")} active={samePlace(place, "all")} />
			<SidebarItem label="Favourites" icon="heart" count={photos.counts?.favourites || undefined} href={placeHref("favourites")} active={samePlace(place, "favourites")} />
			<SidebarItem label="Recently added" icon="clock" href={placeHref("recent")} active={samePlace(place, "recent")} />
			{#each photos.albums.filter((a) => a.smartQuery) as album (album.id)}
				<SidebarItem label={album.title} icon="list-filter" href={placeHref({ album: album.id })} active={samePlace(place, { album: album.id })} />
			{/each}
		</SidebarGroup>
		<SidebarGroup label="Albums">
			{#snippet action()}
				{#if canEdit}<IconButton label="New album" variant="bare" size={20} onclick={() => (naming = "")} data-photos-new-album><Icon name="plus" class="p-i sm" /></IconButton>{/if}
			{/snippet}
			{#each photos.albums.filter((a) => !a.smartQuery && !a.sharedGroupId) as album (album.id)}
				<SidebarItem label={album.title} icon="library" count={album.count || undefined} href={placeHref({ album: album.id })} active={samePlace(place, { album: album.id })} />
			{:else}
				{#if naming === null}<p class="none p-sm p-c3">No albums yet</p>{/if}
			{/each}
			{#if naming !== null}
				<form class="naming" onsubmit={(e) => (e.preventDefault(), void makeAlbum())}>
					<TextField value={naming} size="sm" placeholder="Album name" autofocus oninput={(v) => (naming = v)} onkeydown={(e) => e.key === "Escape" && (naming = null)} />
				</form>
			{/if}
		</SidebarGroup>
		{#if sources.length}
			<SidebarGroup label="Sources">
				{#each sources as s (s.id)}
					<div class="source" data-photos-source={s.id}><Icon name={s.where === "cloud" ? "cloud" : s.where === "remote" ? "server" : "laptop"} class="p-i sm" /><span class="p-ell">{s.name}</span><span class={["p-where", s.where]}>{WHERE[s.where]}</span></div>
				{/each}
			</SidebarGroup>
		{/if}
		{#each [...new Set(photos.sharedAlbums.map((a) => a.sharedGroupId!))] as group (group)}
			<SidebarGroup label="Shared with {group}">
				{#each photos.sharedAlbums.filter((a) => a.sharedGroupId === group) as album (album.id)}
					<SidebarItem label={album.title} icon="users" count={album.count || undefined} href={placeHref({ album: album.id })} active={samePlace(place, { album: album.id })} data-photos-shared={album.id} />
				{/each}
			</SidebarGroup>
		{/each}
		{#if canEdit}
			<div class="foot">
				<SidebarItem label="Recently deleted" icon="trash-2" count={photos.deletedCount || undefined} href={placeHref("deleted")} active={deleted} />
			</div>
		{/if}
	</nav>
{/snippet}

{#snippet chips()}
	<!-- Places are links, not tabs: the one shown is the current page. -->
	<nav class="placechips" aria-label="Photos">
		{#each [["all", "All"], ["favourites", "Favourites"], ["recent", "Recent"]] as [id, label] (id)}
			{@const on = samePlace(place, id as PhotosPlace)}
			<a class={["p-filter", { on }]} href={placeHref(id as PhotosPlace)} aria-current={on ? "page" : undefined}>{label}</a>
		{/each}
		{#each photos.albums as album (album.id)}
			{@const on = samePlace(place, { album: album.id })}
			<a class={["p-filter", { on }]} href={placeHref({ album: album.id })} aria-current={on ? "page" : undefined}>{#if album.sharedGroupId}<Icon name="users" class="p-i sm" />{/if}{album.title}</a>
		{/each}
		{#if canEdit}<a class={["p-filter", { on: deleted }]} href={placeHref("deleted")} aria-current={deleted ? "page" : undefined}>Deleted{#if photos.deletedCount}<span class="p-c3">{photos.deletedCount}</span>{/if}</a>{/if}
	</nav>
{/snippet}

<div class={["photos-app", { phone }]} data-photos-app>
	{#if !phone}{@render column()}{/if}
	<PageShell>
		{#snippet lead()}
			{#if crumbs.length && !phone}<Breadcrumbs items={crumbs} label="Path" data-photos-crumbs />{:else}<span class="p-ell">{photos.title}</span>{/if}<span class="p-c3 p-sm count">{countText(count)}</span>
			{#if inAlbum?.sharedGroupId}<span class="p-badge" data-photos-shared-badge><Icon name="users" class="p-i sm" />Shared with {inAlbum.sharedGroupId}</span>{/if}
		{/snippet}
		{#snippet actions()}
			{#if canEdit && inAlbum && !inAlbum.smartQuery}
				<Button variant="secondary" icon="share-2" onclick={() => (sharing = { album: inAlbum, group: inAlbum.sharedGroupId ?? "" })} data-photos-share>{inAlbum.sharedGroupId ? "Sharing" : "Share"}</Button>
			{:else if onsharepage && !deleted}
				<Button variant="secondary" icon="share-2" onclick={onsharepage} data-photos-share-page>Share</Button>
			{/if}
			{#if canEdit && !deleted}
				<IconButton label="Read the folder again" variant="bare" disabled={photos.busy} onclick={() => void photos.rescan()}><Icon name="refresh-cw" class="p-i" /></IconButton>
				{#if addHref}<Button variant="primary" icon="plus" href={addHref}>{phone ? "Add" : "Add photos"}</Button>{/if}
			{/if}
		{/snippet}
		{#snippet bar()}
			{#if phone}{@render chips()}{/if}
			<div class="toolbar" data-photos-toolbar>
				<SearchField value={photos.query} onchange={(v) => (photos.query = v)} placeholder={phone ? "Search" : `Search photos in ${projectName}`} />
				{#if !phone}
					<button type="button" class={["p-filter", { on: photos.range !== "any" }]} aria-haspopup="menu" onclick={(e) => openBar("date", e)} data-photos-date><Icon name="calendar" class="p-i sm" />{dateText}</button>
					{#if photos.shotBy}
						<span class="p-token" data-photos-token="shot-by"><b>Shot by</b>&nbsp;<span class="p-tk-op">is</span>&nbsp;{photos.shotBy}<button type="button" aria-label="Remove filter" onclick={() => (photos.shotBy = null)}><Icon name="x" class="p-i" /></button></span>
					{/if}
					<button type="button" class={["p-filter", { on: photos.kind !== "all" }]} aria-haspopup="menu" onclick={(e) => openBar("kind", e)} data-photos-kind>{photos.kind === "all" ? "Kind" : `Kind: ${KINDS.find((k) => k.value === photos.kind)?.label}`}<Icon name="chevron-down" class="p-i sm" /></button>
					<button type="button" class="p-filter add" aria-haspopup="menu" onclick={(e) => openBar("filter", e)} data-photos-add-filter><Icon name="plus" class="p-i sm" />Filter</button>
					{#if photos.selected.size}<span class="p-sm p-c2 sel" data-photos-count>{selectionText}</span>{/if}
					<span class="grow"></span>
					<label class="size" title="Thumbnail size">
						<Icon name="image" class="p-i sm" />
						<input class="p-range" type="range" min={SIZE_MIN} max={SIZE_MAX} step="4" value={photos.size} style:--v="{((photos.size - SIZE_MIN) / (SIZE_MAX - SIZE_MIN)) * 100}%" aria-label="Thumbnail size" oninput={(e) => (photos.size = Number(e.currentTarget.value))} />
						<Icon name="image" class="p-i" />
					</label>
					<button type="button" class="p-tbtn" aria-haspopup="menu" aria-label="Sort" onclick={(e) => openBar("sort", e)} data-photos-sort><Icon name="arrow-down-wide-narrow" class="p-i sm" />{photos.sort === "taken" ? "Taken" : "Added"}<Icon name="chevron-down" class="p-i sm" /></button>
				{/if}
			</div>
			{#if deleted}
				<p class="p-sm p-c2 note" data-photos-deleted-note><Icon name="info" class="p-i sm" />Photos here go to the project's trash 30 days after they were deleted. Restore puts them back.</p>
			{/if}
		{/snippet}
		{#if photos.error}
			<EmptyState size="page" icon="triangle-alert" title="The photos could not be read">{photos.error}</EmptyState>
		{:else if !photos.loading && count === 0}
			<EmptyState size="page" icon={deleted ? "trash-2" : "images"} title={emptyTitle} data={{ "data-photos-empty": "" }}>
				{#if deleted}Deleted photos stay here for 30 days.{:else if photos.query || photos.kind !== "all"}Nothing matches the search and filters.{:else}Photos and videos anywhere in the project's folder show here.{/if}
				{#snippet action()}{#if addHref && canEdit && !deleted && !photos.query}<Button icon="plus" href={addHref}>Add photos</Button>{/if}{/snippet}
			</EmptyState>
		{:else}
			<JustifiedGrid
				days={photos.days}
				size={photos.size}
				selected={photos.selected}
				thumbs={photos.thumbs}
				{phone}
				{deleted}
				onwant={(id) => photos.want(id)}
				ontoggle={(id, on) => photos.toggle(id, on)}
				onselectday={(day) => photos.selectDay(day)}
				onfavourite={canEdit || !deleted ? (p) => void photos.favourite(p) : undefined}
				onmenu={canEdit ? (photo, at) => (tileMenu = { photo, ...at }) : undefined}
				{onopen}
			/>
		{/if}
		<BulkBar count={photos.selected.size} text={selectionText} actions={bulkActions} placement="float" onaction={act} onclear={() => photos.clear()} data-photos-bulk />
	</PageShell>
</div>

{#if albumMenu}
	<Menu anchor={albumMenu} placement="top-start" label="Add to album" onclose={() => (albumMenu = null)}>
		{#each photos.albums.filter((a) => !a.smartQuery) as album (album.id)}
			<MenuItem icon="library" onselect={() => ((albumMenu = null), void photos.addToAlbum(album.id))}>{album.title}</MenuItem>
		{/each}
		<MenuItem icon="plus" onselect={() => ((albumMenu = null), (naming = ""))}>New album…</MenuItem>
	</Menu>
{/if}

{#if tileMenu}
	{@const p = tileMenu.photo}
	<Menu anchor={null} point={{ x: tileMenu.x, y: tileMenu.y }} label="Photo" onclose={() => (tileMenu = null)}>
		<MenuItem icon="maximize-2" shortcut="Space" onselect={() => ((tileMenu = null), onopen?.(p))}>Open in viewer</MenuItem>
		<MenuItem icon="heart" onselect={() => ((tileMenu = null), void photos.favourite(p))}>{p.favourite ? "Unfavourite" : "Favourite"}</MenuItem>
		{#if !deleted}
			<MenuItem icon="library" onselect={() => ((tileMenu = null), tileAlbum(p))}>Add to album…</MenuItem>
			<MenuItem icon="link" onselect={() => ((tileMenu = null), onlinkissue?.([p]))}>Link to issue…</MenuItem>
		{/if}
		<MenuItem icon="download" onselect={() => ((tileMenu = null), ondownload?.([p]))}>Download original</MenuItem>
		{#if !deleted}
			<MenuDivider />
			<MenuItem icon="trash-2" tone="danger" onselect={() => ((tileMenu = null), (photos.selected = new Set([p.id])), (photos.confirmDelete = true))}>Delete photo…</MenuItem>
		{/if}
	</Menu>
{/if}

{#if barMenu}
	{@const close = () => (barMenu = null)}
	<Menu anchor={barMenu.anchor} placement="bottom-start" label={{ date: "Date", filter: "Add a filter", kind: "Kind", sort: "Sort" }[barMenu.id]} onclose={close}>
		{#if barMenu.id === "date"}
			{#each DATE_RANGES as r (r.value)}
				<MenuItem checked={photos.range === r.value} onselect={() => (close(), (photos.range = r.value))}>{r.label}</MenuItem>
			{/each}
		{:else if barMenu.id === "kind"}
			{#each KINDS as k (k.value)}
				<MenuItem checked={photos.kind === k.value} onselect={() => (close(), (photos.kind = k.value))}>{k.label}</MenuItem>
			{/each}
		{:else if barMenu.id === "sort"}
			<MenuItem checked={photos.sort === "taken"} onselect={() => (close(), (photos.sort = "taken"))}>Date taken</MenuItem>
			<MenuItem checked={photos.sort === "added"} onselect={() => (close(), (photos.sort = "added"))}>Date added</MenuItem>
		{:else}
			{#each people as who (who)}
				<MenuItem icon="user" checked={photos.shotBy === who} onselect={() => (close(), (photos.shotBy = who))}>Shot by {who}</MenuItem>
			{:else}
				<MenuItem icon="user" disabled onselect={close}>Shot by: no names on these photos</MenuItem>
			{/each}
		{/if}
	</Menu>
{/if}

{#if photos.confirmDelete}
	<ConfirmDialog
		title={photos.selected.size === 1 ? "Delete 1 photo?" : `Delete ${photos.selected.size} photos?`}
		body="It moves to Recently deleted for 30 days, then to the project's trash. The file is never deleted from the folder until then."
		confirmLabel="Delete"
		tone="danger"
		busy={photos.busy}
		onconfirm={() => void photos.remove()}
		oncancel={() => (photos.confirmDelete = false)}
		data-photos-delete-dialog=""
	/>
{/if}

{#if sharing}
	<Modal label="Share album" width={460} onclose={() => (sharing = null)}>
		<DialogHeader title="Share {sharing.album.title}" description="A client's group sees this album and nothing else of the project. Where the photos were taken is never shown to guests." />
		<DialogBody>
			<TextField label="Client group" value={sharing.group} placeholder="Northport" autofocus oninput={(v) => sharing && (sharing.group = v)} />
		</DialogBody>
		<DialogFooter justify="between">
			{#if sharing.album.sharedGroupId}
				<Button variant="danger-ghost" onclick={() => sharing && (void photos.share(sharing.album, null), (sharing = null))}>Stop sharing</Button>
			{:else}<span></span>{/if}
			<div class="btns">
				<Button variant="secondary" onclick={() => (sharing = null)}>Cancel</Button>
				<Button variant="primary" disabled={!sharing.group.trim()} onclick={() => sharing && (void photos.share(sharing.album, sharing.group), (sharing = null))} data-photos-share-confirm>Share</Button>
			</div>
		</DialogFooter>
	</Modal>
{/if}

<style>
	.source {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px 8px;
		min-width: 0;
	}
	.source .p-ell {
		flex: 1;
		min-width: 0;
	}
	.photos-app {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.photos-app.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.photos-app > :global(.p-main) {
		grid-area: auto;
		min-height: 0;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px 6px;
		min-height: 0;
		overflow: auto;
		border-right: 1px solid var(--line);
		background: var(--panel);
	}
	.none {
		margin: 0;
		padding: 2px 10px;
	}
	.naming {
		padding: 2px 4px;
	}
	.foot {
		margin-top: auto;
		padding-top: 8px;
		border-top: 1px solid var(--line);
	}
	.count {
		font-weight: 400;
	}
	.toolbar {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 16px;
		flex: none;
	}
	.toolbar > :global(:first-child) {
		width: 240px;
		flex: none;
	}
	.phone .toolbar {
		padding: 6px 12px;
	}
	.phone .toolbar > :global(:first-child) {
		width: auto;
		flex: 1;
	}
	.p-filter.on {
		background: var(--select);
		color: var(--select-text);
	}
	.sel {
		margin-left: 4px;
	}
	.grow {
		flex: 1;
	}
	.size {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--text-3);
	}
	.size .p-range {
		width: 96px;
	}
	.note {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		padding: 0 16px 6px;
	}
	.placechips {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		padding: 8px 12px 0;
		scrollbar-width: none;
	}
	.btns {
		display: flex;
		gap: 6px;
	}
</style>
