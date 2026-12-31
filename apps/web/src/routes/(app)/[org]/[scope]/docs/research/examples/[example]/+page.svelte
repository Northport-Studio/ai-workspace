<script lang="ts">
	/*
	 * A research doc's examples (wave 17): the example viewer on the open one, with the doc's other examples beside
	 * it. The page reads the example (manifest and file addresses), its research doc's list, and each text file the
	 * viewer asks for, through the objects API; models are read the same way and handed to the viewport as blob URLs.
	 */
	import { onDestroy } from "svelte";
	import { goto } from "$app/navigation";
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
	const blobs = new Map<string, string>(); // the models' blob URLs, by their API address

	/** A model's file as a blob URL the three.js loaders can fetch; other files keep their API address. */
	async function withModelUrls(view: ExampleView): Promise<ExampleView> {
		const files = await Promise.all(
			view.files.map(async (f) => {
				const role = fileRole(f.path);
				if (!f.url || (role !== "gltf" && role !== "obj")) return f;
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

	const docHref = $derived(research && app ? app.href(research) : null);
	const open = (id: string) => void goto(`/${slug}/${scope}/docs/research/examples/${encodeURIComponent(id)}`, { replace: true, reset: false });
</script>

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
			<ExampleViewer {examples} {current} onselect={open} {readText} phone={viewport.phone}>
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
