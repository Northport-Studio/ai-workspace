<script lang="ts">
	/*
	 * Fixtures for a prototype's review (A46, A47): present mode with a timecoded comment and pins, the comments list
	 * (pins → items), Rounds and Changes, and Refine / Implement with the item they made.
	 */
	import type { CommentThread, PrototypeAgentResult } from "@yard/shared/contract";
	import { PROTO_SCHEMA, type ProtoRound, type PrototypeManifestV2 } from "@yard/shared/objects";
	import Present from "#lib/prototypes/Present.svelte";
	import ProtoAgentPanel from "#lib/prototypes/ProtoAgentPanel.svelte";
	import ProtoComments from "#lib/prototypes/ProtoComments.svelte";
	import ProtoRounds from "#lib/prototypes/ProtoRounds.svelte";
	import type { ClipMedia } from "#lib/prototypes/player.svelte.ts";
	import { notesOf, roundRows, screenChanges } from "#lib/prototypes/proto-review.svelte.ts";

	let { view = "present" }: { view?: string } = $props();

	// tokens-allow: fixture pictures stand for screenshots an agent took, so they carry their own colours
	const shot = (label: string, bg: string, fg: string) =>
		`data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="${bg}"/><rect x="80" y="80" width="1120" height="64" rx="12" fill="${fg}" opacity=".18"/><rect x="80" y="200" width="520" height="40" rx="8" fill="${fg}" opacity=".5"/><rect x="80" y="260" width="760" height="24" rx="6" fill="${fg}" opacity=".25"/><rect x="80" y="380" width="220" height="56" rx="12" fill="${fg}"/><text x="80" y="720" font-family="sans-serif" font-size="40" fill="${fg}">${label}</text></svg>`)}`;

	const screens = (n: number) => [
		{ id: "welcome", kind: "image" as const, src: `r${n}/welcome.png`, name: "Welcome", startMs: 0, durationMs: 8000 },
		{ id: "account", kind: "image" as const, src: `r${n}/account.png`, name: "Make an account", startMs: 8000, durationMs: 10_000 },
		...(n > 2 ? [{ id: "team", kind: "image" as const, src: "r3/team.png", name: "Invite the team", startMs: 18_000, durationMs: 9000 }] : [{ id: "tour", kind: "image" as const, src: "r2/tour.png", name: "Tour", startMs: 18_000, durationMs: 6000 }]),
	];
	const R2: ProtoRound = { round: 2, createdAt: "2026-12-28T10:00:00Z", tracks: [{ id: "screen", kind: "screen", clips: screens(2) }] };
	const R3: ProtoRound = {
		round: 3,
		createdAt: "2026-12-30T09:00:00Z",
		changes: {
			changed: [
				{ what: "The sign-up button is bigger and first", why: "Two comments said it was hard to find" },
				{ what: "Invite the team replaces the tour", why: "Asked for at 0:21 in round 2" },
			],
			untouched: [{ what: "Pricing and the footer", note: "as in the app" }],
		},
		tracks: [{ id: "screen", kind: "screen", clips: screens(3) }],
	};
	const manifest: PrototypeManifestV2 = { schema: PROTO_SCHEMA, title: "Onboarding", sources: { files: [], urls: [], blocks: [] }, rounds: [{ round: 1, tracks: [{ id: "screen", kind: "screen", clips: screens(1).slice(0, 2) }] }, R2, R3] };

	let seq = 0;
	const thread = (anchor: CommentThread["anchor"], body: string, who = "Ada Park"): CommentThread => ({
		id: `cth_${++seq}`,
		workspaceId: "prj_1",
		containerId: null,
		objectId: "obj_proto",
		anchor,
		resolved: false,
		resolvedBy: null,
		createdAt: new Date(2026, 11, 30, 9, seq).toISOString(),
		comments: [{ id: `cmt_${seq}`, author: { id: "u1", name: who }, body, createdAt: new Date(2026, 11, 30, 9, seq).toISOString(), editedAt: null, deleted: false, attachments: [] }],
		sent: null,
	});
	const threads = [
		thread({ kind: "time", at: 4.5, round: 3 }, "The voice runs ahead of the screen here.", "Sam Ito"),
		thread({ kind: "frame", frameId: "welcome", x: 0.22, y: 0.52, at: 2, round: 3 }, "Make this the only button on the screen."),
		thread({ kind: "frame", frameId: "welcome", x: 0.72, y: 0.15, at: 3, round: 3 }, "Logo is too small next to the title.", "Lee Moss"),
		thread({ kind: "time", at: 21, round: 3 }, "Can we skip inviting the team for now?", "Sam Ito"),
		thread({ kind: "time", at: 9, round: 2 }, "Old round: tour is too long."),
	];
	const notes = notesOf(threads, 3);
	const pins = notes.filter((n) => n.kind === "pin" && n.frameId === "welcome");
	const duration = 27_000;
	const markers = notes.filter((n) => n.at !== null).map((n) => ({ id: n.thread.id, n: n.n, x: ((n.at! * 1000) / duration) * 100, label: `${n.n}. ${n.text}` }));

	// tokens-allow: fixture screenshot colours
	const media: Record<string, ClipMedia> = { welcome: { url: shot("Welcome", "#f4f1ea", "#2b2a27"), html: null, phone: null, error: null } };
	const screen = R3.tracks[0]!.clips[0]!;

	const started: { kind: "refine"; result: PrototypeAgentResult } = { kind: "refine", result: { item: { itemId: "itm_1", key: "SHED-52", title: "Refine Onboarding: round 4", work: null, notStarted: null }, round: 3, comments: 4 } };
	const made = { [notes[0]!.thread.id]: { key: "SHED-53", href: "#SHED-53" } };
	const noop = () => {};
</script>

{#snippet list(pinning = false)}
	<ProtoComments {notes} t={4500} round={3} enabled focused={notes[1]?.thread.id ?? null} drafts={{ "new:time": "" }} picked={view === "comments" ? [notes[2]!.thread.id, notes[3]!.thread.id] : []} {made} {pinning} />
{/snippet}

{#if view === "present" || view === "pin"}
	<div class="present">
		<Present
			title="Onboarding"
			round={3}
			{screen}
			{media}
			t={4500}
			{duration}
			paused
			{markers}
			{pins}
			focused={pins[0]?.thread.id ?? null}
			pinning={view === "pin"}
			pending={view === "pin" ? { frameId: "welcome", x: 0.5, y: 0.7, at: 4.5 } : null}
			pinDraft={view === "pin" ? "Room for a second line here?" : ""}
			inline
			onexit={noop}
		>
			{#snippet side()}{@render list(view === "pin")}{/snippet}
		</Present>
	</div>
{:else if view === "comments"}
	<div class="frame narrow p-card">{@render list()}</div>
{:else if view === "rounds" || view === "changes"}
	<div class="frame narrow p-card">
		<ProtoRounds view={view === "changes" ? "changes" : "rounds"} rounds={roundRows(manifest, threads)} current={3} said={R3.changes ?? null} screens={screenChanges(R2, R3)} />
	</div>
{:else}
	<div class="frame narrow">
		<ProtoAgentPanel round={3} open={notes.length} prompt="" started={view === "agent" ? started : null} itemHref={(k) => `#${k}`} />
	</div>
{/if}

<style>
	.present {
		height: 580px;
		display: flex;
	}
	.present > :global(*) {
		flex: 1;
	}
	.frame {
		margin: 16px;
	}
	.narrow {
		max-width: 380px;
		padding: 12px;
	}
</style>
