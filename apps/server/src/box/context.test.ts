import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boxToolFile } from "./context.ts";

const BOX_DIR = join(import.meta.dir, "../../../../docker/box");

/** The files a Dockerfile copies out of the build context (a `COPY --from=…` takes them from an image instead). */
function copied(dockerfile: string): string[] {
	const text = readFileSync(join(BOX_DIR, dockerfile), "utf8").replace(/\\r?\n/g, " ");
	const names: string[] = [];
	for (const line of text.split("\n")) {
		const copy = /^\s*COPY\s+(.*)$/i.exec(line);
		if (!copy) continue;
		const parts = copy[1]!.trim().split(/\s+/);
		if (parts.some((p) => p.startsWith("--from="))) continue;
		names.push(...parts.filter((p) => !p.startsWith("--")).slice(0, -1));
	}
	return names;
}

describe("the embedded box build context", () => {
	// A file the Dockerfile copies but context.ts does not embed fails the build of yard-box with
	// "failed to compute cache key: … not found" on every runner that has no checkout.
	for (const dockerfile of ["Dockerfile", "Dockerfile.gpu", "Dockerfile.docker"]) {
		test(`carries every file ${dockerfile} copies in`, () => {
			for (const name of copied(dockerfile)) expect(boxToolFile(name), `${name} is copied by ${dockerfile} but missing from BOX_FILES in context.ts`).not.toBeNull();
		});
	}

	test("reads the Dockerfile's COPY line", () => {
		expect(copied("Dockerfile")).toContain("yard-bun.sh");
	});
});
