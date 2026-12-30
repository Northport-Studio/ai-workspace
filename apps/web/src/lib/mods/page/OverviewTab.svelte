<script lang="ts">
	/*
	 * Overview: on the left what the mod does (its pipelines in short), its problems and its history, where an earlier
	 * version can be put back; on the right the changes to review, each as a line diff, and what can be changed by hand.
	 */
	import { Button, Status, Tag } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import ModDeps from "../ModDeps.svelte";
	import DraftReview from "./DraftReview.svelte";
	import Pane from "./Pane.svelte";
	import { when, type ModTab } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";

	interface Props {
		model: ModPageState;
		editHref: string;
		/** `/<org>/w/<workspace>/mods`: where another mod's page is. */
		modsHref: string;
		ontab: (tab: ModTab) => void;
	}
	let { model, editHref, modsHref, ontab }: Props = $props();
	const mod = $derived(model.mod!);
	const open = $derived(model.openDrafts);
	const decided = $derived(model.decidedDrafts);
	const pipelines = $derived(model.pipelines);
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
	<div class="flex min-w-0 flex-col gap-4">
		{#if mod.problems.length}
			<Status variant="banner" tone="danger" label="This mod has problems, so it stays off until they are fixed.">
				<ul class="m-0 pl-4">{#each mod.problems as p (p.path + p.message)}<li><code>{p.path}</code>: {p.message}</li>{/each}</ul>
			</Status>
		{/if}
		<Pane title="What it does" note={plural(pipelines.length, "pipeline")}>
			{#if !pipelines.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No actions or systems: it adds kinds, views or rules only.</p>{/if}
			<ul class="m-0 flex list-none flex-col p-0">
				{#each pipelines as p (p.key)}
					<li class="flex flex-wrap items-center gap-2 border-t border-line py-2 text-(length:--text-sm)/(--lh) first:border-t-0">
						<span class="font-semibold">{p.label}</span>
						<span class="text-(--text-2)">{p.kind} · {plural(p.steps.length, "step")}</span>
						{#if p.write}<Tag>Asks first</Tag>{/if}
						<span class="ml-auto truncate text-(--text-2)">{p.triggers.slice(0, 2).join(" · ")}</span>
					</li>
				{/each}
			</ul>
			{#if pipelines.length}<Button size="sm" variant="ghost" class="w-fit" onclick={() => ontab("how")}>See how it runs</Button>{/if}
		</Pane>
		<Pane title="Other mods" note={mod.neededBy?.some((m) => m.on) ? "turning it off asks first" : undefined}>
			<ModDeps name={mod.name} needs={mod.needsMods ?? []} neededBy={mod.neededBy ?? []} href={(id) => `${modsHref}/${id}`} />
		</Pane>
		<Pane title="What you can edit by hand">
			<ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-(length:--text-sm)/(--lh)">
				<li class="flex gap-2"><Status variant="icon" tone="ok" label="Yes" />Rules, settings, setup steps<span class="ml-auto text-(--text-2)">in the editor</span></li>
				<li class="flex gap-2"><Status variant="icon" tone="ok" label="Yes" />Steps and code<span class="ml-auto text-(--text-2)">in the editor, as a draft</span></li>
				<li class="flex gap-2"><Status variant="icon" tone="neutral" label="No" /><span class="text-(--text-2)">Key values</span><span class="ml-auto text-(--text-2)">Set up · never in the files</span></li>
			</ul>
		</Pane>
		{#if mod.history.length}
			<Pane title="History" note={plural(mod.history.length, "version")} data-mod-history="">
				<ul class="m-0 flex list-none flex-col p-0">
					{#each mod.history as h (h.rev)}
						<li class="flex flex-wrap items-center gap-3 border-t border-line py-2 text-(length:--text-sm)/(--lh) first:border-t-0">
							<span class="font-semibold">rev {h.rev}</span><span class="min-w-0 flex-1 truncate">{h.message}</span><span class="text-(--text-2)">{when(h.createdAt)}</span>
							{#if mod.canEdit && h.rev !== mod.rev}<Button size="xs" variant="ghost" loading={model.busy === `rev:${h.rev}`} onclick={() => void model.restore(h.rev)}>Put back</Button>{/if}
						</li>
					{/each}
				</ul>
			</Pane>
		{/if}
	</div>
	<div class="flex min-w-0 flex-col gap-4" data-mod-drafts>
		<Pane title="Change to review" note={open.length ? `${open.length} not applied` : "none waiting"}>
			{#if !open.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No drafts waiting. Changes, also an agent's (<code>yard mod draft</code>), arrive here first.</p>{/if}
			{#each open as draft, i (draft.id)}
				{#if i}<hr class="m-0 border-line" />{/if}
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
				<ul class="m-0 flex list-none flex-col gap-1 p-0 text-(length:--text-sm)/(--lh)">
					{#each decided as d (d.id)}<li class="flex gap-2"><Tag>{d.status === "approved" ? "Approved" : "Rejected"}</Tag><span class="min-w-0 flex-1 truncate">{d.summary}</span><span class="text-(--text-2)">{d.decidedAt ? when(d.decidedAt) : ""}</span></li>{/each}
				</ul>
			</Pane>
		{/if}
	</div>
</div>
