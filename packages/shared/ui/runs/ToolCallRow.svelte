<script lang="ts" module>
	export type ToolCallKind = "read" | "edit" | "run" | "search" | "fetch" | "agent" | "other";
	export type ToolCallStatus = "done" | "failed" | "running";
</script>

<script lang="ts">
	// One tool call of an agent run (Pane `.p-tool`, W11): its kind as an icon and a short name (read, edit, bash,
	// fetch), what it acted on, and how it went: `+x −y` for an edit, ok or failed otherwise.
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		kind: ToolCallKind;
		/** What it acted on: a path, a command, a URL. */
		arg: string;
		status?: ToolCallStatus;
		/** Lines an edit added and removed. */
		added?: number | null;
		removed?: number | null;
		/** A result word instead of ok/failed ("212 lines"). */
		result?: string;
		onclick?: () => void;
		class?: string;
	}

	let { kind, arg, status = "done", added = null, removed = null, result, onclick, class: klass = "" }: Props = $props();

	const ICON: Record<ToolCallKind, IconName> = { read: "file-text", edit: "pencil", run: "terminal", search: "search", fetch: "globe", agent: "bot", other: "circle-dot" };
	const NAME: Record<ToolCallKind, string> = { read: "read", edit: "edit", run: "bash", search: "search", fetch: "fetch", agent: "agent", other: "tool" };
	// A file's name stays in sight: its folders are what a narrow row cuts.
	const split = $derived(kind === "read" || kind === "edit" ? arg.lastIndexOf("/") + 1 : 0);
	const counts = $derived(added != null || removed != null ? `+${added ?? 0} −${removed ?? 0}` : null);
	const res = $derived(status === "running" ? null : (result ?? (status === "failed" ? "failed" : counts ? null : "ok")));
</script>

<svelte:element this={onclick ? "button" : "div"} type={onclick ? "button" : undefined} {onclick} class={cx("p-tool", "y-tool", klass)} data-tool={kind}>
	<Icon name={status === "running" ? "loader-circle" : ICON[kind]} class={cx("p-i", status === "running" && "spin")} />
	<span class="p-tool-name">{NAME[kind]}</span>
	{#if split > 0}<span class="p-tool-arg y-path" title={arg}><span class="y-dir">{arg.slice(0, split)}</span><span class="y-file">{arg.slice(split)}</span></span>
	{:else}<span class="p-tool-arg" title={arg}>{arg}</span>{/if}
	{#if counts}<span class="p-tool-res"><span class="y-add">+{added ?? 0}</span> <span class="y-del">−{removed ?? 0}</span></span>{/if}
	{#if res}<span class={cx("p-tool-res", status === "failed" ? "err" : "ok")}>{res}</span>{/if}
</svelte:element>

<style>
	.y-tool {
		width: 100%;
		border: 0;
		text-align: left;
		cursor: default;
	}
	.y-path {
		display: flex;
	}
	.y-dir,
	.y-file {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: pre;
	}
	.y-dir {
		flex: 0 1 auto;
		min-width: 0;
	}
	.y-file {
		flex: none;
		max-width: 100%;
	}
	button.y-tool {
		cursor: pointer;
	}
	.y-add {
		color: var(--success-text);
	}
	.y-del {
		color: var(--danger-text);
	}
</style>
