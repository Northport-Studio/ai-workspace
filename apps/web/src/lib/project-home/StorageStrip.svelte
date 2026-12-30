<script lang="ts">
	/*
	 * "Where <project> is stored" (plan O, §2.3): plain files at `<slug>/`, opened in Files, and Yard's own objects
	 * under `<slug>/.yard/`, each with a page, hidden in Files (⇧⌘. shows them). Pane `.p-syncrow`. Stateless.
	 */
	import { Button, Icon } from "@yard/shared/ui";

	interface Props {
		name: string;
		storage: { folder: string; yardFolder: string; docs: number; prototypes: number; apps: number };
		filesHref: string;
	}

	let { name, storage, filesHref }: Props = $props();

	const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
</script>

<section class="p-card strip" aria-label={`Where ${name} is stored`} data-storage-strip>
	<div class="p-card-head"><Icon name="hard-drive" class="p-i" />Where {name} is stored</div>
	<div class="rows">
		<div class="p-syncrow">
			<Icon name="folder" class="p-i" />
			<span class="what">
				<span class="p-syncrow-name p-mono name">{storage.folder}</span>
				<span class="p-c3 p-ell">Plain files · anything you or an agent saves</span>
			</span>
			<span class="p-syncrow-meta"><Button size="sm" variant="ghost" icon="folder-open" href={filesHref}>Open in Files</Button></span>
		</div>
		<div class="p-syncrow">
			<Icon name="box" class="p-i" />
			<span class="what">
				<span class="p-syncrow-name p-mono name">{storage.yardFolder}</span>
				<span class="p-c3 p-ell">Yard objects · {plural(storage.docs, "doc")}, {plural(storage.prototypes, "prototype")}, {plural(storage.apps, "app")} · each has a page</span>
			</span>
			<span class="p-syncrow-meta hidden-note"><span class="p-c3">Hidden in Files</span><kbd class="p-shortcut">⇧⌘.</kbd></span>
		</div>
	</div>
</section>

<style>
	.strip {
		container-type: inline-size;
	}
	.what {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		flex: 1;
	}
	.name {
		flex-shrink: 0;
	}
	/* Phone width: the path over its description, and no hotkey hint (there is no keyboard). */
	@container (max-width: 520px) {
		.rows .p-syncrow {
			align-items: flex-start;
			padding-block: var(--s1);
		}
		.what {
			flex-direction: column;
			align-items: flex-start;
			gap: 0;
		}
		.what > span {
			max-width: 100%;
			white-space: normal;
		}
		.name {
			overflow-wrap: anywhere;
		}
		.hidden-note {
			display: none;
		}
	}
	.rows {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2) var(--s4) var(--s3);
	}
</style>
