/**
 * Importing items from a pasted sheet (W23): what the plan mod's sprint-sheet import becomes in Items. The preview
 * reads the header the way the API does (`POST /projects/{project}/items/import`: `title`/`name`/`summary`, `kind`,
 * `priority`, `due`, `assignee`), so the dialog shows what will be made before it is; the API still decides per row.
 */
import type { ItemsImport, ItemsImportResult } from "@yard/shared/contract";

export interface ImportDeps {
	importItems(project: string, body: ItemsImport): Promise<ItemsImportResult>;
	notify?: (text: string, tone?: "default" | "error") => void;
}

export interface ImportPreview {
	separator: "tab" | "comma";
	/** The columns the API reads, by their header; the rest are left out. */
	columns: { title: string | null; kind: string | null; priority: string | null; due: string | null; assignee: string | null };
	ignored: string[];
	/** The first rows, as the API would read their title. */
	sample: string[];
	rows: number;
	/** Why nothing can be imported; null when it can. */
	problem: string | null;
}

const TITLE_NAMES = ["title", "name", "summary"];
const KNOWN = ["kind", "priority", "due", "assignee"] as const;

/** One line split on its separator, quotes kept around a value with the separator in it. */
export function splitRow(line: string, sep: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quoted = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i]!;
		if (ch === '"') {
			if (quoted && line[i + 1] === '"') {
				cur += '"';
				i++;
			} else quoted = !quoted;
		} else if (ch === sep && !quoted) {
			out.push(cur.trim());
			cur = "";
		} else cur += ch;
	}
	out.push(cur.trim());
	return out;
}

/** What a pasted sheet would import. */
export function previewImport(text: string, sampleSize = 5): ImportPreview {
	const lines = text.split(/\r?\n/).filter((line) => line.trim());
	const separator = (lines[0] ?? "").includes("\t") ? "tab" : "comma";
	const sep = separator === "tab" ? "\t" : ",";
	const header = splitRow(lines[0] ?? "", sep).map((cell) => cell.toLowerCase());
	const titleAt = header.findIndex((cell) => TITLE_NAMES.includes(cell));
	const at = (name: string) => header.indexOf(name);
	const columns: ImportPreview["columns"] = { title: titleAt >= 0 ? header[titleAt]! : null, kind: null, priority: null, due: null, assignee: null };
	for (const name of KNOWN) columns[name] = at(name) >= 0 ? name : null;
	const used = new Set([columns.title, ...KNOWN.map((name) => columns[name])].filter(Boolean));
	const rows = lines.slice(1);
	const problem = !lines.length ? "Paste a sheet with a header row." : titleAt < 0 ? "The header needs a title column (title, name or summary)." : !rows.length ? "There are no rows under the header." : rows.length > 500 ? "At most 500 rows at once." : null;
	return {
		separator,
		columns,
		ignored: header.filter((cell) => cell && !used.has(cell)),
		sample: titleAt < 0 ? [] : rows.slice(0, sampleSize).map((line) => splitRow(line, sep)[titleAt] ?? ""),
		rows: rows.length,
		problem,
	};
}

export class ImportState {
	text = $state("");
	withCycle = $state(false);
	cycleName = $state("");
	startsOn = $state("");
	endsOn = $state("");
	busy = $state(false);
	error = $state<string | null>(null);
	result = $state.raw<ItemsImportResult | null>(null);

	constructor(
		private readonly project: () => string | null,
		private readonly deps: ImportDeps,
	) {}

	get preview(): ImportPreview {
		return previewImport(this.text);
	}

	get cycleProblem(): string | null {
		if (!this.withCycle) return null;
		if (!this.cycleName.trim()) return "Name the cycle.";
		if (!this.startsOn || !this.endsOn) return "Give the cycle its dates.";
		if (this.endsOn < this.startsOn) return "The cycle ends before it starts.";
		return null;
	}

	get ready(): boolean {
		return !this.busy && !!this.project() && !this.preview.problem && !this.cycleProblem;
	}

	reset(): void {
		this.text = "";
		this.withCycle = false;
		this.cycleName = "";
		this.startsOn = "";
		this.endsOn = "";
		this.error = null;
		this.result = null;
	}

	async submit(): Promise<ItemsImportResult | null> {
		const project = this.project();
		if (!project || !this.ready) return null;
		this.busy = true;
		this.error = null;
		try {
			const body: ItemsImport = { text: this.text, ...(this.withCycle ? { cycle: { name: this.cycleName.trim(), startsOn: this.startsOn, endsOn: this.endsOn } } : {}) };
			const result = await this.deps.importItems(project, body);
			this.result = result;
			const made = result.created.length;
			this.deps.notify?.(`Imported ${made} ${made === 1 ? "item" : "items"}${result.skipped.length ? `, skipped ${result.skipped.length}` : ""}`);
			return result;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
			return null;
		} finally {
			this.busy = false;
		}
	}
}
