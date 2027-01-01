/**
 * Pane (`@yard/pane`) is vendored as the workspace package packages/pane (decision D7: no git pin, no link).
 *
 *   bun run scripts/pane.ts verify   the package, its CSS exports, and the workspace dependency are in place
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const pane = join(root, "packages/pane");
/** The exports the token bridge (packages/shared/ui/tokens.css) and the apps load. */
const REQUIRED = ["./pane.css", "./tokens-auto.css", "./tokens.css", "./fonts.css", "./icons.svg", "./themes/*"];
/** Packages that import Pane, with the dependency they must declare. */
const DEPENDENTS = ["packages/shared"];

function readJson(path: string): Record<string, any> {
	return JSON.parse(readFileSync(path, "utf8"));
}

export function verify(): string[] {
	const problems: string[] = [];
	const manifestPath = join(pane, "package.json");
	if (!existsSync(manifestPath)) return ["packages/pane/package.json is missing"];
	const manifest = readJson(manifestPath);
	if (manifest.name !== "@yard/pane") problems.push(`packages/pane is named ${manifest.name}, not @yard/pane`);
	const exports: Record<string, string> = manifest.exports ?? {};
	for (const key of REQUIRED) {
		const target = exports[key];
		if (!target) {
			problems.push(`@yard/pane does not export ${key}`);
			continue;
		}
		const file = key.endsWith("/*") ? target.slice(0, -2) : target;
		if (!existsSync(join(pane, file))) problems.push(`@yard/pane export ${key} points at missing ${file}`);
	}
	for (const dir of DEPENDENTS) {
		const deps = readJson(join(root, dir, "package.json")).dependencies ?? {};
		if (deps["@yard/pane"] !== "workspace:*") problems.push(`${dir}/package.json lacks "@yard/pane": "workspace:*"`);
		if (!existsSync(join(root, dir, "node_modules/@yard/pane/package.json"))) problems.push(`${dir} has no installed @yard/pane: run bun install`);
	}
	return problems;
}

if (import.meta.main) {
	const [command] = process.argv.slice(2);
	if (command !== "verify") {
		console.error("usage: bun run scripts/pane.ts verify");
		process.exit(2);
	}
	const problems = verify();
	for (const p of problems) console.error(`✗ ${p}`);
	if (problems.length) process.exit(1);
	console.log(`pane ok: @yard/pane ${readJson(join(pane, "package.json")).version}, workspace package with its CSS exports`);
}
