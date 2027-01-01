<script lang="ts">
	/*
	 * A research doc's examples (wave 17): the example viewer on the open one, with the doc's other examples beside
	 * it. The page reads the example (manifest and file addresses), its research doc's list, and each file the viewer
	 * asks for, through the objects API: text as text, and pictures, media and PDFs as blob URLs of their bytes (with
	 * their type); models are read the same way and handed to the viewport as blob URLs. Mods' viewers (views in the
	 * `research.example` slot) are drawn here by SlotHost, with the example as `$entity`.
	 */
	import { onDestroy } from "svelte";
	import { goto } from "$app/navigation";
	import { filesHref as folderHref } from "#lib/files/listing.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import SlotHost from "#lib/views/slots/SlotHost.svelte";
	import type { ModViewer } from "#lib/research/examples/viewer-choice.ts";
	import { page } from "$app/state";
	import type { ResearchDetail } from "@yard/shared/contract";
	import { Breadcrumbs, Button, PageShell, Spinner } from "@yard/shared/ui";
	import { errorText } from "#lib/format/nav.ts";
	import ExampleViewer from "#lib/research/examples/ExampleViewer.svelte";
	import { exampleFromDetail, fileRole, type ExampleFile, type ExampleView } from "#lib/research/examples/manifest.ts";
	import { exampleFileBytes, researchApi } from "#lib/research/research-api.ts";
	import { getResearchApp } from "#lib/research/research.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const app = getResearchApp();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const current = $derived(page.params.example ?? "");

	let examples = $state.raw<ExampleView[]>([]); // ui-state: the doc's examples, read for this page
	let research = $state.raw<ResearchDetail | null>(null); // ui-state: the doc they belong to
	let error = $state<string | null>(null); // ui-state: why the example could not be read
	let loading = $state(true); // ui-state: reading
	let seq = 0;
	const blobs = new Map<string, string>(); // the models' and other files' blob URLs, by their API address
	let bundles = $state.raw<Record<string, { path: string; projectId: string }>>({}); // ui-state: each example's bundle, for Files and mods' viewers

	/** A model's file as a blob URL the three.js loaders can fetch; other files keep their API address. */
	async function withModelUrls(view: ExampleView): Promise<ExampleView> {
		const files = await Promise.all(
			view.files.map(async (f) => {
				const role = fileRole(f.path);
				if (!f.url || (role !== "gltf" && role !== "obj" && role !== "model")) return f;
				if (!blobs.has(f.url)) {
					const bytes = await exampleFileBytes(f.url).catch(() => null);
					if (!bytes) return { ...f, url: undefined };
					blobs.set(f.url, URL.createObjectURL(new Blob([bytes as BlobPart], { type: f.path.endsWith(".glb") ? "model/gltf-binary" : "text/plain" })));
				}
				return { ...f, url: blobs.get(f.url) };
			}),
		);
		return { ...view, files };
	}
	onDestroy(() => {
		for (const url of blobs.values()) URL.revokeObjectURL(url);
	});

	async function load(id: string) {
		const mine = ++seq;
		loading = true;
		error = null;
		try {
			const first = await researchApi.example(id);
			const doc = await researchApi.get(first.researchId).catch(() => null);
			const others = doc ? doc.exampleList.filter((e) => e.id !== id && e.status === "ready") : [];
			const details = [first, ...(await Promise.all(others.map((e) => researchApi.example(e.id).catch(() => null))))].filter((d) => d !== null);
			if (mine !== seq) return;
			const views = await Promise.all(details.map((d) => exampleFromDetail(d)).flatMap((r) => (r.ok ? [withModelUrls(r.example)] : [])));
			if (mine !== seq) return;
			const head = exampleFromDetail(first);
			if (!head.ok) error = head.error;
			research = doc;
			bundles = Object.fromEntries(details.map((d) => [d.id, { path: d.path, projectId: d.projectId }]));
			// The doc's own order.
			const order = doc?.exampleList.map((e) => e.id) ?? [];
			examples = views.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
		} catch (err) {
			if (mine === seq) error = errorText(err);
		} finally {
			if (mine === seq) loading = false;
		}
	}

	$effect(() => {
		const id = current;
		if (!id) return;
		if (examples.some((e) => e.id === id)) return;
		void load(id);
	});

	async function readText(file: ExampleFile): Promise<string> {
		if (!file.url) throw new Error(`${file.path} has no address`);
		return new TextDecoder().decode(await exampleFileBytes(file.url));
	}

	/** The type a file's blob is given, so the browser draws it: an SVG only ever as an image (`<img>`). */
	const MIME: Record<string, string> = {
		png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", ico: "image/x-icon", svg: "image/svg+xml",
		mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac", pdf: "application/pdf",
	};
	async function readUrl(file: ExampleFile): Promise<string> {
		if (!file.url) throw new Error(`${file.path} has no address`);
		const known = blobs.get(file.url);
		if (known) return known;
		const ext = file.path.split(".").pop()?.toLowerCase() ?? "";
		const url = URL.createObjectURL(new Blob([(await exampleFileBytes(file.url)) as BlobPart], { type: MIME[ext] ?? "application/octet-stream" }));
		blobs.set(file.url, url);
		return url;
	}

	/** Mods' viewers for examples: views in the `research.example` slot, with what each says it draws. */
	const mods = $derived<ModViewer[]>(viewRegistry.forSlot("research.example").map((v) => ({ key: v.key, title: v.view.title, for: v.view.for ?? [] })));
	const openRef = (ref: unknown) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href);
	/** The example's folder in Files, when the page is in a project (the bundle is in the project's files). */
	const filesHref = (e: ExampleView) => {
		const b = bundles[e.id];
		return b && scope !== "all" ? folderHref(slug, scope, b.path) : undefined;
	};

	const docHref = $derived(research && app ? app.href(research) : null);
	const open = (id: string) => void goto(`/${slug}/${scope}/docs/research/examples/${encodeURIComponent(id)}`, { replace: true, reset: false });
