<script lang="ts">
	import type { ApiField, ApiGroup, ApiSchema, ApiShape } from "./api-reference.ts";

	interface Props {
		groups: ApiGroup[];
		schemas: ApiSchema[];
		errorFields: ApiField[];
	}

	let { groups, schemas, errorFields }: Props = $props();

	const known = $derived(new Set(schemas.map((s) => s.name)));

	/** `Workspace | null` → the schema names become links to their entry below. */
	const pieces = (type: string, refs: string[]): { text: string; ref?: string }[] =>
		type.split(/([A-Za-z_][A-Za-z0-9_]*)/).filter(Boolean).map((text) => (refs.includes(text) && known.has(text) ? { text, ref: text } : { text }));

</script>

{#snippet type(text: string, refs: string[])}
	<code>{#each pieces(text, refs) as piece, i (i)}{#if piece.ref}<a href="#schema-{piece.ref}">{piece.text}</a>{:else}{piece.text}{/if}{/each}</code>
{/snippet}

{#snippet fields(title: string, list: ApiField[])}
	<p class="label">{title}</p>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<table tabindex="0" aria-label={title}>
		<thead><tr><th>Name</th><th>Type</th><th>Description</th></tr></thead>
		<tbody>
			{#each list as field (field.name)}
				<tr>
					<td><code>{field.name}</code>{#if !field.required}<span class="optional"> optional</span>{/if}</td>
					<td>{@render type(field.type, field.refs)}</td>
					<td>{field.description ?? ""}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

{#snippet shape(title: string, value: ApiShape)}
	{#if value.fields.length}
		{@render fields(title, value.fields)}
	{:else}
		<p class="label">{title}: {@render type(value.type, value.refs)}</p>
	{/if}
{/snippet}

<!-- Generated from the API's OpenAPI document at build time (api-reference.ts). -->
<div class="prose api">
	{#each groups as group (group.id)}
		<h2 id={group.id}>{group.title}</h2>
		{#each group.operations as op (op.id)}
			<section class="op" id={op.id} aria-labelledby="{op.id}-title">
				<h3 id="{op.id}-title" class="op-head">
					<span class="method">{op.method}</span>
					<code class="path">{op.path}</code>
				</h3>
				{#if op.summary}<p>{op.summary}</p>{/if}
				{#if op.description}<p>{op.description}</p>{/if}
				{#if op.params.length}{@render fields("Path parameters", op.params)}{/if}
				{#if op.query.length}{@render fields("Query parameters", op.query)}{/if}
				{#if op.body}{@render shape("Request body", op.body)}{/if}
				{#if op.success}
					{#if op.success.shape}
						{@render shape(`${op.success.status} ${op.success.description}`, op.success.shape)}
					{:else}
						<p class="label">{op.success.status} {op.success.description}</p>
					{/if}
				{/if}
				{#if op.errors.length}
					<p class="errors">Errors: {#each op.errors as status, i (status)}{i ? ", " : ""}<code>{status}</code>{/each} with an <a href="#errors">error body</a></p>
				{/if}
			</section>
		{/each}
	{/each}

	<h2 id="errors">Errors</h2>
	<p>Every error answers with the same body:</p>
	{@render fields("ErrorBody", errorFields)}

	<h2 id="schemas">Schemas</h2>
	{#each schemas as schema (schema.name)}
		<section class="schema" id="schema-{schema.name}">
			<h3>{schema.name}</h3>
			{#if schema.fields.length}
				{@render fields("Fields", schema.fields)}
			{:else}
				<p>{@render type(schema.type, schema.refs)}</p>
			{/if}
		</section>
	{/each}
</div>

<style>
	/* An operation is a Pane card: the method a mono word tag, the same neutral look for every method. */
	.op {
		margin: 0 0 var(--s4);
		border-radius: var(--r-3);
		background: var(--raised);
		box-shadow: var(--shadow-1), 0 0 0 1px var(--line);
		padding: var(--s3) var(--s4) var(--s1);
		scroll-margin-top: 84px;
	}
	.schema {
		scroll-margin-top: 84px;
	}
	.api :global(h3.op-head) {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		margin: 0 0 var(--s2);
	}
	.path {
		overflow-wrap: anywhere;
		font-size: var(--text-md);
	}
	.method {
		flex: none;
		border-radius: var(--r-2);
		background: var(--sunken);
		box-shadow: inset 0 0 0 1px var(--line-strong);
		padding: var(--s-1) var(--s2);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		font-weight: var(--w-strong);
		color: var(--text);
	}
	.api .label {
		margin: var(--s3) 0 var(--s0);
		font-size: var(--text-md);
		font-weight: var(--w-medium);
		color: var(--text);
	}
	.api .errors {
		font-size: var(--text-md);
		color: var(--text-3);
	}
	.optional {
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	.api :global(table td:first-child) {
		white-space: nowrap;
	}
	/* A phone: a long field name ("storageBucketId optional") wraps, or the table is wider than the screen. */
	@media (max-width: 640px) {
		.api :global(table td:first-child) {
			white-space: normal;
		}
		/* A summary that names a long path ("POST /v1/workspaces/{ws}/code/suggestions/…") breaks inside it. */
		.op p {
			overflow-wrap: anywhere;
		}
	}
	.api :global(td code) {
		overflow-wrap: anywhere;
	}
</style>
