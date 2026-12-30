/**
 * A template's seed site (O45): a folder under `templates/` whose `template.json` names the files of a static page and
 * the parts of Pane it needs (`copy`). A project made from such a template gets the page in its home, under the
 * repository folder the template names (`repo`), once its computer is set up. The Client website template seeds the
 * Northport Studio page this way.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import type { AppDeps } from "../deps.ts";

const ROOT = join(import.meta.dir, "..", "..", "..", "..");
const TEMPLATES_DIR = join(ROOT, "templates");
const PANE_DIR = join(ROOT, "packages", "pane");
const TEXT = new Set([".html", ".css", ".js", ".ts", ".json", ".svg", ".txt", ".md"]);

export interface TemplateSite {
	name: string;
	repo: string;
	entry: string;
	files: string[];
	copy: { from: string; to: string }[];
	hosting?: { kind: string; root: string };
}

export interface SiteFile {
	path: string;
	content: string;
	encoding: "utf8" | "base64";
}

/** The `template.json` of `templates/<name>`. */
export function readTemplateSite(name: string, dir = TEMPLATES_DIR): TemplateSite {
	return JSON.parse(readFileSync(join(dir, name, "template.json"), "utf8")) as TemplateSite;
}

const filesUnder = (path: string): string[] =>
	statSync(path).isDirectory() ? readdirSync(path).sort().flatMap((entry) => filesUnder(join(path, entry))) : [path];

const fileOf = (abs: string, path: string): SiteFile => {
	const text = TEXT.has(extname(abs).toLowerCase());
	const bytes = readFileSync(abs);
	return { path, content: text ? bytes.toString("utf8") : bytes.toString("base64"), encoding: text ? "utf8" : "base64" };
};

/** Every file the site writes, with paths in the project's home (`<repo>/…`): its own files, then the copies of Pane. */
export function templateSiteFiles(name: string, dirs = { templates: TEMPLATES_DIR, pane: PANE_DIR }): SiteFile[] {
	const site = readTemplateSite(name, dirs.templates);
	const own = site.files.map((file) => fileOf(join(dirs.templates, name, file), `${site.repo}/${file}`));
	const copies = site.copy.flatMap(({ from, to }) => {
		if (!from.startsWith("@yard/pane/")) return [];
		const source = join(dirs.pane, from.slice("@yard/pane/".length));
		if (!existsSync(source)) return [];
		const isDir = statSync(source).isDirectory();
		return filesUnder(source).map((abs) => fileOf(abs, isDir ? `${site.repo}/${to}/${relative(source, abs)}` : `${site.repo}/${to}`));
	});
	return [...own, ...copies];
}

/** Writes the site into the project's home on its computer. */
export async function seedTemplateSite(links: Pick<AppDeps["links"], "call">, runnerId: string, workspaceId: string, name: string): Promise<number> {
	const root = { workspaceId, scope: "workspace" as const };
	const files = templateSiteFiles(name);
	for (const f of files) await links.call(runnerId, "fs.write", { root, path: f.path, content: f.content, encoding: f.encoding }, { timeoutMs: 60_000 });
	return files.length;
}
