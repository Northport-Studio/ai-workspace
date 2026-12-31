<script lang="ts">
	/* One file of an example, read-only, highlighted: the repo's code preview (FilePreview) with highlight.js lines. */
	import { FilePreview, type FilePreviewText } from "@yard/shared/ui";
	import { highlightLines } from "#lib/code/highlight.ts";

	interface Props {
		path: string;
		/** Its text; undefined while it is read. */
		text: string | undefined;
	}

	let { path, text }: Props = $props();

	let lines = $state<{ key: string; lines: string[] } | null>(null); // ui-state: the highlighted lines of the text shown

	$effect(() => {
		const code = text;
		const key = `${path}\n${code ?? ""}`;
		if (code === undefined) return;
		let gone = false;
		highlightLines(code, path).then(
			(out) => !gone && (lines = { key, lines: out }),
			() => {},
		);
		return () => {
			gone = true;
		};
	});

	const preview = $derived<FilePreviewText>(
		text === undefined
			? { status: "loading", text: "", truncated: false }
			: { status: "ready", text, truncated: false, lines: lines?.key === `${path}\n${text}` ? lines.lines : undefined },
	);
</script>

<div class="src" data-example-source={path}>
	<FilePreview kind="code" name={path} mode="block" text={preview} scroll />
</div>

<style>
	.src {
		display: flex;
		flex-direction: column;
		max-height: 280px;
		min-height: 120px;
	}
</style>
