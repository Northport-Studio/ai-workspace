/**
 * The web app, built once per release into dist/web: the runner embeds it (`yard server instance`) and the web image serves
 * it. `bun run build:web` still builds apps/web/build for the e2e tests and the demo.
 */
import { cpSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { dist, root, run } from "./common.ts";

export const webDir = () => dist("web");
const built = (dir: string) => existsSync(join(dir, "200.html"));

export function buildWeb(): string {
	run(["bun", "run", "build:web"]);
	const out = webDir();
	rmSync(out, { recursive: true, force: true });
	cpSync(join(root, "apps", "web", "build"), out, { recursive: true });
	console.log(`web app in ${out}`);
	return out;
}

/** dist/web, built first when it is missing (or always with `rebuild`). */
export function ensureWeb(rebuild = false): string {
	return !rebuild && built(webDir()) ? webDir() : buildWeb();
}
