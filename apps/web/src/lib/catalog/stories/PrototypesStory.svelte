<script lang="ts">
	/* Fixtures for the Prototypes app (A44, A45): the list of a project's prototypes, and a prototype's viewer. */
	import { untrack } from "svelte";
	import { PROTO_SCHEMA, type PrototypeManifestV2 } from "@yard/shared/objects";
	import { CommentComposer } from "@yard/shared/ui";
	import ItemStrip from "#lib/prototypes/ItemStrip.svelte";
	import PrototypesList from "#lib/prototypes/PrototypesList.svelte";
	import Stage from "#lib/prototypes/Stage.svelte";
	import StageBar from "#lib/prototypes/StageBar.svelte";
	import { notesOf } from "#lib/prototypes/proto-review.svelte.ts";
	import type { StageArea } from "#lib/prototypes/stage-view.svelte.ts";
	import { clipName, ViewerState } from "#lib/prototypes/viewer.svelte.ts";
	import type { PrototypeRow } from "#lib/prototypes/prototypes-list.svelte.ts";

	let { view = "list" }: { view?: string } = $props();

	// tokens-allow: fixture pictures stand for screenshots an agent took, so they carry their own colours
	const shot = (label: string, bg: string, fg: string) =>
		`data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="${bg}"/><rect x="80" y="80" width="1120" height="64" rx="12" fill="${fg}" opacity=".18"/><rect x="80" y="200" width="520" height="40" rx="8" fill="${fg}" opacity=".5"/><rect x="80" y="260" width="760" height="24" rx="6" fill="${fg}" opacity=".25"/><rect x="80" y="300" width="680" height="24" rx="6" fill="${fg}" opacity=".25"/><rect x="80" y="380" width="220" height="56" rx="12" fill="${fg}"/><text x="80" y="720" font-family="sans-serif" font-size="40" fill="${fg}">${label}</text></svg>`)}`;

	const DAY = 86_400_000;
	const now = Date.parse("2026-12-30T12:00:00Z");
	const row = (r: Partial<PrototypeRow> & Pick<PrototypeRow, "key" | "title">): PrototypeRow => ({ id: r.key, path: `.yard/prototypes/${r.key}.yproto`, image: null, meta: "", state: null, madeBy: null, updatedAt: null, archived: false, broken: null, ...r });
	const rows: PrototypeRow[] = [
		row({ key: "onboarding", title: "Onboarding", image: shot("Welcome", "#f4f1ea", "#2b2a27"), meta: "3 rounds · 5 screens", state: { label: "2 open comments", tone: "warning" }, madeBy: "SHED-41", updatedAt: new Date(now - 2 * 3600_000).toISOString() }), // tokens-allow: fixture screenshot colours
		row({ key: "pricing", title: "Pricing page", image: shot("Plans", "#1d2633", "#e8eef7"), meta: "2 rounds · 3 screens", state: { label: "In review", tone: "info" }, madeBy: "SHED-38", updatedAt: new Date(now - DAY).toISOString() }), // tokens-allow: fixture screenshot colours
		row({ key: "settings", title: "Settings on a phone", meta: "1 round · 0 screens", state: { label: "No screens yet", tone: "outline" }, updatedAt: new Date(now - 2 * DAY).toISOString() }),
		row({ key: "search", title: "Search results", state: { label: "Cannot be read", tone: "danger" }, updatedAt: new Date(now - 3 * DAY).toISOString(), broken: "prototype.json: rounds is missing" }),
	];

	const NAMES: Record<string, string> = { welcome: "Welcome", account: "Make an account", team: "Invite the team", project: "First project", done: "Done" };
	const round = (n: number) => ({ round: n, tracks: [{ id: "screen", kind: "screen" as const, clips: Object.entries(NAMES).map(([id, name], i) => ({ id, kind: "image" as const, src: `r${n}/${id}.png`, name, startMs: i * 5000, durationMs: 5000 })) }] });
	const manifest: PrototypeManifestV2 = { schema: PROTO_SCHEMA, title: "Onboarding", sources: { files: [], urls: [], blocks: [] }, rounds: [round(2), round(3)] };
	// tokens-allow: fixture screenshot colours
	const colours: Record<string, [string, string]> = { welcome: ["#f4f1ea", "#2b2a27"], account: ["#eef2fb", "#1d2b4a"], team: ["#f6eef4", "#3d1f35"], project: ["#eaf3ee", "#1f3a2c"], done: ["#fdf4e3", "#4a3410"] };
	const viewer = new ViewerState(() => ({ load: async (clip) => ({ url: shot(clipName(clip), ...colours[clip.id]!), html: null, phone: null, error: null }) }));
	viewer.open(manifest);

	const thread = (id: string, body: string, area: StageArea) => ({ id, workspaceId: "prj_1", containerId: null, objectId: "obj_1", anchor: { kind: "frame" as const, frameId: "welcome", round: 3, ...area }, resolved: false, resolvedBy: null, createdAt: `2026-12-30T09:0${id}:00Z`, comments: [{ id: `c${id}`, author: { id: "u1", name: "Ada Park" }, body, createdAt: "2026-12-30T09:00:00Z", editedAt: null, deleted: false, attachments: [] }], sent: null });
	const notes = $derived(notesOf([thread("1", "Make this the only button on the screen.", { x: 0.06, y: 0.47, w: 0.18, h: 0.08 }), thread("2", "Too much text here.", { x: 0.6, y: 0.33 })], viewer.round));
	const commenting = untrack(() => view === "commenting");
	let pending = $state<StageArea | null>(commenting ? { x: 0.06, y: 0.24, w: 0.42, h: 0.07 } : null);
	let draft = $state("Could this be shorter?");
</script>

{#if view === "list" || view === "empty"}
	<div class="list">
		<PrototypesList rows={view === "empty" ? [] : rows} href={(r) => `#${r.key}`} {now} />
	</div>
{:else}
	<div class="viewer">
		<Stage shown={viewer.shown} view={viewer.view} waiting={viewer.waiting} {commenting} pins={notes.filter((n) => n.itemId === viewer.shown?.id)} focused={commenting ? null : "1"} pending={viewer.shown?.id === "welcome" ? pending : null} onplace={(area) => (pending = area)}>
			{#snippet composer()}<CommentComposer {draft} placeholder="What about it?" ondraft={(t) => (draft = t)} onsend={() => (pending = null)} oncancel={() => (pending = null)} />{/snippet}
		</Stage>
		<StageBar
			name={viewer.item ? clipName(viewer.item) : ""}
			index={viewer.index}
			count={viewer.items.length}
			percent={viewer.view.percent}
			{commenting}
			onstep={(by) => viewer.step(by)}
			oncomment={() => {}}
			onlive={() => {}}
			onphone={() => {}}
			onzoom={(d) => viewer.view.zoomBy(d > 0 ? 1.25 : 0.8)}
			onactual={() => viewer.view.zoomTo(1)}
			onfit={() => viewer.view.fit()}
			onfullscreen={() => {}}
		/>
		<ItemStrip items={viewer.items} current={viewer.item?.id ?? null} thumb={(c) => viewer.thumb(c)} comments={{ welcome: 2 }} onpick={(id) => viewer.select(id)} />
	</div>
{/if}

<style>
	.list {
		padding: 20px;
	}
	.viewer {
		display: flex;
		flex-direction: column;
		height: 620px;
	}
</style>
