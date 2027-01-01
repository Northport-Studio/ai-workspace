<script lang="ts">
	/*
	 * Overview: on the left what the mod does (its pipelines in short), its problems and its history, where an earlier
	 * version can be put back; on the right the changes to review, each as a line diff, and what can be changed by hand.
	 */
	import { Badge, Button, Status } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import ModDeps from "../ModDeps.svelte";
	import DraftReview from "./DraftReview.svelte";
	import Pane from "./Pane.svelte";
	import { when, type ModTab } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";
	import "./mod-page.css";

	interface Props {
		model: ModPageState;
		editHref: string;
		/** The Mods list: where another mod's page is (`${modsHref}/<id>`). */
		modsHref: string;
		ontab: (tab: ModTab) => void;
	}
	let { model, editHref, modsHref, ontab }: Props = $props();
	const mod = $derived(model.mod!);
	const open = $derived(model.openDrafts);
	const decided = $derived(model.decidedDrafts);
	const pipelines = $derived(model.pipelines);
</script>

<div class="mod-cols even">
	<div class="mod-col">
		{#if mod.problems.length}
			<Status variant="banner" tone="danger" label="This mod has problems, so it stays off until they are fixed.">
				<ul class="problems">{#each mod.problems as p (p.path + p.message)}<li><code>{p.path}</code>: {p.message}</li>{/each}</ul>
			</Status>
		{/if}
		<Pane title="What it does" note={plural(pipelines.length, "pipeline")}>
			{#if !pipelines.length}<p class="mod-p dim">No actions or systems: it adds kinds, views or rules only.</p>{/if}
			<ul class="mod-lines">
				{#each pipelines as p (p.key)}
					<li>
						<b>{p.label}</b>
						<span class="dim">{p.kind} · {plural(p.steps.length, "step")}</span>
						{#if p.write}<Badge tone="warning">Asks first</Badge>{/if}
						<span class="end">{p.triggers.slice(0, 2).join(" · ")}</span>
					</li>
				{/each}
			</ul>
			{#if pipelines.length}<Button size="sm" variant="ghost" class="mod-fit" onclick={() => ontab("how")}>See how it runs</Button>{/if}
		</Pane>
		<Pane title="Other mods" note={mod.neededBy?.some((m) => m.on) ? "turning it off asks first" : undefined}>
			<ModDeps name={mod.name} needs={mod.needsMods ?? []} neededBy={mod.neededBy ?? []} href={(id) => `${modsHref}/${id}`} />
		</Pane>
		<Pane title="What you can edit by hand">
			<ul class="mod-lines">
				<li><Status variant="icon" tone="ok" label="Yes" />Rules, settings, setup steps<span class="end">in the editor</span></li>
				<li><Status variant="icon" tone="ok" label="Yes" />Steps and code<span class="end">in the editor, as a draft</span></li>
				<li><Status variant="icon" tone="neutral" label="No" /><span class="dim">Key values</span><span class="end">Set up · never in the files</span></li>
			</ul>
		</Pane>
		{#if mod.history.length}
			<Pane title="History" note={plural(mod.history.length, "version")} data-mod-history="">
				<ul class="mod-lines">
					{#each mod.history as h (h.rev)}
						<li>
							<b>rev {h.rev}</b><span class="p-ell history-msg">{h.message}</span><span class="dim">{when(h.createdAt)}</span>
							{#if mod.canEdit && h.rev !== mod.rev}<Button size="xs" variant="ghost" loading={model.busy === `rev:${h.rev}`} onclick={() => void model.restore(h.rev)}>Put back</Button>{/if}
						</li>
					{/each}
				</ul>
			</Pane>
		{/if}
	</div>
	<div class="mod-col" data-mod-drafts>
		<Pane title="Change to review" note={open.length ? `${open.length} not applied` : "none waiting"}>
			{#if !open.length}<p class="mod-p dim">No drafts waiting. Changes, also an agent's (<code>yard mod draft</code>), arrive here first.</p>{/if}
			{#each open as draft, i (draft.id)}
				{#if i}<hr class="p-sep" />{/if}
				<DraftReview
					{draft}
					canEdit={mod.canEdit}
					busy={model.busy}
					refining={model.refining === draft.id}
					note={model.note}
					{editHref}
					onnote={(v) => (model.note = v)}
					onrefine={(on) => (model.refining = on ? draft.id : null)}
					ondecide={(decision, feedback) => void model.decide(draft, decision, feedback)}
				/>
			{/each}
		</Pane>
		{#if decided.length}
			<Pane title="Decided changes">
				<ul class="mod-lines">
					{#each decided as d (d.id)}<li><Badge tone={d.status === "approved" ? "success" : "neutral"}>{d.status === "approved" ? "Approved" : "Rejected"}</Badge><span class="p-ell history-msg">{d.summary}</span><span class="dim">{d.decidedAt ? when(d.decidedAt) : ""}</span></li>{/each}
				</ul>
			</Pane>
		{/if}
	</div>
</div>

<style>
	.problems {
		margin: 0;
		padding-left: var(--s4);
	}
	.history-msg {
		flex: 1;
		min-width: 0;
	}
</style>
