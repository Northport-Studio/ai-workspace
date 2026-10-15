<script lang="ts">
	import type { ReviewGroup } from "@yard/shared/contract";
	import { BeforeDeployCard, ChangeDetailPanel, EverythingElse, ReadFirstList, ReviewHeadline, ReviewKind, ReviewLedger, ReviewMeaning, StructureDiff, WhatChangedCard, type StructureMode } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";
	import { demoDigest, demoExplanations } from "../review-demo.ts";

	const changes = demoDigest.changes;
	const readFirst = changes.filter((c) => c.group === "readFirst").slice(0, 4);
	const resolve = changes.find((c) => c.kind.startsWith("Extracted"))!;
	const snapshot = changes.find((c) => c.meaning?.type === "snapshot")!;
	const lockfile = changes.find((c) => c.meaning?.type === "lockfile")!;
	const renames = changes.find((c) => c.meaning?.type === "renames")!;

	let reads = $state<Record<string, string>>({ [resolve.id]: "2026-10-14T10:00:00Z" });
	let open = $state<string | null>(resolve.id);
	let mode = $state<StructureMode>("structure");
	let groups = $state<ReviewGroup[]>(["folded"]);
	let openFold = $state<string | null>(snapshot.id);
	let selected = $state<string | null>(resolve.id);
	let view = $state<"meaning" | "lines">("meaning");
	let copied = $state(false);
	const read = (id: string, value: boolean) => {
		const next = { ...reads };
		if (value) next[id] = new Date().toISOString();
		else delete next[id];
		reads = next;
	};
</script>










