import { expect, test } from "bun:test";
import { platformKeys } from "./keys.ts";

test("a shortcut reads as the machine writes it", () => {
	const pc = (s: string) => platformKeys(s, false);
	expect(pc("⌘U")).toBe("Ctrl U");
	expect(pc("⇧⌘N")).toBe("Ctrl Shift N");
	expect(pc("⌘⌫")).toBe("Ctrl Backspace");
	expect(pc("Save (⌘S)")).toBe("Save (Ctrl S)");
	expect(pc("Open full page (⇧↵)")).toBe("Open full page (Shift Enter)");
	expect(pc("⌥↑ and ⌥↓ move through the list; ⌥⇧↓ the unread ones.")).toBe("Alt ↑ and Alt ↓ move through the list; Alt Shift ↓ the unread ones.");
	expect(pc("Add (⌘/Ctrl+Enter)")).toBe("Add (Ctrl+Enter)");
	expect(pc("No keys here")).toBe("No keys here");
	expect(platformKeys("Save (⌘S)", true)).toBe("Save (⌘S)");
});
