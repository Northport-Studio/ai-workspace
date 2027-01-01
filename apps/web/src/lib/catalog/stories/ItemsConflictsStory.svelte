<script lang="ts">
	import type { FileConflict } from "#lib/conflicts/conflicts.svelte.ts";
	import ConflictsView from "#lib/items/views/ConflictsView.svelte";
	import { itemConflicts } from "#lib/items/views/conflicts.ts";

	let { state = "filled", titled = false, phone = false }: { state?: string; titled?: boolean; phone?: boolean } = $props();

	const now = Date.parse("2026-12-30T12:00:00Z");
	const iso = (min: number) => new Date(now - min * 60_000).toISOString();
	const c = (id: string, workspaceId: string, container: string | null, path: string, min: number, over: Partial<FileConflict> = {}): FileConflict =>
		({
			id,
			workspaceId,
			container,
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
	const projects = [
		{ id: "p1", key: "WEB", name: "Web app" },
		{ id: "p2", key: "API", name: "API" },
	];
	const conflicts = {
		p1: [
			c("cf1", "p1", "fix-login", "src/auth/login.ts", 8),
			c("cf2", "p1", "fix-login", "src/auth/session.ts", 40, { source: "sync-back" }),
			c("cf3", "p1", null, "launch-plan.ydoc/index.md", 95, { title: "Launch plan", source: "sync", theirs: { kind: "disk", name: "studio-mac" } }),
		],
		p2: [c("cf4", "p2", "rate-limits", "assets/limits-chart.png", 60 * 26, { kind: "image", source: "transfer", ours: { kind: "person", name: "Ana" }, theirs: { kind: "person", name: "Henrik" } })],
	};
	const containers = {
		p1: [{ id: "ctr_1", slug: "fix-login", title: "Fix the login redirect loop" }],
		p2: [{ id: "ctr_2", slug: "rate-limits", title: "Rate limits per org" }],
	};
	const rows = $derived(state === "filled" ? itemConflicts({ org: "acme", projects: titled ? projects : projects.slice(0, 1), conflicts, containers }) : []);
</script>

<ConflictsView {rows} {titled} {phone} loading={state === "loading"} error={state === "error" ? "The runner did not answer" : null} {now} />
