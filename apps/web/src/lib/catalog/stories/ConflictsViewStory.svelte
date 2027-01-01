<script lang="ts">
	import type { FileConflict } from "#lib/conflicts/conflicts.svelte.ts";
	import ConflictsView from "#lib/files/ConflictsView.svelte";
	import { conflictRows } from "#lib/files/landing.ts";

	let { state = "filled" }: { state?: string } = $props();

	const now = Date.parse("2026-12-30T12:00:00Z");
	const iso = (min: number) => new Date(now - min * 60_000).toISOString();
	const c = (id: string, path: string, min: number, over: Partial<FileConflict> = {}): FileConflict =>
		({
			id,
			workspaceId: "ws1",
			container: "main",
			path,
			title: "",
			kind: "text",
			source: "save",
			ours: { kind: "person", name: "Henrik" },
			theirs: { kind: "agent", name: "fix-login" },
			status: "open",
			createdAt: iso(min),
			...over,
		}) as FileConflict;
	const LIST: FileConflict[] = [
		c("cf1", "src/auth/login.ts", 8),
		c("cf2", "launch-plan.ydoc/index.md", 95, { title: "Launch plan", source: "sync", theirs: { kind: "disk", name: "studio-mac" } }),
		c("cf3", "assets/hero.png", 60 * 26, { kind: "image", source: "transfer", ours: { kind: "person", name: "Ana" }, theirs: { kind: "person", name: "Henrik" } }),
		c("cf4", "README.md", 60 * 30, { status: "resolved" as FileConflict["status"] }),
	];
	const rows = $derived(state === "filled" ? conflictRows(LIST) : []);
</script>

<ConflictsView {rows} href={(id) => `#~conflicts?id=${id}`} loading={state === "loading"} error={state === "error" ? "The runner did not answer" : null} {now} />
