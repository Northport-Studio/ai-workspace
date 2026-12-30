<script lang="ts">
	import { BulkBar, EMPTY_SELECTION, GroupHead, List, Row, selectionClick, type BulkAction, type IconName, type RowTint, type Selection } from "@yard/shared/ui";

	let { multi = true, lined = false, focused = false, checks = false, groups = true }: { multi?: boolean; lined?: boolean; focused?: boolean; checks?: boolean; groups?: boolean } = $props();

	const rows: { id: string; title: string; sub: string; meta: string; icon: IconName; tint: RowTint; group: string }[] = [
		{ id: "i1", title: "Login loops after token refresh", sub: "YARD-212 · Mira", meta: "2h", icon: "circle-dot", tint: "issue", group: "Today" },
		{ id: "d1", title: "Release notes 0.9", sub: "Doc · edited by Sam", meta: "4h", icon: "file-text", tint: "doc", group: "Today" },
		{ id: "f1", title: "runner.config.ts", sub: "apps/runner", meta: "3 KB", icon: "file", tint: "file", group: "Yesterday" },
		{ id: "i2", title: "Board drag drops on the wrong lane", sub: "YARD-208 · Ola", meta: "1d", icon: "circle-dot", tint: "issue", group: "Yesterday" },
	];
	const order = rows.map((r) => r.id);
	const actions: BulkAction[] = [
		{ id: "archive", label: "Archive", icon: "archive" },
		{ id: "label", label: "Label", icon: "tag" },
		{ id: "delete", label: "Delete", icon: "trash-2", danger: true },
	];

	// ui-state: the story's own selection, so arrows, Shift+arrows, Mod+A and clicks can be tried on the canvas.
	let selection = $state<Selection>({ ids: ["d1"], anchor: "d1", cursor: "d1" });
	const has = (id: string) => selection.ids.includes(id);
	function press(id: string, e: MouseEvent) {
		selection = selectionClick(selection, id, { shift: e.shiftKey, mod: e.metaKey || e.ctrlKey }, order, multi);
	}
	function check(id: string) {
		selection = selectionClick(selection, id, { mod: true }, order, true);
	}
</script>

<div class="flex w-full flex-col gap-3">
	<List label="Recent" {multi} {lined} {order} {selection} onselectionchange={(s) => (selection = s)} {focused}>
		{#each rows as r, i (r.id)}
			{#if groups && r.group !== rows[i - 1]?.group}
				<GroupHead label={r.group} count={rows.filter((x) => x.group === r.group).length} />
			{/if}
			<Row id={r.id} title={r.title} sub={r.sub} meta={r.meta} icon={r.icon} tint={r.tint} selected={has(r.id)} checked={checks ? has(r.id) : undefined} onpress={(e) => press(r.id, e)} oncheck={() => check(r.id)} />
		{/each}
	</List>
	<BulkBar placement="inline" count={multi ? selection.ids.length : 0} {actions} onaction={() => (selection = EMPTY_SELECTION)} onclear={() => (selection = EMPTY_SELECTION)} />
</div>
