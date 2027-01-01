<script lang="ts">
	/* Fixtures for the Prototypes app (A44, A45): the list of a project's prototypes, and the player with its timeline. */
	import { untrack } from "svelte";
	import { PROTO_SCHEMA, type PrototypeManifestV2 } from "@yard/shared/objects";
	import Player from "#lib/prototypes/Player.svelte";
	import PrototypesList from "#lib/prototypes/PrototypesList.svelte";
	import Timeline from "#lib/prototypes/Timeline.svelte";
	import { PlayerState, type ClipMedia, type MediaSource } from "#lib/prototypes/player.svelte.ts";
	import type { PrototypeRow } from "#lib/prototypes/prototypes-list.svelte.ts";

	let { view = "list" }: { view?: string } = $props();

	// tokens-allow: fixture pictures stand for screenshots an agent took, so they carry their own colours
	const shot = (label: string, bg: string, fg: string) =>
		`data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="${bg}"/><rect x="80" y="80" width="1120" height="64" rx="12" fill="${fg}" opacity=".18"/><rect x="80" y="200" width="520" height="40" rx="8" fill="${fg}" opacity=".5"/><rect x="80" y="260" width="760" height="24" rx="6" fill="${fg}" opacity=".25"/><rect x="80" y="300" width="680" height="24" rx="6" fill="${fg}" opacity=".25"/><rect x="80" y="380" width="220" height="56" rx="12" fill="${fg}"/><text x="80" y="720" font-family="sans-serif" font-size="40" fill="${fg}">${label}</text></svg>`)}`;

	const DAY = 86_400_000;
	const now = Date.parse("2026-12-30T12:00:00Z");
	// tokens-allow: fixture screenshot colours
	const rows: PrototypeRow[] = [
		{ key: "onboarding", id: "obj_1", title: "Onboarding", source: "bundle", image: shot("Welcome", "#f4f1ea", "#2b2a27"), meta: "Round 3 · 5 screens · 0:42", madeBy: "SHED-41", updatedAt: new Date(now - 2 * 3600_000).toISOString(), archived: false, broken: null }, // tokens-allow: fixture screenshot colours
		{ key: "pricing", id: "obj_2", title: "Pricing page", source: "bundle", image: shot("Plans", "#1d2633", "#e8eef7"), meta: "Round 2 · 3 screens · 0:18", madeBy: "SHED-38", updatedAt: new Date(now - DAY).toISOString(), archived: false, broken: null }, // tokens-allow: fixture screenshot colours
		{ key: "blk_92", id: "blk_92", title: "Checkout flow", source: "canvas", image: shot("Pay", "#eaf3ee", "#1f3a2c"), meta: "Round 4", madeBy: null, updatedAt: null, archived: false, broken: null }, // tokens-allow: fixture screenshot colours
		{ key: "settings", id: "obj_3", title: "Settings, phone", source: "bundle", image: null, meta: "Round 1 · 2 screens", madeBy: "SHED-12", updatedAt: new Date(now - 9 * DAY).toISOString(), archived: false, broken: null }, // tokens-allow: fixture screenshot colours
		{ key: "search", id: "obj_4", title: "Search results", source: "bundle", image: null, meta: "", madeBy: null, updatedAt: new Date(now - 3 * DAY).toISOString(), archived: false, broken: "prototype.json: rounds is missing" },
	];

	const manifest: PrototypeManifestV2 = {
		schema: PROTO_SCHEMA,
		title: "Onboarding",
		sources: { files: [], urls: [], blocks: [] },
		rounds: [
			{
				round: 3,
				tracks: [
					{
						id: "screen",
						kind: "screen",
						clips: [
							{ id: "welcome", kind: "image", src: "welcome.png", name: "Welcome", startMs: 0, durationMs: 8000 },
							{ id: "account", kind: "image", src: "account.png", name: "Make an account", startMs: 8000, durationMs: 10_000 },
							{ id: "team", kind: "image", src: "team.png", name: "Invite the team", startMs: 18_000, durationMs: 9000 },
							{ id: "project", kind: "image", src: "project.png", name: "First project", startMs: 27_000, durationMs: 9000 },
							{ id: "done", kind: "image", src: "done.png", name: "Done", startMs: 36_000, durationMs: 6000 },
						],
					},
					{ id: "voice", kind: "voice", clips: [{ id: "vo1", kind: "audio", src: "vo1.mp3", name: "Intro", startMs: 1000, durationMs: 6000, transcript: "Welcome to Yard. Let's set up your first project." }, { id: "vo2", kind: "audio", src: "vo2.mp3", name: "Team", startMs: 18_500, durationMs: 7000, transcript: "Invite the people you work with." }] },
					{ id: "music", kind: "music", clips: [{ id: "bed", kind: "audio", src: "bed.mp3", name: "Music bed", startMs: 0, durationMs: 42_000 }] },
				],
			},
		],
	};
	// tokens-allow: fixture screenshot colours
	const colours: Record<string, [string, string]> = { welcome: ["#f4f1ea", "#2b2a27"], account: ["#eef2fb", "#1d2b4a"], team: ["#f6eef4", "#3d1f35"], project: ["#eaf3ee", "#1f3a2c"], done: ["#fdf4e3", "#4a3410"] };
	const media: Record<string, ClipMedia> = {};
	for (const clip of manifest.rounds[0]!.tracks[0]!.clips) media[clip.id] = { url: shot(clip.name ?? clip.id, ...colours[clip.id]!), html: null, phone: null, error: null };
	const source: MediaSource = { load: async (clip) => media[clip.id] ?? { url: null, html: null, phone: null, error: null } };

	const player = new PlayerState(() => source);
	const selected = untrack(() => view === "selected");
	player.open(manifest, null);
	player.seek(selected ? 20_500 : 12_000);
	if (selected) player.selected = "vo2";
</script>

{#if view === "list" || view === "empty"}
	<div class="frame">
		<PrototypesList rows={view === "empty" ? [] : rows} href={(r) => `#${r.key}`} {now} />
	</div>
{:else}
	<div class="frame stack">
		<Player screen={player.screen} screens={player.screens} playing={player.playingClips} media={{ ...media, ...player.media }} t={player.t} duration={player.duration} paused={!player.playing} ontoggle={() => player.toggle()} onseek={(ms) => player.seek(ms)} onnext={() => player.next()} onprev={() => player.prev()} />
		<div class="p-card"><Timeline tracks={player.tracks} duration={player.duration} t={player.t} selected={player.selected} onseek={(ms) => player.seek(ms)} onselect={(id) => (player.selected = id)} /></div>
	</div>
{/if}

<style>
	.frame {
		padding: 16px;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
</style>
