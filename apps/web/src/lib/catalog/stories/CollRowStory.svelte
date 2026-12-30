<script lang="ts">
	import { List, Row, type IconName, type RowTint } from "@yard/shared/ui";

	let {
		title = "Login loops after token refresh",
		sub = "YARD-212 · Mira",
		meta = "2h",
		icon = "circle-dot",
		tint = "issue",
		selected = false,
		focused = false,
		checks = false,
		unread = false,
		danger = false,
		disabled = false,
		hover = false,
	}: { title?: string; sub?: string; meta?: string; icon?: IconName; tint?: RowTint; selected?: boolean; focused?: boolean; checks?: boolean; unread?: boolean; danger?: boolean; disabled?: boolean; hover?: boolean } = $props();
</script>

<List label="One row" {focused}>
	<Row id="r1" {title} sub={sub || undefined} meta={meta || undefined} {icon} {tint} {selected} checked={checks ? selected : undefined} {unread} {danger} {disabled} show={hover ? "hover" : undefined} />
	<Row id="r2" title="Release notes 0.9" sub={sub ? "Doc · edited by Sam" : undefined} meta={meta ? "4h" : undefined} icon="file-text" tint="doc" checked={checks ? false : undefined} />
</List>
