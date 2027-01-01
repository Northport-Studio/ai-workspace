<script lang="ts">
	/*
	 * Share research (wave 17): who can use it (only the project, chosen projects, all of the org), which projects and
	 * the version they get (always the latest, or the one they add), who can edit, where it lives (Move to the org's
	 * research), and whether agents in those projects may search and cite it. Sharing never copies: the other projects
	 * reference the doc. The page hands in the flow.
	 */
	import { Alert, Button, Checkbox, Icon, IconButton, Modal, Toggle } from "@yard/shared/ui";
	import type { ShareFlow, ShareScope } from "./research.svelte.ts";

	interface Props {
		flow: ShareFlow;
		/** The project that made it. */
		home: string;
		orgName: string;
		/** The org's other projects; `note`: "DRF-31 already links it", "new". */
		projects: { id: string; name: string; hue: number; note?: string }[];
		onsave: () => void;
		oncopylink?: () => void;
	}

	let { flow, home, orgName, projects, onsave, oncopylink }: Props = $props();

	const title = $derived(flow.target?.title ?? "");
	const category = $derived((flow.target?.category ?? "").split("/").map((p) => p.trim()).join(" / "));
	const CARDS: { value: ShareScope; icon: "lock" | "share-2" | "building-2"; label: string; text: string }[] = $derived([
		{ value: "project", icon: "lock", label: `Only ${home}`, text: "Stays in this project's library." },
		{ value: "projects", icon: "share-2", label: "Chosen projects", text: "They find it in their library and can cite it." },
		{ value: "org", icon: "building-2", label: `All of ${orgName}`, text: "Every project, now and new ones." },
	]);
	const chosen = $derived(new Map(flow.chosen.map((c) => [c.projectId, c])));
	const pinned = $derived(flow.chosen.length > 0 && flow.chosen.every((c) => c.versionMode === "pinned"));
	const editable = $derived(flow.chosen.length > 0 && flow.chosen.every((c) => c.canEdit));
	const atOrg = $derived(flow.target?.scope === "org");

	function everyMode(mode: "latest" | "pinned") {
		for (const c of flow.chosen) flow.setMode(c.projectId, mode);
	}
	function everyEdit(on: boolean) {
		for (const c of flow.chosen) flow.setEdit(c.projectId, on);
	}
</script>

<Modal width={584} sheet label="Share research" onclose={() => !flow.saving && flow.close()} data-dialog="research-share">
	<div class="p-dialog-head">
		<span class="p-dialog-icon info"><Icon name="share-2" class="p-i" /></span>
		<div class="p-grow"><h2 class="p-dialog-title">Share “{title}”</h2></div>
		<IconButton label="Close" size={24} onclick={() => flow.close()}><Icon name="x" class="p-i" /></IconButton>
	</div>
	<div class="p-dialog-body body">
		<div class="p-field">
			<span class="p-field-label">Who can use it</span>
			<div class="p-radiocards cards" role="radiogroup" aria-label="Who can use it">
				{#each CARDS as c (c.value)}
					<label class="p-optcard" data-share-scope={c.value}>
						<input type="radio" name="research-share" value={c.value} checked={flow.scope === c.value} onchange={() => (flow.scope = c.value)} />
						<span class="p-optcard-text">
							<span><Icon name={c.icon} size={14} />{c.label}</span>
							<span>{c.text}</span>
						</span>
					</label>
				{/each}
			</div>
		</div>
		{#if flow.scope === "projects"}
			<div class="p-field">
				<span class="p-field-label">Projects</span>
				<div class="projects">
					{#each projects as p (p.id)}
						<span class="proj" data-share-project={p.id}>
							<Checkbox checked={chosen.has(p.id)} label={p.name} onchange={(on) => flow.toggle(p.id, on)} />
							<span class="p-dot-c p-hue{p.hue}"></span><span>{p.name}</span>
							{#if p.note}<span class="p-sm p-c3">{p.note}</span>{/if}
						</span>
					{:else}
						<span class="p-sm p-c3">No other projects in {orgName}</span>
					{/each}
				</div>
			</div>
			<div class="two">
				<div class="p-field">
					<span class="p-field-label">They get</span>
					<label class="p-radio"><input type="radio" name="research-version" checked={!pinned} onchange={() => everyMode("latest")} /><span class="p-dot"></span>Always the latest</label>
					<label class="p-radio">
						<input type="radio" name="research-version" checked={pinned} onchange={() => everyMode("pinned")} /><span class="p-dot"></span>
						<span class="opt-text">The version they add<span class="p-sm p-c3">Newer versions are offered, not forced</span></span>
					</label>
				</div>
				<div class="p-field">
					<span class="p-field-label">Who can edit</span>
					<label class="p-radio"><input type="radio" name="research-edit" checked={!editable} onchange={() => everyEdit(false)} /><span class="p-dot"></span>{home}</label>
					<label class="p-radio"><input type="radio" name="research-edit" checked={editable} onchange={() => everyEdit(true)} /><span class="p-dot"></span>Every project it's shared with</label>
				</div>
			</div>
		{/if}
		<div class="p-field">
			<span class="p-field-label">Where it lives</span>
			<div class="lives">
				<Icon name={atOrg ? "building-2" : "lock"} class="p-i" />
				<span class="p-sm grow">{atOrg ? `${orgName}'s research, tagged` : `${home}'s library, tagged`} <b>{home}</b>{#if category} · <b>{category}</b>{/if}</span>
				{#if !atOrg}
					<Button size="sm" variant="ghost" icon="building" pressed={flow.scope === "org"} onclick={() => (flow.scope = "org")} data-share-move>Move to {orgName} research</Button>
				{/if}
			</div>
			<span class="p-field-hint">Sharing never copies. The other projects reference this doc, so refreshes and fixes reach them. Moving to {orgName} makes the org its owner; it keeps the {home} tag.</span>
		</div>
		<span class="cite">
			<Toggle checked={flow.agentsCanCite} label="Agents can cite it" onchange={(on) => (flow.agentsCanCite = on)} />
			<span>Agents in those projects can search and cite it</span>
		</span>
		{#if flow.error}<Alert tone="danger" title="Sharing could not be saved">{flow.error}</Alert>{/if}
	</div>
	<div class="p-dialog-foot">
		<span class="p-mr-auto">{#if oncopylink}<Button variant="ghost" size="sm" icon="link" onclick={oncopylink}>Copy link</Button>{/if}</span>
		<Button variant="ghost" disabled={flow.saving} onclick={() => flow.close()}>Cancel</Button>
		<Button variant="primary" loading={flow.saving} disabled={flow.scope === "projects" && !flow.chosen.length} onclick={onsave} data-share-save>Save sharing</Button>
	</div>
</Modal>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.cards {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.cards .p-optcard-text > :last-child {
		white-space: normal;
	}
	.projects {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2) var(--s4);
	}
	.proj {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s4);
	}
	.two .p-field {
		gap: 6px;
	}
	.opt-text {
		display: flex;
		flex-direction: column;
	}
	.lives {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 36px;
		padding: 0 var(--s2);
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.lives b {
		font-weight: 600;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.cite {
		display: inline-flex;
		align-items: center;
		gap: var(--s2);
	}
	@media (max-width: 639px) {
		.cards,
		.two {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
