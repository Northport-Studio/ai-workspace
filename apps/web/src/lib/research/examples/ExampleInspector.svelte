<script lang="ts">
	/*
	 * The example viewer's inspector: its params as live controls, where it was measured and what, which sources of
	 * the research doc it backs and where the doc cites it, its files, how it is sandboxed, and its kind. A web
	 * example adds its chosen variant's source (`source`). Stateless: values come in, `onparam` sends each change.
	 */
	import type { Snippet } from "svelte";
	import { Icon, KeyValue, type KeyValueRow } from "@yard/shared/ui";
	import { formatMeasurement, kindIcon, kindLabel, variantsOf, type ExampleView } from "./manifest.ts";
	import ParamControls from "./ParamControls.svelte";
	import type { ParamControl, ParamValue } from "./params.ts";
	import { measureText, type PlaygroundState } from "./playground.ts";

	interface Props {
		example: ExampleView;
		controls: ParamControl[];
		onparam: (key: string, value: ParamValue) => void;
		/** `Parameters` for a 3D example, `Controls` for a web one. */
		paramsTitle?: string;
		/** Under the params: what a variant holds fixed. */
		paramNote?: string;
		/** The shader's compile errors, as the GPU gave them. */
		shaderErrors?: string[];
		/** A web example's chosen variant's source. */
		source?: Snippet;
		sandbox?: string;
		/** A file's link (the Files app, the raw file); plain text when left out. */
		fileHref?: (path: string) => string | undefined;
		/** Show a file on the stage (the files viewer); the file list's names become buttons. */
		onview?: (path: string) => void;
		/** The file the stage shows, marked in the list. */
		viewing?: string | null;
		/** What a custom playground reported while it runs (`yard:measure`, `yard:log`). */
		live?: PlaygroundState;
		/** What the example is shown in: `3D viewport`, `Sandbox`, `Files`, a mod's viewer. */
		viewer?: string;
	}

	let { example, controls, onparam, paramsTitle = "Parameters", paramNote, shaderErrors = [], source, sandbox, fileHref, onview, viewing = null, live, viewer }: Props = $props();

	const m = $derived(example.manifest);
	const labelOf = $derived(new Map(variantsOf(m).map((v) => [v.id, v.label])));
	const measuredRows = $derived.by((): KeyValueRow[] => {
		const rows: KeyValueRow[] = [];
		if (m.measured?.device) rows.push({ key: "Device", value: m.measured.device });
		if (m.measured?.run) rows.push({ key: "Run", value: m.measured.at ? `${m.measured.run} · ${m.measured.at}` : m.measured.run });
		for (const x of m.measurements) if (!x.variant && x.pass === undefined) rows.push({ key: x.label, value: formatMeasurement(x) });
		const cited = m.citations.map((c) => c.where).filter(Boolean);
		if (cited.length) rows.push({ key: "Cited in", value: cited.join(", ") });
		return rows;
	});
	/** Numbers per variant, and checks that pass or fail, as a list with a mark. */
	const results = $derived(m.measurements.filter((x) => x.variant || x.pass !== undefined));
	const sources = $derived(m.citations.filter((c) => c.source !== undefined || c.title));
	/** A playground's figures; by side when variants run side by side. */
	const liveRows = $derived<KeyValueRow[]>((live?.measures ?? []).map((x) => ({ key: x.variant && labelOf.size > 1 ? `${labelOf.get(x.variant) ?? x.variant} · ${x.name}` : x.name, value: measureText(x) })));
</script>

