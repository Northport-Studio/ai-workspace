<script lang="ts">
	/* The app's object chip (F48): ObjectChip on the resolve cache, with its hover preview and an object's backlinks. */
	import type { ObjectBacklinks, ObjectSearchHit } from "@yard/shared/contract";
	import Backlinks from "#lib/shell/chip/Backlinks.svelte";
	import Chip from "#lib/shell/chip/Chip.svelte";
	import { ObjectCache, type ObjectEntry } from "#lib/shell/chip/resolve.svelte.ts";
	import { BacklinkList } from "#lib/shell/chip/backlinks.svelte.ts";
	import HoverPreview from "#lib/shell/chip/HoverPreview.svelte";
	import { hoverEntity, previewModel } from "#lib/shell/chip/preview.ts";
	import { ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import { normalizeView } from "@yard/shared/view";
	import HOVER_CLIP from "../../../../../../mods/studio/views/hover-clip.json";
	import { ENTITIES } from "./StudioData.ts";

	let p: { kind?: string; state?: string; open?: boolean; inline?: boolean } = $props();

	const hit = (id: string, kind: string, title: string, extra: Partial<ObjectSearchHit> = {}): ObjectSearchHit => ({ id, kind, refId: id, projectId: "prj_SHED", projectKey: "SHED", title, path: null, key: null, updatedAt: "2026-12-28T15:30:00Z", ...extra });
	const DOOR = hit("obj_door", "item", "Fix the shed door hinge", { key: "SHED-41" });

	const ENTRIES: Record<string, ObjectEntry> = {
		ok: { state: "ok", object: DOOR },
		missing: { state: "missing", object: null },
		"no-access": { state: "no-access", object: null },
		archived: { state: "archived", object: hit("obj_old", "doc", "Old shed budget") },
		loading: { state: "loading", object: null },
		xproj: { state: "ok", object: hit("obj_moon", "doc", "Moon base life support", { projectId: "prj_MOON", projectKey: "MOON" }) },
		studio: { state: "ok", object: hit("obj_clip", "studio.clip", "Boss splits", { refId: "c1" }) },
	};

	// A Studio clip's hover: the preview with Studio's own `entity.hover` view (mods/studio/views/hover-clip.json),
	// drawn from the fixture the API would answer for it, not fetched.
	const CLIP = ENTITIES.clip[0]!;
	const clipView = normalizeView(HOVER_CLIP);
	const clipScope = { e: CLIP, $entity: hoverEntity("studio.clip", "c1"), prefs: {}, $prefs: {}, $selection: [] };
	const host: ViewHost = { onaction: () => {} };
	const entry = $derived(ENTRIES[p.state ?? "ok"] ?? ENTRIES.ok!);

	const cache = new ObjectCache({ transport: async () => [], schedule: () => {} });
	const BACKLINKS: ObjectBacklinks = {
		truncated: false,
		backlinks: [
			{ id: "l1", relation: "mentions", quote: "Blocked until the door hinge is fixed.", createdAt: "2026-12-28T10:00:00Z", object: hit("obj_a", "item", "Paint the shed", { key: "SHED-44" }) },
			{ id: "l2", relation: "links", quote: null, createdAt: "2026-12-27T10:00:00Z", object: hit("obj_b", "doc", "Shed build plan") },
			{ id: "l3", relation: "mentions", quote: "Same hinge as the shed's — order two.", createdAt: "2026-12-26T10:00:00Z", object: hit("obj_c", "item", "Gate latch", { projectId: "prj_MOON", projectKey: "MOON", key: "MOON-3" }) },
		],
	};
	const list = new BacklinkList({ cache, load: async () => BACKLINKS });
</script>

{#if p.state === "studio" && p.open}
	<div class="w-[320px]">
		<HoverPreview static model={previewModel(entry, "acme")} entity={hoverEntity("studio.clip", "c1")} workspaceId="ws_demo">
			{#snippet views()}<ViewRenderer view={clipView} scope={clipScope} {host} />{/snippet}
		</HoverPreview>
	</div>
{:else if p.kind === "Backlinks"}
	<div class="w-[420px]">
		<Backlinks org="acme" object="obj_door" inProject="SHED" {list} />
	</div>
{:else}
	<!-- Room under the chip only while its preview is open. -->
	<div class="flex w-[520px] flex-col gap-2 text-(length:--text-sm)/(--lh) {p.open ? 'min-h-[260px]' : ''}">
		{#if p.inline}
			<p class="m-0">
				See <Chip org="acme" object="obj_x" inProject="SHED" inline {entry} {cache} fallback={{ kind: "item", key: "SHED-41" }} open={!!p.open} /> before the paint goes on.
			</p>
		{:else}
			<div><Chip org="acme" object="obj_x" inProject="SHED" {entry} {cache} fallback={{ kind: "item", key: "SHED-41" }} open={!!p.open} /></div>
		{/if}
	</div>
{/if}
