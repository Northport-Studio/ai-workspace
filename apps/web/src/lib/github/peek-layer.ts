/**
 * The hover card of a workspace's GitHub links, drawn once however many chats and editors show those links: each of
 * them asks for the layer while it is on screen, and the last one to let go removes it.
 */
import { mount, unmount } from "svelte";
import GithubPeekLayer from "./GithubPeekLayer.svelte";
import type { GithubLinks } from "./links.svelte.ts";

const layers = new Map<GithubLinks, { users: number; component: Record<string, unknown>; host: HTMLElement }>();

/** Makes sure the card can show; call the returned function when done (what an `$effect` returns). */
export function usePeekLayer(links: GithubLinks): () => void {
	let layer = layers.get(links);
	if (!layer) {
		const host = document.createElement("div");
		host.dataset.githubPeekLayer = "";
		document.body.append(host);
		layer = { users: 0, component: mount(GithubPeekLayer, { target: host, props: { links } }), host };
		layers.set(links, layer);
	}
	layer.users++;
	const release = links.use();
	let released = false;
	return () => {
		if (released) return;
		released = true;
		release();
		const current = layers.get(links);
		if (!current || --current.users > 0) return;
		links.hide();
		void unmount(current.component);
		current.host.remove();
		layers.delete(links);
	};
}