<div class="insp" data-example-inspector>
	{#if controls.length || m.params.length}
		<section>
			<h3 class="head">{paramsTitle}</h3>
			<ParamControls {controls} onchange={onparam} note={paramNote} />
		</section>
	{/if}

	{#if shaderErrors.length}
		<section data-example-shader-errors>
			<div class="p-alert danger">
				<Icon name="circle-alert" size={16} />
				<div class="p-alert-body">
					<div class="p-alert-title">The shader did not compile</div>
					<pre class="p-codeblock errs">{shaderErrors.join("\n")}</pre>
				</div>
			</div>
		</section>
	{/if}

	{#if live && (live.measures.length || live.logs.length || live.dropped)}
		<section data-example-live>
			<h3 class="head">Live</h3>
			{#if liveRows.length}<KeyValue rows={liveRows} />{/if}
			{#if live.logs.length}
				<pre class="p-codeblock log" aria-label="The playground's log">{live.logs.slice(-40).map((l) => l.text).join("\n")}</pre>
			{/if}
			{#if live.dropped}<p class="p-c3 p-sm drop">{live.dropped} message{live.dropped === 1 ? "" : "s"} turned away (too big, or not <code>yard:measure</code> / <code>yard:log</code>).</p>{/if}
		</section>
	{/if}

	{#if measuredRows.length || results.length}
		<section data-example-measured>
			<h3 class="head">Measured</h3>
			{#if measuredRows.length}<KeyValue rows={measuredRows} />{/if}
			{#if results.length}
				<ul class="res">
					{#each results as x, i (i)}
						<li class={x.pass === true ? "ok" : x.pass === false ? "no" : ""}>
							{#if x.pass !== undefined}<Icon name={x.pass ? "check" : "x"} size={14} label={x.pass ? "Passes" : "Fails"} />{/if}
							<span>{x.variant ? `${labelOf.get(x.variant) ?? x.variant} · ` : ""}{x.label} · <span class="p-num">{formatMeasurement(x)}</span></span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	{#if sources.length}
		<section data-example-sources>
			<h3 class="head">Sources</h3>
			<ul class="srcs">
				{#each sources as c, i (i)}
					<li>
						{#if c.source !== undefined}<span class="n p-num">[{c.source}]</span>{/if}
						{#if c.url}<a class="p-link p-ell" href={c.url} target="_blank" rel="noopener noreferrer">{c.title ?? c.url}</a>{:else}<span class="p-ell">{c.title ?? "Source"}</span>{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if source}
		<section data-example-source>{@render source()}</section>
	{/if}

	{#if example.files.length}
		<section data-example-files>
			<h3 class="head">Files</h3>
			<ul class="files">
				{#each example.files as f (f.path)}
					{@const href = fileHref?.(f.path)}
					<li>
						<Icon name="file" size={14} />
						{#if onview}
							<button type="button" class="view p-ell" aria-current={viewing === f.path ? "true" : undefined} title="Show {f.path}" onclick={() => onview(f.path)} data-example-view-file={f.path}>{f.path}</button>
							{#if href}<a class="dl" {href} download={f.path.split("/").pop()} title="Download {f.path}" aria-label="Download {f.path}"><Icon name="download" size={14} /></a>{/if}
						{:else if href}<a class="p-ell" {href}>{f.path}</a>{:else}<span class="p-ell">{f.path}</span>{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if sandbox}
		<div class="sandbox" data-example-sandbox>
			<Icon name="shield-check" size={16} />
			<span>{sandbox}</span>
		</div>
	{/if}

	<section>
		<h3 class="head">Kind</h3>
		<span class="p-badge outline kind"><Icon name={kindIcon(m.kind)} size={14} />{kindLabel(m.kind)}</span>
		{#if viewer}<span class="p-c3 p-sm">Shown in: {viewer}</span>{/if}
	</section>
</div>

<style>
	.insp {
		display: flex;
		flex-direction: column;
		gap: var(--s4);
		padding: var(--s3) var(--s3) var(--s4);
		min-width: 0;
	}
	section {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
	}
	.head {
		margin: 0 0 var(--s0);
		font-size: var(--text-sm);
		font-weight: var(--w-medium);
		color: var(--text-3);
	}
	.res,
	.srcs,
	.files {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s0);
		font-size: var(--text-sm);
	}
	.res li,
	.srcs li,
	.files li {
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
	}
	.res .ok :global(.p-i) {
		color: var(--success);
	}
	.res .no :global(.p-i) {
		color: var(--danger);
	}
	.n {
		color: var(--text-3);
	}
	.files {
		font-family: var(--font-mono);
		color: var(--text-2);
	}
	.files :global(.p-i) {
		color: var(--text-3);
		flex: none;
	}
	.files a {
		color: inherit;
	}
	.view {
		all: unset;
		cursor: pointer;
		min-width: 0;
		border-radius: var(--r-1);
		padding: 0 var(--s1);
	}
	.view:hover {
		background: var(--hover);
	}
	.view[aria-current] {
		color: var(--accent-text);
		background: var(--select-soft);
	}
	.view:focus-visible,
	.dl:focus-visible {
		outline: var(--focus-ring);
	}
	.dl {
		display: inline-flex;
		margin-left: auto;
		color: var(--text-3);
		flex: none;
	}
	.log {
		margin: var(--s1) 0 0;
		max-height: 180px;
		overflow: auto;
		white-space: pre-wrap;
		font-size: var(--text-sm);
	}
	.drop {
		margin: 0;
	}
	.sandbox {
		display: flex;
		gap: var(--s2);
		align-items: flex-start;
		padding: var(--s2) var(--s3);
		border-radius: var(--r-3);
		background: var(--sunken);
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.sandbox :global(.p-i) {
		color: var(--success);
		flex: none;
		margin-top: 1px;
	}
	.kind {
		align-self: flex-start;
	}
	.errs {
		margin: var(--s1) 0 0;
		max-height: 160px;
		overflow: auto;
		white-space: pre-wrap;
		font-size: var(--text-sm);
	}
</style>
