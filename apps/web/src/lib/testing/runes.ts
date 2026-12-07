/*
 * Lets `bun test` load `*.svelte.ts` modules: their runes (`$state`, `$derived`) are compiled with Svelte's own
 * compiler, as Vite does for the app. `bunfig.toml` preloads it for every test file, so a static import works too.
 */
import { compileModule } from "svelte/compiler";

/** The part of `Bun` used here. Typed by hand: importing "bun" would load bun's types into the web app's program. */
interface BunRuntime {
	plugin(plugin: { name: string; setup(build: { onLoad(options: { filter: RegExp }, load: (args: { path: string }) => Promise<{ contents: string; loader: "js" }>): void }): void }): void;
	file(path: string): { text(): Promise<string> };
	Transpiler: new (options: { loader: "ts" }) => { transformSync(code: string): string };
}

const { Bun } = globalThis as unknown as { Bun: BunRuntime };
const transpiler = new Bun.Transpiler({ loader: "ts" });

Bun.plugin({
	name: "svelte-runes",
	setup(build) {
		build.onLoad({ filter: /\.svelte\.ts$/ }, async ({ path }) => {
			const js = transpiler.transformSync(await Bun.file(path).text());
			return { contents: compileModule(js, { filename: path, generate: "client" }).js.code, loader: "js" };
		});
	},
});
