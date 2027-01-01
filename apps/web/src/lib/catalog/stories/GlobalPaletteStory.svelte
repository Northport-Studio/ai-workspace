<script lang="ts">
	/* The global palette (F40) in each of its modes, fed made-up projects and search hits. */
	import { untrack } from "svelte";
	import type { ObjectSearchHit, Project } from "@yard/shared/contract";
	import PaletteHost from "#lib/commands/PaletteHost.svelte";
	import ShortcutsSheet from "#lib/commands/ShortcutsSheet.svelte";
	import { DEFAULT_COMMANDS } from "#lib/commands/defaults.ts";
	import { GlobalPalette, type PaletteMode } from "#lib/commands/palette.svelte.ts";
	import { CommandRegistry } from "#lib/commands/registry.svelte.ts";

	let p: { kind?: string; mode?: string; query?: string } = $props();

	const project = (key: string, name: string): Project => ({ id: `prj_${key}`, orgId: "org_1", slug: key.toLowerCase(), name, key, colour: "blue" as Project["colour"], itemSeq: 0, migrationState: "live", createdAt: "" });
	const hit = (id: string, kind: string, title: string, extra: Partial<ObjectSearchHit> = {}): ObjectSearchHit => ({ id, kind, refId: id, projectId: "prj_SHED", projectKey: "SHED", title, path: null, key: null, updatedAt: "2026-12-29T10:00:00Z", ...extra });
	const HITS: ObjectSearchHit[] = [
		hit("obj_1", "item", "Fix the shed door hinge", { key: "SHED-41" }),
		hit("obj_2", "doc", "Shed build plan"),
		hit("obj_3", "item", "Order cedar boards", { key: "SHED-12" }),
		hit("obj_4", "person", "Alex Moreno", { projectId: null, projectKey: null }),
		hit("obj_5", "agent", "Reviewer", { projectId: null, projectKey: null }),
		hit("obj_6", "file", "door-hinge.md", { path: "docs/door-hinge.md" }),
		hit("obj_7", "file", "budget.csv", { path: "plans/budget.csv" }),
		hit("obj_8", "file", "README.md", { path: "README.md" }),
	];
	const KINDS: Record<string, string[]> = { file: ["file"], item: ["item"], "person,agent": ["person", "agent"] };

	const registry = new CommandRegistry({ defaults: DEFAULT_COMMANDS, mac: true });
	for (const c of DEFAULT_COMMANDS) if (c.when !== "desktop") registry.provide(c.id, () => {});
	registry.enter("org");
	registry.enter("project");

	const palette = new GlobalPalette({
		registry,
		search: async (_org, q, { kinds }) => {
			const want = kinds ? KINDS[kinds] : null;
			const n = q.toLowerCase();
			return HITS.filter((h) => (!want || want.includes(h.kind)) && (h.title ?? "").toLowerCase().includes(n));
		},
		projects: async () => [project("SHED", "Garden shed"), project("MOON", "Moon base"), project("WEB", "Website")],
		goto: () => {},
		storage: null,
		debounce: 0,
	});
	palette.context = { org: "acme", project: "SHED", path: "/acme/SHED/items" };

	$effect(() => {
		const mode = (p.mode ?? "search") as PaletteMode;
		const query = p.query ?? "";
		untrack(() => palette.show(mode, query));
	});
</script>

{#if p.kind === "ShortcutsSheet"}
	<ShortcutsSheet inline groups={registry.listing} />
{:else}
	<div class="w-[640px] max-w-full">
		<PaletteHost {palette} inline />
	</div>
{/if}
