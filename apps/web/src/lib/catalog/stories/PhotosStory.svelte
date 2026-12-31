<script lang="ts">
	import type { Album, Photo } from "@yard/shared/contract";
	import PhotosPage from "#lib/photos/PhotosPage.svelte";
	import { PhotosState, type PhotosPlace } from "#lib/photos/photos.svelte.ts";
	import type { PhotosClient } from "#lib/photos/photos-client.ts";

	/* Fixtures for the Photos app (A39, A42): a site's photos over three days, two albums (one shared with a client). */
	let { state = "grid", phone = false }: { state?: string; phone?: boolean } = $props();

	// tokens-allow: fixture pictures are drawn as SVGs (a data URL cannot read the theme's custom properties).
	// prettier-ignore
	const PALETTE = [["#6d8fb3", "#c9d6e3"], ["#8a9a5b", "#d9dfc4"], ["#b37d5c", "#ecd3c1"], ["#5f7f79", "#c3d6d2"], ["#9b7fb0", "#ddd0e7"], ["#c2a14d", "#efe2bd"], ["#4f6a8a", "#a9bdd3"], ["#a0605a", "#e4c4c0"]]; // tokens-allow: fixture pictures are SVG data URLs
	const picture = (i: number, w: number, h: number) => {
		const [a, b] = PALETTE[i % PALETTE.length]!;
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${b}"/><stop offset="1" stop-color="${a}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><path d="M0 ${h * 0.72} L${w * 0.3} ${h * 0.48} L${w * 0.55} ${h * 0.66} L${w * 0.78} ${h * 0.4} L${w} ${h * 0.6} L${w} ${h} L0 ${h}Z" fill="${a}" opacity=".55"/><circle cx="${w * 0.78}" cy="${h * 0.24}" r="${Math.min(w, h) * 0.08}" fill="${b}"/></svg>`;
		return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
	};

	const SHAPES: [number, number][] = [
		[3000, 2000],
		[2000, 3000],
		[3000, 2000],
		[4000, 3000],
		[1920, 1080],
		[3000, 3000],
		[3000, 2000],
		[2000, 3000],
		[4000, 2250],
		[3000, 2000],
		[3000, 2000],
		[2400, 3200],
		[3000, 2000],
		[1920, 1080],
	];
	const DAYS = ["2026-12-30T10:12:00", "2026-12-29T15:40:00", "2026-12-21T09:05:00"];
	const PHOTOS: Photo[] = SHAPES.map(([width, height], i) => ({
		id: `pho_${i}`,
		projectId: "prj_shed",
		path: `site/visit-${i + 1}.${i === 4 ? "mp4" : "jpg"}`,
		kind: i === 4 || i === 13 ? "video" : i === 9 ? "mockup" : "photo",
		takenAt: DAYS[i < 6 ? 0 : i < 11 ? 1 : 2]!,
		width,
		height,
		durationMs: i === 4 ? 42_000 : i === 13 ? 128_000 : null,
		shotBy: i % 3 ? "Ana" : "Lee",
		caption: i === 0 ? "North wall, before" : i === 7 ? "Roof beam" : null,
		exif: null,
		favourite: i === 2 || i === 7,
		favourites: i === 2 ? 2 : 0,
		deleted: false,
		addedAt: DAYS[0]!,
		source: i % 3 ? { id: "iph", name: "ana-iphone", kind: "phone" as const } : { id: "mbp", name: "lee-mbp", kind: "computer" as const },
		place: i < 6 ? "Bergen, Norway" : i < 11 ? (i === 8 ? "Voss, Norway" : "Bergen, Norway") : null,
	}));
	const ALBUMS: Album[] = [
		{ id: "alb_site", projectId: "prj_shed", title: "Site visit", path: ".yard/photos/albums/site.yalbum", coverPhotoId: null, smartQuery: null, sharedGroupId: null, count: 6, deleted: false, updatedAt: DAYS[0]! },
		{ id: "alb_client", projectId: "prj_shed", title: "Progress for Northport", path: ".yard/photos/albums/progress.yalbum", coverPhotoId: null, smartQuery: null, sharedGroupId: "Northport", count: 5, deleted: false, updatedAt: DAYS[0]! },
		{ id: "alb_videos", projectId: "prj_shed", title: "Videos", path: ".yard/photos/albums/videos.yalbum", coverPhotoId: null, smartQuery: { kind: "video" }, sharedGroupId: null, count: 0, deleted: false, updatedAt: DAYS[0]! },
	];
	// The story never talks to a server: every call waits forever, so the fixtures above stay as they are.
	const never = <T,>(): Promise<T> => new Promise<T>(() => {});
	const client: PhotosClient = {
		list: () => never(),
		scan: () => never(),
		thumb: () => never(),
		favourite: () => never(),
		edit: () => never(),
		remove: () => never(),
		restore: () => never(),
		albums: () => never(),
		albumPhotos: () => never(),
		createAlbum: () => never(),
		editAlbum: () => never(),
		share: () => never(),
	};

	function make(s: string): PhotosState {
		const place: PhotosPlace = s === "shared" ? { album: "alb_client" } : s === "deleted" ? "deleted" : "all";
		const p = new PhotosState(() => ({ project: "prj_shed", place }), { client });
		p.now = new Date("2026-12-30T12:00:00");
		p.albums = ALBUMS;
		p.deletedCount = s === "deleted" ? 2 : 3;
		p.photos = s === "empty" ? [] : s === "shared" ? PHOTOS.slice(0, 5) : s === "deleted" ? PHOTOS.slice(11, 13).map((x) => ({ ...x, deleted: true })) : PHOTOS;
		p.thumbs = new Map(PHOTOS.map((x, i) => [x.id, picture(i, x.width ?? 3, x.height ?? 2)]));
		if (s === "selected") p.selected = new Set(["pho_1", "pho_2", "pho_3"]);
		return p;
	}
	const photos = $derived(make(state));
</script>

<div class="frame" class:phone>
	<PhotosPage {photos} projectName="Shed" placeHref={() => "#"} {phone} addHref="#" />
</div>

<style>
	.frame {
		height: 820px;
		display: flex;
		flex-direction: column;
		background: var(--bg);
	}
	.frame.phone {
		height: 780px;
	}
	.frame > :global(*) {
		flex: 1;
		min-height: 0;
	}
</style>
