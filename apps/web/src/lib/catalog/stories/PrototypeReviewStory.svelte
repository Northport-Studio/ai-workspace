<script lang="ts">
	/*
	 * Fixtures for a prototype's review (A46, A47): the round's comments, its rounds with what each changed, and
	 * Refine / Implement with the item they made.
	 */
	import type { CommentThread, PrototypeAgentResult } from "@yard/shared/contract";
	import { PROTO_SCHEMA, type ProtoRound, type PrototypeManifestV2 } from "@yard/shared/objects";
	import ProtoAgentPanel from "#lib/prototypes/ProtoAgentPanel.svelte";
	import ProtoComments from "#lib/prototypes/ProtoComments.svelte";
	import ProtoRounds from "#lib/prototypes/ProtoRounds.svelte";
	import { notesOf, roundRows, screenChanges } from "#lib/prototypes/proto-review.svelte.ts";

	let { view = "comments" }: { view?: string } = $props();

	const screens = (n: number) => [
		{ id: "welcome", kind: "image" as const, src: `r${n}/welcome.png`, name: "Welcome", startMs: 0, durationMs: 5000 },
		{ id: "account", kind: "image" as const, src: `r${n}/account.png`, name: "Make an account", startMs: 5000, durationMs: 5000 },
		...(n === 3 ? [{ id: "team", kind: "image" as const, src: "r3/team.png", name: "Invite the team", startMs: 10_000, durationMs: 5000 }] : [{ id: "tour", kind: "image" as const, src: "r2/tour.png", name: "Tour", startMs: 10_000, durationMs: 5000 }]),
	];
	const R2: ProtoRound = { round: 2, createdAt: "2026-12-28T10:00:00Z", tracks: [{ id: "screen", kind: "screen", clips: screens(2) }] };
	const R3: ProtoRound = {
		round: 3,
		createdAt: "2026-12-30T09:00:00Z",
		changes: {
			changed: [
				{ what: "The sign-up button is bigger and first", why: "Two comments said it was hard to find", screens: ["welcome"] },
				{ what: "Invite the team replaces the tour", why: "Asked for in round 2" },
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
		thread({ kind: "frame", frameId: "welcome", x: 0.22, y: 0.52, round: 3 }, "Make this the only button on the screen."),
		thread({ kind: "frame", frameId: "account", x: 0.1, y: 0.2, w: 0.4, h: 0.3, round: 3 }, "These two fields could be one.", "Lee Moss"),
		thread({ kind: "frame", frameId: "team", round: 3 }, "Can we skip inviting the team for now?", "Sam Ito"),
		thread({ kind: "frame", frameId: "tour", round: 2 }, "The tour is too long."),
	];
	const notes = notesOf(threads, R3);

	const started: { kind: "refine"; result: PrototypeAgentResult } = { kind: "refine", result: { item: { itemId: "itm_1", key: "SHED-52", title: "Refine Onboarding (from round 3)", work: null, notStarted: null }, round: 3, comments: 3 } };
	const made = { [notes[1]!.thread.id]: { key: "SHED-53", href: "#SHED-53" } };
</script>

<div class="p-card side">
	{#if view === "comments"}
		<ProtoComments {notes} screen="Welcome" focused={notes[0]?.thread.id ?? null} drafts={{}} {made} resolvedCount={2} />
	{:else if view === "rounds"}
		<ProtoRounds rounds={roundRows(manifest, threads)} current={3} said={R3.changes ?? null} screens={screenChanges(R2, R3)} />
	{:else}
		<ProtoAgentPanel round={3} open={notes.length} prompt="" started={view === "agent" ? started : null} itemHref={(k) => `#${k}`} />
	{/if}
</div>

<style>
	.side {
		display: flex;
		flex-direction: column;
		width: 320px;
		margin: 16px;
		overflow: hidden;
	}
</style>
