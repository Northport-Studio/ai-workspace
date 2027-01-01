<script lang="ts">
	import { Alert, Badge, Button, ConfirmDelete, Count, Progress, StatusDot, Toast, ToastHost, type AlertTone, type BadgeTone, type DotTone, type ToastTone } from "@yard/shared/ui";

	type Kind = "dot" | "badge" | "count" | "alert" | "progress" | "toast" | "host" | "confirm";

	let {
		kind = "badge",
		text = "Draft",
		tone = "",
		solid = false,
		pulse = false,
		value = 40,
		indeterminate = false,
		withAction = true,
		bar = false,
		busy = false,
	}: { kind?: Kind; text?: string; tone?: string; solid?: boolean; pulse?: boolean; value?: number; indeterminate?: boolean; withAction?: boolean; bar?: boolean; busy?: boolean } = $props();

	// ui-state: the story's toast list; Dismiss takes one off, the button adds one back.
	let toasts = $state([
		{ id: "a", title: "Report.pdf moved to Archive.", tone: "success" as ToastTone, action: { label: "Undo", keys: "⌘Z" } },
		{ id: "b", title: "Could not reach the runner.", tone: "danger" as ToastTone },
	]);
	// ui-state: whether the story's delete confirmation is open.
	let confirming = $state(false);
	let next = 0;
</script>

{#snippet restart()}<Button size="sm">Restart now</Button>{/snippet}

{#if kind === "dot"}
	<div style="display:flex;gap:16px;align-items:center">
		{#each ["neutral", "ok", "warn", "danger", "info", "accent", "idle"] as t (t)}
			<span style="display:inline-flex;gap:6px;align-items:center"><StatusDot tone={(tone || t) as DotTone} {pulse} label={t} /> <span class="p-label">{tone || t}</span></span>
		{/each}
	</div>
{:else if kind === "badge"}
	<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
		{#each ["neutral", "accent", "success", "warning", "danger", "info", "outline"] as t (t)}
			<Badge tone={(tone || t) as BadgeTone} {solid}>{text}</Badge>
		{/each}
	</div>
{:else if kind === "count"}
	<div style="display:flex;gap:12px;align-items:center">
		<Count {value} />
		<Count {value} tone="muted" />
		<Count {value} tone="danger" />
	</div>
{:else if kind === "alert"}
	<div style="display:flex;flex-direction:column;gap:8px">
		{#each (tone ? [tone] : ["info", "success", "warning", "danger"]) as t (t)}
			<Alert tone={t as AlertTone} title={text} {bar} action={withAction ? restart : undefined}>
				The runner restarts in 2 minutes; work in progress is kept.
			</Alert>
		{/each}
	</div>
{:else if kind === "progress"}
	<div style="display:flex;flex-direction:column;gap:12px;width:320px;max-width:100%">
		{#each ["accent", "success", "warning", "danger"] as t (t)}
			<Progress value={indeterminate ? undefined : value} tone={t as "accent"} label="Uploading" />
		{/each}
		<Progress value={indeterminate ? undefined : value} large label="Uploading, large" />
	</div>
{:else if kind === "toast"}
	<div style="display:flex;flex-direction:column;gap:8px;align-items:flex-start">
		{#each (tone ? [tone] : ["neutral", "success", "warning", "danger", "info"]) as t (t)}
			<Toast tone={t as ToastTone} title={text} action={withAction ? { label: "Undo", keys: "⌘Z", onpress: () => {} } : undefined} ondismiss={() => {}} />
		{/each}
	</div>
{:else if kind === "host"}
	<div style="display:flex;flex-direction:column;gap:12px;align-items:flex-start">
		<Button size="sm" onclick={() => (toasts = [...toasts, { id: `n${next++}`, title: "Saved.", tone: "success", action: { label: "Undo", keys: "⌘Z" } }])}>Add a toast</Button>
		<ToastHost placement="static" {toasts} ondismiss={(id) => (toasts = toasts.filter((t) => t.id !== id))} />
	</div>
{:else}
	<Button variant="danger" icon="trash-2" onclick={() => (confirming = true)}>Delete report.pdf</Button>
	<ConfirmDelete open={confirming} name="report.pdf" {busy} onconfirm={() => (confirming = false)} oncancel={() => (confirming = false)} />
{/if}
