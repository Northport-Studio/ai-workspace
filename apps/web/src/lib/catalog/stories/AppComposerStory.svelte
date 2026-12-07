<script lang="ts">
	import { tick } from "svelte";
	import { AgentMenu, Composer, type ComposerAttachment, type ComposerChip, type ComposerCommand } from "@yard/shared/ui";

	let {
		value = "",
		placeholder = "Ask about the workspace or the open project…",
		working = false,
		disabled = false,
		busy = "",
		editing = false,
		queuedCount = 0,
		attachmentCount = 0,
		usage = true,
		dictation = true,
		modelLabel = "Claude Opus, high",
		context = "none",
		failed = false,
		suggest = "none",
		offline = false,
		width = "panel",
		agentMenu = false,
	}: {
		value?: string;
		placeholder?: string;
		working?: boolean;
		disabled?: boolean;
		busy?: string;
		editing?: boolean;
		queuedCount?: number;
		attachmentCount?: number;
		usage?: boolean;
		dictation?: boolean;
		modelLabel?: string;
		/** Chips that say their size, and the budget bar: how full the model's context is. */
		context?: "none" | "ok" | "near" | "over";
		/** Only a picture and the attachment whose upload failed, with Retry. */
		failed?: boolean;
		/** What the box offers while typing: `/` commands or `@` files (the caret is put at the end of the text). */
		suggest?: "none" | "commands" | "mentions";
		offline?: boolean;
		/** The chat panel, a phone (390 less its gutters), or a wide page. */
		width?: "panel" | "phone" | "wide";
		/** The agent menu hanging from the model button (an action: overlays open from a button). */
		agentMenu?: boolean;
	} = $props();
	const WIDTH = { panel: 340, phone: 358, wide: 560 } as const;
	const USED = { none: 0, ok: 14_600, near: 172_000, over: 236_000 } as const;
	const chips = $derived<ComposerChip[]>(
		context === "none"
			? []
			: [
					{ id: "doc:doc_1", label: "Bulk select spec", size: { label: "3.2k", title: "About 3,200 tokens" } },
					{ id: "chart:ent_1", label: "Weekly signups", icon: "activity", kind: "Live ·", size: { label: context === "ok" ? "1.4k" : "158k", title: context === "ok" ? "About 1,400 tokens" : "About 158,000 tokens" } },
					{ id: "block:blk_1", label: "Launch plan", size: { label: "0", hidden: true, title: "Not given to the agent: you may not open it" } },
					{ id: "file:notes.md", label: "notes.md", size: { label: context === "over" ? "74k+" : "10k+", title: "Some files could not be read now" } },
				],
	);
	const budget = $derived(context === "none" ? null : { used: USED[context], limit: 200_000, partial: true });

	let draft = $state("");
	$effect(() => {
		draft = value;
	});
	let listening = $state(false);
	let sent = $state("None");
	const files = ["apps/web/src/users/BulkActionBar.tsx", "apps/web/src/assets/AssetGrid.tsx", "apps/web/src/assets/useAssetSelection.ts", "docs/bulk-select.md"];
	const commands: ComposerCommand[] = [
		{ name: "stop", summary: "Stop the agent's turn", run: () => {} },
		{ name: "model", summary: "Choose the agent and model", run: () => {} },
		{ name: "spec", args: "<what it should do>", summary: "Start a project from this", run: () => (sent = "spec") },
		{ name: "clear", summary: "Empty the message", run: () => (draft = "") },
	];
	const csv = "id,name,plan,seats\n1,Northwind,team,12\n2,Contoso,pro,4\n3,Fabrikam,team,30";
	// Pictures of the app itself stand in for what a person attaches; `missing.heic` cannot be drawn and falls back to a chip.
	const allAttachments: ComposerAttachment[] = [
		{ id: "a1", name: "bulk-select-sketch.png", kind: "image", size: 48_210, thumb: "/og.png" },
		{ id: "a2", name: "support-thread-export-2026-03.csv", kind: "text", size: 12_400, progress: 0.45, excerpt: csv },
		{ id: "a3", name: "uploading.png", kind: "image", size: 312_000, thumb: "/icon-192.png", progress: 0.3 },
		{ id: "a4", name: "too-large.jpg", kind: "image", size: 212_000_000, thumb: "/icon-512.png", error: "Too large: 212 MB, 50 MB max" },
		{ id: "a5", name: "walkthrough.mp4", kind: "video", size: 8_400_000, thumb: "/apple-touch-icon.png" },
		{ id: "a6", name: "notes.md", kind: "text", size: 2_100, excerpt: "# Bulk select\n\n- Shift-click selects a range\n- The bar shows the count" },
		{ id: "a7", name: "contract.pdf", kind: "pdf", size: 1_250_000 },
		{ id: "a8", name: "missing.heic", kind: "image", size: 2_800_000, thumb: "/missing.heic" },
	];
	const allQueued = [
		{ id: "s1", text: "Also keep Undo working after a bulk delete", steering: true },
		{ id: "s2", text: "Add a test for selecting across pages", editing: true },
		{ id: "s3", text: "Hannah: Check the empty state too", removable: false, steerable: false },
	];
	const attachments = $derived(failed ? [allAttachments[0]!, allAttachments[3]!] : allAttachments.slice(0, attachmentCount));
	const queued = $derived(allQueued.slice(0, queuedCount).map((q) => (editing ? q : { ...q, editing: false })));

	// What `/` and `@` offer follows the caret: put it at the end, as if the text had just been typed.
	let field = $state<HTMLTextAreaElement | null>(null);
	$effect(() => {
		if (suggest === "none" || !field) return;
		const box = field;
		void draft;
		void tick().then(() => {
			box.setSelectionRange(box.value.length, box.value.length);
			box.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});
	});

	let root = $state<HTMLElement | null>(null);
	let menuAnchor = $state<HTMLElement | null>(null); // ui-state: the agent menu is open
	let agents = $state<string[]>(["claude"]); // ui-state: the agent picked in the menu
	$effect(() => {
		menuAnchor = agentMenu ? (root?.querySelector<HTMLElement>("[data-composer-model]") ?? null) : null;
	});
	const AGENTS = [
		{ id: "claude", label: "Claude Code", connected: true, models: [{ id: "opus", label: "Opus 5.5" }, { id: "sonnet", label: "Sonnet 5" }] },
		{ id: "codex", label: "Codex", connected: true, models: [{ id: "gpt", label: "GPT-6.1" }] },
		{ id: "cursor", label: "Cursor", connected: false, models: [{ id: "auto", label: "Auto" }] },
	];
