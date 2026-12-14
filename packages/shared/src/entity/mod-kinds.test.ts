import { describe, expect, test } from "bun:test";
import { modEntityKindDef } from "../contract/mod.ts";
import { entityKindOf } from "./kinds.ts";
import { modKindInput, registerModKind } from "./mod-kinds.ts";

describe("a mod's declared kind in the registry", () => {
	test("its label, icon, accepts, keptAs and inPlace reach entityKindOf, and the undo takes them back", () => {
		const def = modEntityKindDef({ components: ["Title"], label: "Epic", icon: "flag", contextual: false, keptAs: ["copy"], accepts: ["doc", "file"], inPlace: "doc" });
		const undo = registerModKind(modKindInput("regtest.epic", def, "ticket"));
		const kind = entityKindOf("regtest.epic")!;
		expect(kind.label).toBe("Epic");
		expect(kind.icon).toBe("flag");
		expect(kind.accepts).toEqual(["doc", "file"]);
		expect(kind.contextual).toBe(false);
		expect(kind.keptAs).toEqual(["copy"]);
		expect(kind.inPlace).toBe("doc");
		undo();
		expect(entityKindOf("regtest.epic")?.label).toBeUndefined();
	});
	test("the array form gets the defaults: its name as label, the mod's icon, contextual, link or copy", () => {
		const undo = registerModKind(modKindInput("regtest.epic-link", modEntityKindDef(["Title"]), "ticket"));
		const kind = entityKindOf("regtest.epic-link")!;
		expect(kind.label).toBe("Epic link");
		expect(kind.icon).toBe("ticket");
		expect(kind.contextual).toBe(true);
		expect(kind.keptAs).toEqual(["link", "copy"]);
		expect(kind.accepts).toEqual([]);
		undo();
	});
});
