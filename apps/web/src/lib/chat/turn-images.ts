/** Image outputs mentioned by a turn or its tools, for the reply's gallery. */
import { previewKind } from "#lib/files/preview-kind.ts";
import { splitCommand } from "./feed.ts";

export function turnImages(text: string, steps: readonly { kind: string; detail?: string }[] = []): string[] {
	const found = new Set<string>();
	const add = (path: string) => {
		const clean = path.replace(/^(\.\/)+/, "");
		if (previewKind(clean) === "image") found.add(clean);
	};
	for (const step of steps) {
		if (!step.detail) continue;
		if (step.kind === "edit") add(step.detail);
		if (step.kind !== "run") continue;
		const { folder, commands } = splitCommand(step.detail);
		for (const command of commands) for (const match of command.matchAll(/(?:^|\s)(?:-o|--output|--out|--screenshot)(?:\s+|=)("[^"]+"|'[^']+'|\S+)/g)) {
			const path = match[1]!.replace(/^(["'])(.*)\1$/, "$2");
			add(folder && !/^[~/]/.test(path) ? `${folder.path.replace(/\/+$/, "")}/${path}` : path);
		}
	}
	const prose = text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "");
	for (const match of prose.matchAll(/(?:^|[\s([<"'`])((?:~|\.{1,2})?\/?[\w@~+-][\w.@~/+-]*\.(?:png|jpe?g|gif|webp|avif|bmp))(?=$|[\s)\]>"'`,;:.!?])/gim)) add(match[1]!);
	return [...found].slice(0, 24);
}