</script>

{#snippet modView(key: string, path: string | null, e: ExampleView)}
	{@const b = bundles[e.id]}
	<!-- The mod's viewer reads the example as `$entity`: its manifest, its files (paths and API addresses), the file it is for. -->
	<SlotHost
		registry={viewRegistry}
		slot="research.example"
		only={key}
		workspaceId={b?.projectId ?? null}
		context={{ project: b?.projectId, entity: { kind: "example", id: e.id, path: b?.path, manifest: e.manifest, files: e.files.map((f) => ({ path: f.path, url: f.url, size: f.size })), file: path ?? e.manifest.entry } }}
		fill
		open={openRef}
	/>
{/snippet}

<svelte:head><title>Examples · {research?.title ?? "Research"}</title></svelte:head>

<PageShell>
	{#snippet lead()}
		<Breadcrumbs
			items={[{ label: "Research", href: `/${slug}/${scope}/docs/research` }, ...(research && docHref ? [{ label: research.title, href: docHref }] : []), { label: "Examples" }]}
			label="Location"
		/>
	{/snippet}
	{#if loading && !examples.length}
		<div class="wait"><Spinner size={18} /></div>
	{:else if error && !examples.length}
		<div class="p-empty"><div class="p-empty-title">The example could not be read</div><div class="p-empty-text">{error}</div></div>
	{:else}
		<div class="viewer" data-research-examples={current}>
			<ExampleViewer {examples} {current} onselect={open} {readText} {readUrl} {filesHref} {mods} modView={mods.length ? modView : undefined} phone={viewport.phone}>
				{#snippet actions()}
					{#if docHref}<Button size="sm" icon="file" href={docHref}>Open the doc</Button>{/if}
				{/snippet}
			</ExampleViewer>
		</div>
	{/if}
</PageShell>

<style>
	.wait {
		display: grid;
		place-items: center;
		padding: var(--s6);
	}
	.viewer {
		height: 100%;
		min-height: 0;
	}
</style>
