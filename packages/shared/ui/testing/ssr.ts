/*
 * Server-renders shared components under `bun test`, with no browser: `.svelte` files are compiled with Svelte's own
 * compiler (`generate: "server"`), `.svelte.ts` runes too, and a Vite `?url` import becomes its file name. Import this
 * module first, then the components with `await import(…)`, and render them with `html()`.
 *
 *   import { html, text } from "../testing/ssr.ts";
 *   const { default: Button } = await import("../Button.svelte");
 *   expect(await html(Button, { variant: "primary", children: text("Save") })).toContain("p-btn primary");
 */
import { plugin } from "bun";
import { readFileSync } from "node:fs";
import { compile, compileModule } from "svelte/compiler";

const transpiler = new Bun.Transpiler({ loader: "ts" });

plugin({
	name: "shared-ui-ssr",
	setup(build) {
		build.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path.replace(/\?url$/, ""), namespace: "asset-url" }));
		build.onLoad({ filter: /.*/, namespace: "asset-url" }, (args) => ({ contents: `export default ${JSON.stringify(`/${args.path.split("/").pop()}`)};`, loader: "js" }));
		build.onLoad({ filter: /\.svelte$/ }, (args) => ({ contents: compile(readFileSync(args.path, "utf8"), { filename: args.path, generate: "server" }).js.code, loader: "js" }));
		build.onLoad({ filter: /\.svelte\.ts$/ }, (args) => ({
			contents: compileModule(transpiler.transformSync(readFileSync(args.path, "utf8")), { filename: args.path, generate: "server" }).js.code,
			loader: "js",
		}));
	},
});

const { render } = await import("svelte/server");
const { createRawSnippet } = await import("svelte");

/** A snippet that renders plain text in a span: a component's `children`. */
export const text = (s: string) => createRawSnippet(() => ({ render: () => `<span>${s}</span>` }));

/** The component's server-rendered markup, with Svelte's hydration comments taken out. */
// biome-ignore lint/suspicious/noExplicitAny: any component
export function html(component: any, props: Record<string, unknown> = {}): string {
	return render(component, { props }).body.replace(/<!--[^>]*-->/g, "");
}

/** The compiler's warnings for a component file (a11y and others): a port must have none. */
export function warnings(path: string): string[] {
	return compile(readFileSync(path, "utf8"), { filename: path, generate: "server" }).warnings.map((w) => `${w.code}: ${w.message}`);
}
