<script lang="ts">
	/*
	 * Publish a mod, as a page in Pane (prototype "mod-publish"): the head bar with Mods › <mod> › Publish; on the left a
	 * card with where it goes (a GitHub target Select and its repo), who can install it, the version as fix / feature /
	 * breaking, what's new and its files; on the right the checklist before it goes out, what happens, the same from a
	 * terminal, Preview the release and Publish. Logic: `publish-page.svelte.ts` (and `publish-mod.svelte.ts` for the
	 * form).
	 */
	import { Button, Icon, Segmented, Select, TextArea, TextField } from "@yard/shared/ui";
	import { fileTree, type PublishPageState } from "./publish-page.svelte.ts";
	import PublishChecks from "./PublishChecks.svelte";

	interface Props {
		model: PublishPageState;
		modsHref: string;
		/** The mod's editor (Copy and change for a By Yard mod); else `${modsHref}/<id>/edit`. */
		editHref?: string;
		/** After publishing: back to the mod's page. */
		ondone: () => void;
	}
	let { model, modsHref, editHref, ondone }: Props = $props();

	const mod = $derived(model.mod);
	const form = $derived(model.form);
	const plan = $derived(form?.plan ?? null);
	const tree = $derived(fileTree(model.files));
	const chosen = $derived(form?.version || plan?.version || "");
	const targets = $derived([
		{ value: "beside", label: mod?.origin ? `Back to ${mod.origin.repo}` : "Next to our other mods", hint: `in ${form?.folder || `mods/${model.modId}`}/ of a repo` },
		{ value: "new", label: "A new repo", hint: "one mod, one repo, at its root" },
	]);

	async function publish(): Promise<void> {
		if (await form?.publish()) ondone();
	}
</script>

