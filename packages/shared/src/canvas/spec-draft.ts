/**
 * "Write a spec from what is picked": the spec a board's agent starts from, and what it is asked. A prototype comes
 * in whole (its kept screens as pictures, their open comments as notes) unless single screens were left out; docs come
 * as their text. The skeleton is saved at once as a spec block under Specs; the agent then writes it out in that file.
 */
import { slugify } from "./docs.ts";
import { isKept, type PrototypeComment, type PrototypeScreen } from "./model.ts";
import { roundDir } from "./prototype.ts";

export interface SpecDraftPrototype {
	title: string;
	dir: string;
	round: number;
	/** The screens it reads: kept ones, less any left out. */
	screens: readonly PrototypeScreen[];
	comments: readonly PrototypeComment[];
}

export interface SpecDraftInput {
	/** What the person asked for, the spec's first words. */
	ask: string;
	docs: readonly { title: string; sections?: readonly string[] }[];
	prototypes: readonly SpecDraftPrototype[];
	/** Other files and blocks it reads, by title. */
	files: readonly string[];
}

const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");
const line = (text: string) => text.replace(/\s+/g, " ").trim();

/** A prototype's screens as a spec reads it: the kept ones, in order; the capture of today is not a screen to build. */
export const specScreens = (screens: readonly PrototypeScreen[]): PrototypeScreen[] => screens.filter((screen) => isKept(screen) && !screen.capture);

/** The open comments of a screen: what is still to change, by whom. */
const openComments = (comments: readonly PrototypeComment[], screen: string) => comments.filter((c) => c.screen === screen && !c.usedInRound && !c.replyTo && !c.agent);

/** A title for the spec from what was asked: its first sentence, short. */
export function specTitle(ask: string, fallback = "Spec"): string {
	const first = line(ask.split(/[.\n]/)[0] ?? "");
	return (first.length > 70 ? `${first.slice(0, 67).replace(/\s+\S*$/, "")}…` : first) || fallback;
}

/** The file the spec is saved as: `<slug>.md`, under Specs. */
export const specFileName = (title: string): string => `${slugify(title, "spec")}.md`;

/** What a draft is called: its ask, else what it reads first (a prototype, a doc). */
export const draftTitle = (input: SpecDraftInput): string => specTitle(input.ask || input.prototypes[0]?.title || input.docs[0]?.title || "");

/** The skeleton a draft starts from: goal, the screens as pictures with their open comments, and an acceptance list. */
export function specDraftMarkdown(input: SpecDraftInput): string {
	const title = draftTitle(input);
	const out = [`# ${title}`, "", `**Goal.** ${line(input.ask) || (input.prototypes[0] ? `Build what the prototype “${input.prototypes[0].title}” shows.` : "What should be built, and why.")}`, ""];
	const sources = [...input.docs.map((d) => (d.sections?.length ? `${d.title} (${d.sections.join(", ")})` : `${d.title} (whole doc)`)), ...input.prototypes.map((p) => `${p.title} (round ${p.round}, ${p.screens.length} screen${p.screens.length === 1 ? "" : "s"})`), ...input.files];
	if (sources.length) out.push(`Written from ${sources.join(", ")}.`, "");
	const screens = input.prototypes.flatMap((p) => p.screens.map((screen) => ({ p, screen })));
	if (screens.length) {
		out.push("## Screens", "");
		for (const { p, screen } of screens) {
			out.push(`### ${p.title} › ${screen.name}`, "", `![${screen.name.replace(/[[\]]/g, "")}](${encodePath(screen.image)})`, "");
			const comments = openComments(p.comments, screen.id);
			if (comments.length) out.push("Still to change:", "", ...comments.map((c) => `- ${line(c.text)}${c.author ? ` (${c.author})` : ""}`), "");
		}
	}
	out.push("## Acceptance", "", ...(screens.length ? screens.map(({ p, screen }) => `- [ ] ${p.title} › ${screen.name} works as its screen shows`) : ["- [ ] It does what the goal says"]), "");
	return out.join("\n");
}

/** What the agent that writes the draft is told: where the spec is, what it reads, and how it should read. */
export function specDraftMessage(input: SpecDraftInput & { file: string }): string {
	const lines = [
		`Write a spec in \`${input.file}\`: the file is there already, with a skeleton made from what was picked. Replace the skeleton with the spec, in the same file, as you go.`,
		"",
		`What it is for: ${line(input.ask) || "see the docs it reads"}`,
		"",
		"Keep this shape: a `# Title`, a **Goal.** paragraph, the screens as pictures (keep their paths), what each screen must do, and an `## Acceptance` checklist (`- [ ]`) a reviewer can tick.",
	];
	if (input.docs.length) lines.push("", `Read these docs, given as context: ${input.docs.map((d) => `“${d.title}”${d.sections?.length ? ` (only ${d.sections.map((s) => `“${s}”`).join(", ")})` : ""}`).join(", ")}.`);
	for (const p of input.prototypes) {
		lines.push("", `The prototype “${p.title}” (round ${p.round}, in \`${roundDir(p.dir, p.round)}/\`) comes in whole: its ${p.screens.length} kept screen${p.screens.length === 1 ? "" : "s"} as pictures, their comments as notes. Screens not listed in the skeleton were left out: do not write them in.`);
	}
	if (input.files.length) lines.push("", `Also read: ${input.files.join(", ")}.`);
	lines.push("", "Change nothing else: not the docs, not the prototypes.");
	return lines.join("\n");
}
