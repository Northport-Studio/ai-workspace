import type { Component } from "svelte";

/**
 * A story is one component with the props a person can change. The shape is close to Storybook's CSF
 * (`args`, `argTypes`, named presets) so a move to Storybook later is mechanical.
 */
export type ArgType =
	| { control: "select"; options: string[]; label?: string }
	| { control: "boolean"; label?: string }
	| { control: "text"; label?: string }
	| { control: "number" | "range"; min?: number; max?: number; step?: number; label?: string }
	| { control: "icon"; label?: string }
	/** A button in the controls panel that runs `act`: it flips the boolean arg `target`. Overlays open from one. */
	| { control: "action"; target: string; label?: string };

export type Args = Record<string, string | number | boolean | null>;

export interface Story {
	/** Component name as exported from the shared UI package; also the `?c=` value. */
	component: string;
	title: string;
	/** Section id of the registry the component belongs to. */
	section: string;
	note?: string;
	/** The Svelte component the canvas renders with `args` as props. A small wrapper when the component needs a snippet or owns an overlay. */
	render: Component<any>;
	/** The arg shown as the component's text (children). */
	text?: string;
	surface?: "dark" | "deep" | "paper" | "canvas";
	/** Preview frame: a width in px, or a height for components that assume a page. */
	frame?: { width?: number; height?: number };
	argTypes: Record<string, ArgType>;
	args: Args;
	/** Named arg sets for the "All states" tab. */
	presets?: Record<string, Args>;
	/** Props that are tokens, listed in the Docs tab. */
	tokens?: string[];
}

export function defineStory(story: Story): Story {
	return story;
}

/** Every `*.story.ts` under catalog/stories, collected so the registry is not edited by hand. */
export function collectStories(): Story[] {
	const modules = import.meta.glob<{ default: Story | Story[] }>("./stories/*.story.ts", { eager: true });
	return Object.values(modules)
		.flatMap((m) => (Array.isArray(m.default) ? m.default : [m.default]))
		.sort((a, b) => a.title.localeCompare(b.title));
}

/** Query-string encoding of args that differ from the defaults: `?c=Button&variant=secondary&size=sm`. */
export function argsToParams(story: Story, args: Args): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(args)) if (value !== story.args[key]) out[key] = String(value);
	return out;
}

export function argsFromParams(story: Story, params: Pick<URLSearchParams, "get">): Args {
	const out: Args = { ...story.args };
	for (const [key, type] of Object.entries(story.argTypes)) {
		if (type.control === "action") continue;
		const raw = params.get(key);
		if (raw === null) continue;
		out[key] = type.control === "boolean" ? raw === "true" : type.control === "number" || type.control === "range" ? Number(raw) : raw;
	}
	return out;
}