<div class="publish" data-view="mod-publish">
	<div class="p-main-head">
		<nav class="p-main-title p-crumbs" aria-label="Breadcrumb">
			<a href={modsHref}>Mods</a>
			<Icon name="chevron-right" class="p-i" />
			<a href={`${modsHref}/${model.modId}`} class="p-ell">{mod?.name ?? model.modId}</a>
			<Icon name="chevron-right" class="p-i" />
			<span aria-current="page">Publish</span>
		</nav>
		{#if mod}<span class="p-sm p-c3 p-ell">by {mod.by} · v{mod.version}{mod.origin ? ` · from ${mod.origin.repo}` : ""}</span>{/if}
		{#if mod && form && mod.source !== "byyard"}
			<div class="p-main-actions">
				<Button variant="secondary" size="sm" disabled={!form.valid} loading={form.busy === "plan"} onclick={() => void form.check()}>Preview the release</Button>
				<Button variant="primary" size="sm" disabled={!form.valid || !plan || plan.problems.length > 0} loading={form.busy === "publish"} onclick={() => void publish()}><Icon name="github" size={16} />Publish v{chosen || "…"}</Button>
			</div>
		{/if}
	</div>

	<div class="p-main-body" data-scroll>
		{#if model.error}
			<div class="p-pg"><p class="p-banner danger" role="alert">{model.error}</p></div>
		{:else if !mod || !form}
			<div class="p-pg"><p class="p-c2 p-sm">Loading…</p></div>
		{:else if mod.source === "byyard"}
			<div class="p-pg" data-publish-byyard>
				<div class="p-card p-card-body p-vstack byyard">
					<p>By Yard's mods are published by Yard. Copy and change it, then publish your copy.</p>
					<Button variant="primary" size="sm" href={editHref ?? `${modsHref}/${mod.id}/edit`} data-publish-copy><Icon name="copy" size={16} />Copy and change</Button>
				</div>
			</div>
		{:else}
			<div class="p-pg publish-cols" data-publish>
				<section class="p-card" aria-labelledby="publish-out">
					<h3 class="p-card-head" id="publish-out"><Icon name="github" size="sm" class="p-i" />What goes out</h3>
					<div class="p-card-body p-vstack publish-form">
						<div class="field">
							<span class="field-label">Where it goes</span>
							<div class="p-hstack target">
								<Select value={model.where} options={targets} label="GitHub target" hideLabel onchange={(v) => model.setWhere(v as "new" | "beside")} />
								{#if model.where === "new"}
									<TextField ariaLabel="New repo" placeholder={`owner/yard-${mod.id}`} mono value={model.newRepo} oninput={(v) => model.setRepo("new", v)} />
								{:else}
									<TextField ariaLabel="Repo" placeholder="owner/yard-mods" mono value={model.besideRepo} oninput={(v) => model.setRepo("beside", v)} />
								{/if}
							</div>
							<span class="p-sm p-c2">{model.where === "new" ? "Yard makes the repo with your GitHub, the mod at its root." : `In ${form.folder || `mods/${mod.id}`}/ of the repo. People pick it from the repo with the mods already there.`}</span>
						</div>

						<div class="field">
							<span class="field-label">Who can install it</span>
							<div class="p-hstack wrap">
								<Segmented
									items={[{ value: "public", label: "Anyone · public" }, { value: "private", label: "Your org · private repo" }]}
									value={form.private ? "private" : "public"}
									role="radio"
									size="sm"
									label="Who can install it"
									disabled={!form.create}
									onchange={(v) => model.setPrivate(v === "private")}
								/>
								<span class="p-sm p-c2">{form.create ? (form.private ? "people need access to the repo" : "anyone can read and install it") : "whoever can read the repo: it keeps its own setting"}</span>
							</div>
						</div>

						<div class="field">
							<span class="field-label">Version <span class="p-c3">· people who have it get an update</span></span>
							<div class="p-hstack wrap" role="radiogroup" aria-label="Version">
								{#each model.choices as c (c.version)}
									{@const on = chosen === c.version}
									<button type="button" role="radio" aria-checked={on} class={["version", on && "on"]} onclick={() => model.pickVersion(c.version)}>
										<span class="p-mono"><b>{c.version}</b> <span class="version-label">{c.label}</span></span>
										{#if model.suggested === c.bump}<span class="p-sm version-hint">suggested</span>{/if}
									</button>
								{/each}
								<div class="version-other"><TextField ariaLabel="Another version" placeholder="x.y.z" mono value={form.version} oninput={(v) => (form.version = v)} /></div>
							</div>
							{#if plan}<span class="p-sm p-c2">Yard suggests {plan.version} ({plan.bump === "patch" ? "a fix" : plan.bump === "minor" ? "a feature" : "a breaking change"}), from what changed since the last release.</span>{/if}
						</div>

						<div class="field">
							<span class="field-label">What's new <span class="p-c3">· {plan ? "written from the changes, edit it" : "Preview the release to have it written"}</span></span>
							<TextArea ariaLabel="What's new" value={form.changelog} rows={4} oninput={(v) => (form.changelog = v)} />
						</div>

						<div class="field">
							<span class="field-label">Files <span class="p-c3">· {model.files.length} files, sent as they are in Yard</span></span>
							<ul class="p-codeblock files p-mono" data-publish-files>
								<li><b>{form.folder ? `${form.folder}/` : `${form.repo || "repo"} /`}</b></li>
								{#each tree as row (row.path)}
									<li class={row.folder || row.path === "mod.json" ? "strong" : "p-c2"} style={`padding-left: ${(row.depth + 1) * 14}px`}>{row.name}{row.folder ? "/" : ""}</li>
								{/each}
							</ul>
						</div>
					</div>
				</section>

				<div class="p-vstack publish-side">
					<PublishChecks checks={model.checks} ran={!!plan} />
					<section class="p-card" aria-labelledby="publish-what">
						<h3 class="p-card-head" id="publish-what">What happens</h3>
						<div class="p-card-body p-vstack">
							<p>
								Yard commits the folder to <code>{form.repo || "the repo"}</code>{form.create ? ", made first," : ""} tags <code>{plan?.tag ?? `${mod.id}-v${chosen || "…"}`}</code> and makes a release. Anyone who installed it sees <b>v{chosen || "…"} out</b> under Mods.
							</p>
							<span class="field-label">Or from a terminal</span>
							<pre class="p-codeblock command" data-publish-command>{model.command}</pre>
						</div>
					</section>
					<div class="p-hstack">
						<Button variant="secondary" size="sm" disabled={!form.valid} loading={form.busy === "plan"} onclick={() => void form.check()}>Preview the release</Button>
						<span class="p-grow"></span>
						<Button variant="primary" size="sm" disabled={!form.valid || !plan || plan.problems.length > 0} loading={form.busy === "publish"} onclick={() => void publish()}>Publish v{chosen || "…"}</Button>
					</div>
					{#if !plan}<p class="p-sm p-c2">Preview the release first: it runs the checks and writes what's new. Nothing is sent.</p>{/if}
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.publish {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	/* At phone width the buttons go to a line of their own under the crumbs. */
	.publish .p-main-head {
		flex-wrap: wrap;
		height: auto;
		min-height: 44px;
		padding-block: 6px;
		row-gap: 4px;
	}
	.publish .p-main-actions {
		flex-wrap: wrap;
	}
	p {
		margin: 0;
	}
	h3 {
		margin: 0;
		font-size: var(--text-md);
	}
	.byyard {
		align-items: flex-start;
		max-width: 40rem;
	}
	.publish-cols {
		display: grid;
		gap: var(--s4);
		max-width: 1280px;
		padding-bottom: var(--s6);
	}
	@media (min-width: 1024px) {
		.publish-cols {
			grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
			align-items: start;
		}
	}
	.publish-form {
		gap: var(--s5);
	}
	.publish-side {
		gap: var(--s4);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		min-width: 0;
	}
	.field-label {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--text-2);
	}
	.field-label .p-c3 {
		font-weight: 400;
	}
	.target > :global(:last-child) {
		flex: 1;
		min-width: 0;
	}
	.wrap {
		flex-wrap: wrap;
	}
	.version {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		padding: var(--s1) var(--s3);
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
		background: var(--bg);
		color: var(--text);
		text-align: left;
	}
	.version:hover {
		background: var(--hover);
	}
	.version.on {
		background: var(--accent-soft);
		box-shadow: inset 0 0 0 1px var(--accent);
		color: var(--accent-text);
	}
	.version-label {
		font-family: var(--font-ui);
	}
	.version-hint {
		color: var(--accent-text);
	}
	.version-other {
		width: 7rem;
	}
	.files {
		margin: 0;
		list-style: none;
		font-size: var(--text-sm);
		line-height: 20px;
	}
	.files .strong {
		font-weight: 600;
	}
	.command {
		margin: 0;
		overflow-x: auto;
		white-space: pre;
	}
</style>