</script>

<div bind:this={root} class="flex max-w-full flex-col gap-[8px] self-start rounded-panel bg-surface p-[12px]" style:width="{WIDTH[width]}px" style:padding-top={suggest === "commands" ? "180px" : suggest === "mentions" ? "110px" : undefined}>
	<Composer
		value={draft}
		{placeholder}
		{working}
		{disabled}
		busy={busy || undefined}
		{modelLabel}
		modelProvider="claude"
		modelOpen={!!menuAnchor}
		{offline}
		{chips}
		{budget}
		onremovechip={() => {}}
		{attachments}
		{queued}
		{editing}
		oninput={(v) => (draft = v)}
		onsend={() => ((sent = draft || "attachments"), (draft = ""))}
		onstop={() => {}}
		onattach={() => {}}
		onremoveattachment={() => {}}
		onretryattachment={() => {}}
		onpickmodel={(anchor) => (menuAnchor = menuAnchor ? null : anchor)}
		onfield={(box) => (field = box)}
		onremovequeued={() => {}}
		onclearqueued={() => {}}
		onsteerqueued={() => {}}
		oneditqueued={() => {}}
		oncanceledit={() => {}}
		onsteer={() => {}}
		onmention={() => {}}
		{commands}
		{files}
		dictation={dictation ? { listening, supported: true, ontoggle: () => (listening = !listening) } : undefined}
		usage={usage
			? {
					context: { label: "Context", detail: "620k of 1M, Opus 5.5", value: 62 },
					plan: { value: 68, name: "AI usage: 5h 41%, wk 68%", level: "ok" as const },
					subscriptions: [
						{ kind: "five_hour", label: "Claude, this 5 hours", detail: "Resets in 2 h 10 min", value: 41 },
						{ kind: "weekly", label: "Claude, this week", detail: "Resets on Monday", value: 68 },
					],
					totals: [{ label: "Total", value: "12k tokens, $0.31" }],
					observed: "As of just now",
					oncompact: () => {},
					onclear: () => {},
				}
			: undefined}
	/>
	<span class="min-w-0 truncate text-small text-fg-muted">Sent: {sent}</span>
</div>
{#if menuAnchor}
	<AgentMenu anchor={menuAnchor} agents={AGENTS} selected={agents} model="opus" efforts={["low", "medium", "high"]} effort="high" onpick={(id) => ((agents = [id]), (menuAnchor = null))} oneffort={() => {}} onconnect={() => {}} onclose={() => (menuAnchor = null)} />
{/if}
