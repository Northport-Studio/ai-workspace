<!--
	All versions of a file (A34), over the inspector's last five: the Files page opens it from the inspector's history.
	What it shows and restores is `DocHistoryState`.
-->
<script lang="ts">
	import { Modal } from "@yard/shared/ui";
	import DocHistory from "#lib/library/DocHistory.svelte";
	import type { DocHistoryState } from "#lib/library/doc-history.svelte.ts";

	interface Props {
		/** The file whose versions are shown. */
		path: string;
		history: DocHistoryState;
		runHref: (run: string) => string;
		/** A version was restored: what shows the file reads it again. */
		onrestored: () => Promise<unknown>;
		onclose: () => void;
	}

	let { path, history, runHref, onrestored, onclose }: Props = $props();
</script>

<Modal label="Version history" width={960} height={620} {onclose}>
	<DocHistory
		title={path.split("/").pop() ?? path}
		versions={history.versions}
		truncated={history.truncated}
		loading={history.loading}
		error={history.error}
		outdated={history.outdated}
		open={history.open}
		content={history.content}
		contentLoading={history.contentLoading}
		contentError={history.contentError}
		confirm={history.confirm}
		busy={history.busy}
		{runHref}
		onpick={(id) => void history.show(id)}
		onrestore={(id) => history.askRestore(id)}
		onconfirm={() => void history.restore().then(onrestored)}
		oncancel={() => history.cancelRestore()}
		{onclose}
	/>
</Modal>
