<script lang="ts">
	/*
	 * One run (A66; A77's address): `/[org]/[scope]/automations/[automation]/runs/[run]` shows the run's outcome and
	 * steps, follows it while it is live, and offers Stop and Approve; then "Change this automation" (Claude edits its
	 * flow, `POST /v1/projects/{project}/automations/draft`), Share in the project's channel and Run again. Its ⋯ menu
	 * (a sheet on a phone): Ask about this run, Open the flow, Show in Files, Link to an issue, Mute, Pause schedule.
	 * `?from=inbox` (a notification) makes its back link the Inbox's. One column, so a phone reads it as it is.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, IconButton, Icon, Menu, MenuItem, PageShell } from "@yard/shared/ui";
	import { askContext } from "#lib/ask/ask-context.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { AutomationDraftState } from "#lib/automations/draft.svelte.ts";
	import RunDetail from "#lib/automations/RunDetail.svelte";
	import { RunDetailState } from "#lib/automations/run-detail.svelte.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { sectionHref } from "#lib/settings/registry.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { untrack } from "svelte";

	const automation = $derived(page.params.automation ?? "");
	const runId = $derived(page.params.run ?? "");
	const org = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const from = $derived(page.url.searchParams.get("from"));
	const back = $derived(from === "inbox" ? { href: scope === "all" ? `/${org}/inbox` : `/${org}/inbox?project=${encodeURIComponent(scope)}`, label: "Inbox" } : { href: `/${org}/${scope}/automations?automation=${encodeURIComponent(automation)}`, label: "Automations" });
	const notify = (text: string, tone: "default" | "error" = "default") => toasts.show(text, tone);
	const detail = new RunDetailState({ notify });
	const draft = new AutomationDraftState(() => ({ project: detail.project }), { notify });
	const panel = getPanelState();
	// ui-state: the open ⋯ menu's button
	let menu = $state<HTMLElement | null>(null);

	$effect(() => {
		if (automation && runId) void detail.load(automation, runId);
	});
	$effect(() => () => detail.destroy());

	const a = $derived(detail.automation);
	const editHref = $derived(a ? `/${org}/${scope}/automations/${a.id}/edit` : null);
	const link = $derived(`${page.url.origin}${page.url.pathname}`);
	const hasAgent = $derived(!!a?.steps.some((s) => s.type === "agent"));
	const bundlePath = $derived(a?.path ?? (a ? `.yard/automations/${a.slug}.flow` : null));
	const subtitle = $derived(detail.run ? `${detail.run.test ? "Test run" : "Run"} · ${new Date(detail.run.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "");

	// Ask looks at this run.
	$effect(() => {
		const chips = a && detail.run ? [{ ref: `automation-run:${detail.run.id}`, label: `${a.title} · run`, icon: "workflow" as const }] : [];
		return untrack(() => askContext.set("automations.run", chips));
	});

	function ask(text = "") {
		if (panel) panel.askAbout(text);
		else commands.run("ask");
	}
	function askAbout() {
		const r = detail.run;
		const what = r && (r.status === "failed" || r.status === "error") ? "why it failed" : r?.steps.some((s) => s.status === "skipped") ? "the skipped steps" : "this run";
		ask(`About ${what} of ${a?.title ?? "this automation"}: `);
	}
	async function linkIssue() {
		await copyText(link);
		ask(`Make an issue for this run of ${a?.title ?? "the automation"} (${link}): `);
		toasts.show("The run's link is copied");
	}
	async function runAgain() {
		const made = await detail.runAgain();
		if (made) await goto(`/${org}/${scope}/automations/${automation}/runs/${made.id}`, { replace: false, reset: false } as never);
	}
	pageChrome("automation-run", () => ({ title: a?.title ? `${a.title} · Run` : null }));
</script>

<svelte:head><title>{a?.title ?? "Automation"} · Run · Yard</title></svelte:head>

<PageShell title={a?.title ?? "Run"}>
	{#snippet lead()}
		<a class="p-back back" class:shelled={from !== "inbox"} href={back.href} data-run-back><Icon name="chevron-left" size="sm" />{back.label}</a>
	{/snippet}
	{#snippet actions()}
		{#if subtitle}<span class="p-c3 p-sm sub">{subtitle}</span>{/if}
		{#if editHref}<Button size="sm" variant="ghost" icon="pencil" href={editHref}>Edit</Button>{/if}
		<IconButton label="Ask about this run" shortcut="⌘J" onclick={askAbout} data-run-ask><Icon name="message-circle-question" size="sm" /></IconButton>
		<IconButton label="Run actions" haspopup="menu" expanded={menu !== null} onclick={(e) => (menu = e.currentTarget as HTMLElement)} data-run-more><Icon name="ellipsis" size="sm" /></IconButton>
	{/snippet}
	<RunDetail
		run={detail.run}
		title={a?.title ?? null}
		steps={detail.steps}
		elapsed={detail.elapsed}
		loading={detail.loading}
		error={detail.error}
		busy={detail.busy}
		live={detail.live}
		canResume={detail.canResume}
		now={detail.now}
		from={from === "inbox" && detail.run ? `From a notification · ${new Date(detail.run.startedAt).toLocaleTimeString(undefined, { timeStyle: "short" })}` : null}
		flow={a && editHref ? { name: a.slug, href: editHref } : null}
		agent={hasAgent ? "Claude" : null}
		project={scope === "all" ? "Org" : scope}
		path={bundlePath}
		channel={detail.channel?.name ?? null}
		onstop={() => void detail.stop()}
		onresume={() => void detail.resume()}
		onrunagain={a ? () => void runAgain() : null}
		onshare={detail.channel ? () => void detail.share(link) : null}
	>
		{#snippet change()}
			<Composer
				value={draft.prompt}
				oninput={(v) => draft.setPrompt(v)}
				onSubmit={() => void draft.draft(a?.id ?? null)}
				placeholder="Ask Claude to change this automation"
				submitLabel="Send"
				submitIcon="send-horizontal"
				busy={draft.busy}
				disabled={!detail.project || !a}
				sources={[]}
				model={null}
				compact
				rows={2}
				label="Change this automation"
			/>
		{/snippet}
	</RunDetail>
</PageShell>

{#if menu}
	<Menu anchor={menu} label="Run actions" placement="bottom-end" onclose={() => (menu = null)} data={{ "data-run-actions": "" }}>
		<MenuItem icon="bot" onselect={askAbout}>Ask Claude about this run</MenuItem>
		{#if editHref && a}<MenuItem icon="workflow" onselect={() => void goto(editHref)}>Open {a.slug}.flow</MenuItem>{/if}
		{#if bundlePath && scope !== "all"}<MenuItem icon="folder-tree" onselect={() => void goto(filesHref(org, scope, bundlePath))}>Show in Files</MenuItem>{/if}
		<MenuItem icon="link" onselect={() => void linkIssue()}>Link to an issue…</MenuItem>
		<MenuItem icon="bell-off" hint="Run notifications" onselect={() => void goto(sectionHref(org, { id: "notifications", level: "you" }))}>Mute this automation…</MenuItem>
		{#if a?.triggers?.length !== 0}<MenuItem icon="pause" disabled={a?.enabled === false || detail.busy === "pause"} hint={a?.enabled === false ? "Off" : undefined} onselect={() => void detail.pause()}>Pause schedule</MenuItem>{/if}
	</Menu>
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		color: var(--accent-text);
		text-decoration: none;
		margin-right: 4px;
	}
	.sub {
		white-space: nowrap;
	}
	@media (max-width: 640px) {
		/* The phone top bar already goes back to Automations. */
		.back.shelled {
			display: none;
		}
		.sub {
			display: none;
		}
	}
</style>
