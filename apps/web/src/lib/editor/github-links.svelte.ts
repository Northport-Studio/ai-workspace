/**
 * Links to the workspace's repositories on GitHub, drawn as chips in notes and specs. The document is not changed:
 * a link stays `[label](https://github.com/…)` in the Markdown, so it works wherever the text is read; the chip is a
 * decoration over the link, and resting on it shows the card (`lib/github/links.svelte.ts`).
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ICONS } from "@yard/shared/ui/icons.ts";
import { GITHUB_PILL_ICONS, type GithubPillKind } from "@yard/shared/ui/github-pill.ts";
import { usePeekLayer } from "#lib/github/peek-layer.ts";
import type { EditorFiles } from "./attachments.svelte.ts";

const key = new PluginKey<DecorationSet>("githubLinks");

/** The kind's glyph as a CSS mask, so the chip's icon is part of the decoration (no extra node in the text). */
const iconStyle = (kind: GithubPillKind): string => {
	const name = GITHUB_PILL_ICONS[kind];
	const filled = name === "github";
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="${filled ? "black" : "none"}" stroke="${filled ? "none" : "black"}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name]}"/></svg>`;
	return `--gh-icon: url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

function decorations(doc: PmNode, files: EditorFiles | null): DecorationSet {
	const links = files?.github;
	if (!links) return DecorationSet.empty;
	const found: Decoration[] = [];
	let open: { href: string; from: number; to: number } | null = null;
	const flush = () => {
		if (!open) return;
		const match = links.match(open.href);
		if (match) {
			const inApp = files?.githubInApp?.(open.href) ?? null;
			found.push(Decoration.inline(open.from, open.to, { class: "gh-pill gh-pill-editor", "data-gh-link": open.href, "data-gh-kind": match.ref.kind, ...(inApp ? { "data-gh-in-app": inApp } : {}), style: iconStyle(match.ref.kind as GithubPillKind) }));
		}
		open = null;
	};
	doc.descendants((node, pos) => {
		if (!node.isText) {
			if (!node.isInline) flush();
			return true;
		}
		const href = node.marks.find((mark) => mark.type.name === "link")?.attrs.href as string | undefined;
		if (open && href === open.href && open.to === pos) open.to = pos + node.nodeSize;
		else {
			flush();
			if (href) open = { href, from: pos, to: pos + node.nodeSize };
		}
		return false;
	});
	flush();
	return DecorationSet.create(doc, found);
}

/** Draws GitHub links as chips. `files` is read whenever the document changes, so it may change. */
export const githubLinkViews = (files: () => EditorFiles | null) =>
	Extension.create({
		name: "githubLinkViews",
		addProseMirrorPlugins() {
			return [
				new Plugin<DecorationSet>({
					key,
					state: {
						init: (_, state) => decorations(state.doc, files()),
						apply: (tr, old, _before, state) => (tr.docChanged || tr.getMeta(key) ? decorations(state.doc, files()) : old.map(tr.mapping, tr.doc)),
					},
					props: {
						decorations: (state) => key.getState(state),
						handleDOMEvents: {
							pointerover: (_view, event) => {
								const chip = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-gh-link]") : null;
								if (chip && (event.pointerType === "mouse" || event.pointerType === "pen")) files()?.github?.hover(chip);
								return false;
							},
							pointerout: (_view, event) => {
								const chip = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-gh-link]") : null;
								if (chip && !chip.contains(event.relatedTarget as Node | null)) files()?.github?.leave();
								return false;
							},
						},
					},
					view: (view) => {
						const links = files()?.github;
						const release = links ? usePeekLayer(links) : null;
						// The repositories arrive after the editor: draw the chips again when they do.
						const stop = links
							? $effect.root(() => {
									$effect(() => {
										void links.repos;
										queueMicrotask(() => {
											if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true));
										});
									});
								})
							: null;
						return {
							destroy: () => {
								stop?.();
								release?.();
							},
						};
					},
				}),
			];
		},
	});
