<script lang="ts">
	/*
	 * Publish a mod, as a page (prototype "mod-publish"): a bar with Mods › <mod> › Publish; on the left where it goes,
	 * who can install it, the version as fix / feature / breaking, what's new and its files; on the right the checks
	 * before it goes out, what happens, the same from a terminal, Preview the release and Publish. Logic:
	 * `publish-page.svelte.ts` (and `publish-mod.svelte.ts` for the form).
	 */
	import { Button, Icon, RadioCard, Segmented, TextArea, TextField } from "@yard/shared/ui";
	import { fileTree, type PublishPageState } from "./publish-page.svelte.ts";
	import PublishChecks from "./PublishChecks.svelte";

	interface Props {
		model: PublishPageState;
		modsHref: string;
		/** After publishing: back to the mod's page. */
		ondone: () => void;
	}
	let { model, modsHref, ondone }: Props = $props();

	const mod = $derived(model.mod);
	const form = $derived(model.form);
	const plan = $derived(form?.plan ?? null);
	const tree = $derived(fileTree(model.files));
	const chosen = $derived(form?.version || plan?.version || "");

	async function publish(): Promise<void> {
		if (await form?.publish()) ondone();
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="mod-publish">
	<header class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-6 py-3 max-sm:px-4">
		<nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-2 text-(length:--text-md)/(--lh)">
			<a href={modsHref} class="text-(--text-2) no-underline hover:text-fg">Mods</a>
			<Icon name="chevron-right" size={14} class="text-(--text-2)" />
			<a href={`${modsHref}/${model.modId}`} class="truncate text-(--text-2) no-underline hover:text-fg">{mod?.name ?? model.modId}</a>
			<Icon name="chevron-right" size={14} class="text-(--text-2)" />
			<span class="font-semibold" aria-current="page">Publish</span>
		</nav>
		{#if mod}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">by {mod.by} · v{mod.version}{mod.origin ? ` · from ${mod.origin.repo}` : ""}</span>{/if}
	</header>

	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		{#if model.error}
			<p class="m-0 px-6 pt-6 text-(length:--text-md)/(--lh) text-danger" role="alert">{model.error}</p>
		{:else if !mod || !form}
			<p class="m-0 px-6 pt-6 text-(length:--text-md)/(--lh) text-(--text-2)">Loading…</p>
		{:else if mod.source === "byyard"}
			<div class="flex flex-col items-start gap-3 px-6 pt-6" data-publish-byyard>
				<p class="m-0 text-(length:--text-md)/(--lh)">By Yard's mods are published by Yard. Copy and change it, then publish your copy.</p>
				<Button variant="primary" size="sm" href={`${modsHref}/${mod.id}/edit`} data-publish-copy><Icon name="copy" size={16} />Copy and change</Button>
			</div>
		{:else}
			<div class="grid gap-8 px-6 pb-16 pt-4 max-sm:px-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" data-publish>
				<section class="flex min-w-0 flex-col gap-6" aria-label="What goes out">
					<fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
						<legend class="mb-2 p-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Where it goes</legend>
						<RadioCard name="where" value="new" label="A new repo" description="One mod, one repo, at its root. Yard makes it with your GitHub." checked={model.where === "new"} onselect={() => model.setWhere("new")} />
						{#if model.where === "new"}
							<div class="pl-7"><TextField ariaLabel="New repo" placeholder={`owner/yard-${mod.id}`} mono value={model.newRepo} oninput={(v) => model.setRepo("new", v)} /></div>
						{/if}
						<RadioCard name="where" value="beside" label={mod.origin ? "Back where it came from" : "Next to our other mods"} description={`In ${form.folder || `mods/${mod.id}`}/ of the repo. People pick it from the repo with the mods already there.`} checked={model.where === "beside"} onselect={() => model.setWhere("beside")} />
						{#if model.where === "beside"}
							<div class="pl-7"><TextField ariaLabel="Repo" placeholder="owner/yard-mods" mono value={model.besideRepo} oninput={(v) => model.setRepo("beside", v)} /></div>
						{/if}
					</fieldset>

					<div class="flex flex-col gap-2">
						<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Who can install it</h3>
						<div class="flex flex-wrap items-center gap-3">
							<Segmented
								items={[{ value: "public", label: "Anyone · public" }, { value: "private", label: "Your org · private repo" }]}
								value={form.private ? "private" : "public"}
								role="radio"
								size="sm"
								label="Who can install it"
								disabled={!form.create}
								onchange={(v) => model.setPrivate(v === "private")}
							/>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{form.create ? (form.private ? "people need access to the repo" : "anyone can read and install it") : "whoever can read the repo: it keeps its own setting"}</span>
						</div>
					</div>

					<div class="flex flex-col gap-2">
						<div class="flex items-baseline justify-between gap-2 text-(length:--text-sm)/(--lh)">
							<h3 class="m-0 font-semibold text-(--text-2)">Version</h3>
							<span class="text-(--text-2)">people who have it get an update</span>
						</div>
						<div class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Version">
							{#each model.choices as c (c.version)}
								{@const on = chosen === c.version}
								<button type="button" role="radio" aria-checked={on} class={["flex flex-col items-start rounded-(--r-2) border px-3 py-1.5 text-left", on ? "border-fg bg-fg text-bg" : "border-line hover:bg-(--hover)"]} onclick={() => model.pickVersion(c.version)}>
									<span class="font-mono text-(length:--text-sm)/(--lh) font-semibold">{c.version} <span class="font-sans font-normal">{c.label}</span></span>
									{#if model.suggested === c.bump}<span class={["text-(length:--text-sm)/(--lh)", on ? "text-bg" : "text-accent-text"]}>suggested</span>{/if}
								</button>
							{/each}
							<div class="w-28"><TextField ariaLabel="Another version" placeholder="x.y.z" mono value={form.version} oninput={(v) => (form.version = v)} /></div>
						</div>
						{#if plan}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Yard suggests {plan.version} ({plan.bump === "patch" ? "a fix" : plan.bump === "minor" ? "a feature" : "a breaking change"}), from what changed since the last release.</p>{/if}
					</div>

					<div class="flex flex-col gap-2">
						<div class="flex items-baseline justify-between gap-2 text-(length:--text-sm)/(--lh)">
							<h3 class="m-0 font-semibold text-(--text-2)">What's new</h3>
							<span class="text-(--text-2)">{plan ? "written from the changes, edit it" : "Preview the release to have it written"}</span>
						</div>
						<TextArea ariaLabel="What's new" value={form.changelog} rows={4} oninput={(v) => (form.changelog = v)} />
					</div>

					<div class="flex flex-col gap-2">
						<div class="flex items-baseline justify-between gap-2 text-(length:--text-sm)/(--lh)">
							<h3 class="m-0 font-semibold text-(--text-2)">Files</h3>
							<span class="text-(--text-2)">{model.files.length} files, sent as they are in Yard</span>
						</div>
						<ul class="m-0 list-none rounded-card border border-line px-3 py-2.5 font-mono text-(length:--text-sm)/(--lh)" data-publish-files>
							<li class="font-semibold">{form.folder ? `${form.folder}/` : `${form.repo || "repo"} /`}</li>
							{#each tree as row (row.path)}
								<li class={row.folder || row.path === "mod.json" ? "font-semibold" : "text-(--text-2)"} style={`padding-left: ${(row.depth + 1) * 14}px`}>{row.name}{row.folder ? "/" : ""}</li>
							{/each}
						</ul>
					</div>
				</section>

				<section class="flex min-w-0 flex-col gap-6" aria-label="Before it goes out">
					<PublishChecks checks={model.checks} ran={!!plan} />

					<div class="flex flex-col gap-2">
						<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">What happens</h3>
						<p class="m-0 text-(length:--text-md)/(--lh)">
							Yard commits the folder to <code>{form.repo || "the repo"}</code>{form.create ? ", made first," : ""} tags <code>{plan?.tag ?? `${mod.id}-v${chosen || "…"}`}</code> and makes a release. Anyone who installed it sees <strong>v{chosen || "…"} out</strong> under Mods.
						</p>
					</div>

					<div class="flex flex-col gap-2">
						<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Or from a terminal</h3>
						<pre class="m-0 overflow-x-auto rounded-(--r-2) bg-fg px-3 py-2.5 font-mono text-(length:--text-sm)/(--lh) text-bg" data-publish-command>{model.command}</pre>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<Button variant="secondary" size="sm" disabled={!form.valid} loading={form.busy === "plan"} onclick={() => void form.check()}>Preview the release</Button>
						<span class="flex-1"></span>
						<Button variant="primary" size="sm" disabled={!form.valid || !plan || plan.problems.length > 0} loading={form.busy === "publish"} onclick={() => void publish()}>Publish v{chosen || "…"}</Button>
					</div>
					{#if !plan}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Preview the release first: it runs the checks and writes what's new. Nothing is sent.</p>{/if}
				</section>
			</div>
		{/if}
	</div>
</div>
