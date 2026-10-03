/**
 * How file trees are shown on this browser: hidden files (any path with a part that starts with a dot: `.claude/`,
 * `.bun/`, `.gitignore`) are left out unless asked for. Only a view filter: such files are still there, still open
 * from a link, and can be dragged and searched once shown.
 */
const KEY = "yard:files-hidden";

/** A dotfile, or anything inside a dot-folder. */
export const isHidden = (path: string): boolean => path.split("/").some((part) => part.startsWith("."));

function stored(): boolean {
	try {
		return localStorage.getItem(KEY) === "shown";
	} catch {
		return false;
	}
}

class FileViewOptions {
	showHidden = $state(typeof localStorage === "undefined" ? false : stored());

	setShowHidden(value: boolean): void {
		this.showHidden = value;
		try {
			localStorage.setItem(KEY, value ? "shown" : "hidden");
		} catch {
			// Not remembered, then.
		}
	}

	/** The files a tree lists, in their order. */
	visible(files: readonly string[]): string[] {
		return this.showHidden ? [...files] : files.filter((file) => !isHidden(file));
	}
}

export const fileView = new FileViewOptions();
