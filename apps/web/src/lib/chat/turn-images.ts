/**
 * The pictures a turn made, as paths, for the gallery under its reply: those its text names (in a sentence, as code or
 * as a link), the image files it wrote, and those its commands wrote (`yard-shot … -o uploads/today.png`). Pure: which
 * of them exist is the caller's to check (`fileHref`).
 */
import { previewKind } from "#lib/files/preview-kind.ts";
import { splitCommand } from "./feed.ts";

/** A gallery stays a set to look through, not a dump. */
const MAX_IMAGES = 24;

const EXT = String.raw`\.(?:png|jpe?g|gif|webp|avif|bmp)`;
/** A path ending in a picture's extension, after a space or an opening mark: never the tail of a URL. */
const IN_TEXT = new RegExp(String.raw`(?:^|[\s(\[<"'\`])((?:~|\.{1,2})?\/?[\w@~+-][\w.@~/+-]*${EXT})(?=$|[\s)\]>"'\`,;:.!?])`, "gim");
/** What a command writes to: `-o file`, `--output=file`, `--out file`, `--screenshot=file`. */
const OUTPUT = new RegExp(String.raw`(?:^|\s)(?:-o|--output|--out|--screenshot)(?:\s+|=)("[^"]+"|'[^']+'|\S+)`, "g");

const unquote = (word: string) => word.replace(/^(["'])(.*)\1$/, "$2");

/** The text without its fenced code: a command or log in a fence is not something the turn shows. */
const withoutFences = (text: string) => text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "");

export function turnImages(text: string, steps: { kind: string; detail?: string }[] = []): string[] {
	const found: string[] = [];
	const add = (path: string) => {
		if (previewKind(path) === "image" && !found.includes(path)) found.push(path);
	};
	for (const step of steps) {
		if (!step.detail) continue;
		if (step.kind === "edit") add(step.detail);
		if (step.kind !== "run") continue;
		const { folder, commands } = splitCommand(step.detail);
		for (const command of commands) {
			for (const match of command.matchAll(OUTPUT)) {
				const path = unquote(match[1]!);
				// Relative to the folder the command ran in, when it said one.
				add(folder && !/^[~/]/.test(path) ? `${folder.path.replace(/\/+$/, "")}/${path.replace(/^(\.\/)+/, "")}` : path);
			}
		}
	}
	for (const match of withoutFences(text).matchAll(IN_TEXT)) add(match[1]!.replace(/^(\.\/)+/, ""));
	return found.slice(0, MAX_IMAGES);
}
