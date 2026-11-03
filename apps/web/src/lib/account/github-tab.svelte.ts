import { onMount } from "svelte";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { githubResultText } from "#lib/format/github.ts";
import { GithubState } from "#lib/state/github.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Account → GitHub: the connection, and what GitHub's redirect came back with. Call while the tab starts. */
export function githubTab() {
	const github = new GithubState();

	onMount(() => {
		void github.loadMe();
		// GitHub sends the browser back here with `?github=connected|failed`.
		const result = page.url.searchParams.get("github");
		if (result) {
			const message = githubResultText(result);
			if (message) toasts.show(message.text, message.tone);
			// Once said, the result leaves the address; the dialog stays on this tab.
			const url = new URL(page.url.href);
			url.searchParams.delete("github");
			void goto(`${url.pathname}${url.search}${url.hash}`, { replace: true, reset: false });
		}
	});

	return { github };
}
