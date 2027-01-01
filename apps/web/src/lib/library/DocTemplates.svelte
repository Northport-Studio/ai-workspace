<script lang="ts">
	/* What an empty doc offers to start from (`DOC_TEMPLATES`): a row of cards under the empty text. Writing anything hides it. */
	import { Icon } from "@yard/shared/ui";
	import { DOC_TEMPLATES, type DocTemplate } from "./doc-outline.ts";

	interface Props {
		onpick: (template: DocTemplate) => void;
	}

	let { onpick }: Props = $props();
</script>

<section class="templates" aria-label="Start from a template" data-doc-templates>
	<div class="p-label">Start from a template, or just write</div>
	<div class="grid">
		{#each DOC_TEMPLATES as template (template.id)}
			<button type="button" class="card" data-doc-template={template.id} onclick={() => onpick(template)}>
				<Icon name={template.icon} size={16} class="p-i" />
				<span class="name">{template.label}</span>
				<span class="what">{template.description}</span>
			</button>
		{/each}
	</div>
</section>

<style>
	.templates {
		margin-top: var(--s5);
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: var(--s2);
	}
	.card {
		all: unset;
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: center;
		gap: 2px var(--s2);
		padding: var(--s3);
		border-radius: var(--r-3);
		box-shadow: inset 0 0 0 1px var(--line);
		background: var(--bg);
		cursor: pointer;
	}
	.card:hover {
		background: var(--hover);
	}
	.card:focus-visible {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.card :global(.p-i) {
		color: var(--text-3);
	}
	.name {
		font-weight: 500;
		font-size: var(--text-md);
	}
	.what {
		grid-column: 2;
		color: var(--text-3);
		font-size: var(--text-sm);
		line-height: 1.35;
	}
	@media (max-width: 640px) {
		.grid {
			grid-template-columns: 1fr;
		}
		.card {
			min-height: 44px;
		}
	}
</style>
