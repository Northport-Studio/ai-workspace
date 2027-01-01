<script lang="ts">
	import type { CommentAnchor, CommentThread, Photo } from "@yard/shared/contract";
	import { ObjectComments, type ObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
	import Lightbox from "#lib/photos/Lightbox.svelte";
	import { LightboxState } from "#lib/photos/lightbox.svelte.ts";
	import { PhotosState } from "#lib/photos/photos.svelte.ts";
	import type { PhotosClient } from "#lib/photos/photos-client.ts";

	/* Fixtures for the lightbox (A40) and the crop tool (A41): a site visit's photos, three pins on the first one. */
	let { state = "pins", phone = false }: { state?: string; phone?: boolean } = $props();

	// prettier-ignore
	const PALETTE = [["#6d8fb3", "#c9d6e3"], ["#8a9a5b", "#d9dfc4"], ["#b37d5c", "#ecd3c1"], ["#5f7f79", "#c3d6d2"], ["#9b7fb0", "#ddd0e7"], ["#c2a14d", "#efe2bd"]]; // tokens-allow: fixture pictures are SVG data URLs, which cannot read the theme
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
		[3000, 3000],
		[3000, 2000],
		[2400, 3200],
		[3000, 2000],
		[1920, 1080],
		[3000, 2000],
		[3000, 2000],
		[2000, 3000],
	];
	const PHOTOS: Photo[] = SHAPES.map(([width, height], i) => ({
		id: `pho_${i}`,
		projectId: "prj_shed",
		path: `site/IMG_20${41 + i}.jpg`,
		kind: "photo",
		takenAt: "2026-12-29T10:12:00Z",
		width,
		height,
		durationMs: null,
		shotBy: "Ana",
		caption: i === 0 ? "North wall, before the render" : null,
		exif: { make: "Canon", model: "EOS R6", aperture: 5.6, exposure: "1/250", iso: 400, focalLength: 35 },
		favourite: i === 0,
		favourites: i === 0 ? 2 : 0,
		deleted: false,
		addedAt: "2026-12-29T12:00:00Z",
		source: { id: "mbp", name: "ana-iphone", kind: "phone" },
		place: "Bergen, Norway",
	}));
	const never = <T,>(): Promise<T> => new Promise<T>(() => {});
	const client: PhotosClient = {
		list: () => never(),
		scan: () => never(),
		thumb: async (id) => {
			const i = Number(id.slice(4));
			return picture(i, SHAPES[i]![0], SHAPES[i]![1]);
		},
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

	let seq = 0;
	const thread = (anchor: CommentAnchor, bodies: [string, string][], at: string, resolved = false): CommentThread => ({
		id: `cth_${++seq}`,
		workspaceId: "prj_shed",
		containerId: null,
		objectId: "obj_img",
		anchor,
		resolved,
		resolvedBy: resolved ? { id: "u2", name: "Lin" } : null,
		createdAt: at,
		comments: bodies.map(([who, body], i) => ({ id: `cmt_${seq}_${i}`, author: { id: who === "Ada" ? "u1" : "u2", name: who }, body, createdAt: at, editedAt: null, deleted: false, attachments: [] })),
		sent: null,
	});
	const pin = (x: number, y: number): CommentAnchor => ({ kind: "region", x, y, w: 0, h: 0 });
	const THREADS: CommentThread[] = [
		thread(pin(0.32, 0.58), [["Ada", "This crack runs into the lintel: can we get a closer shot?"], ["Lin", "Going back on Thursday."]], "2026-12-29T10:00:00Z"),
		thread(pin(0.7, 0.3), [["Lin", "Flashing is missing on this side."]], "2026-12-29T11:00:00Z"),
		thread(pin(0.55, 0.8), [["Ada", "Scaffold tag out of date."]], "2026-12-29T12:00:00Z"),
		thread({ kind: "object" }, [["Ada", "Use this one in the progress report."]], "2026-12-29T13:00:00Z"),
	];
	const commentsClient: ObjectCommentsClient = {
		list: async () => ({ threads: THREADS, objectId: "obj_img", projectId: "prj_shed" }),
		start: async (_id, body) => thread(body.anchor, [["Ada", body.body]], new Date().toISOString()),
		reply: () => never(),
		resolve: () => never(),
		remove: async () => {},
	};
	const MEMBERS = [
		{ id: "u1", name: "Ada" },
		{ id: "u2", name: "Lin" },
	];

	function make(s: string) {
		const photos = new PhotosState(() => ({ project: "prj_shed", place: "all" }), { client });
		photos.photos = PHOTOS;
		photos.thumbs = new Map(PHOTOS.map((p, i) => [p.id, picture(i, p.width!, p.height!)]));
		const comments = new ObjectComments(commentsClient);
		const lb = new LightboxState({ photos, project: () => "prj_shed", client, comments, files: { object: async () => ({ id: "obj_img", path: "site/IMG_2041.jpg", kind: "file" }), versions: async () => ({ path: "site/IMG_2041.jpg", file: "site/IMG_2041.jpg", versions: [{ id: "a1b2c3d", source: "git", path: "site/IMG_2041.jpg", message: "Add the site visit photos", author: "Ana", date: "2026-12-29T12:00:00Z", short: "a1b2c3d", run: null }], truncated: false }) } });
		lb.open("pho_0", s === "info" ? "info" : s === "history" ? "history" : "comments");
		if (s === "history") lb.setTab("history");
		if (s === "pinning") void Promise.resolve().then(() => setTimeout(() => lb.pinAt(240, 120, 600, 400), 0));
		if (s === "crop" || s === "saving") {
			lb.startCrop();
			lb.setAspect("4:5");
			lb.setStraighten(4);
			if (s === "saving") lb.saving = true;
		}
		return { photos, lb };
	}
	const made = $derived(make(state));
</script>

<div class="frame" class:phone>
	<Lightbox lb={made.lb} photos={made.photos} canEdit {phone} contained members={MEMBERS} me="u1" />
</div>

<style>
	.frame {
		position: relative;
		flex: 1;
		width: 100%;
		height: 820px;
		overflow: hidden;
	}
	.frame.phone {
		flex: none;
		width: 390px;
		height: 780px;
	}
</style>
