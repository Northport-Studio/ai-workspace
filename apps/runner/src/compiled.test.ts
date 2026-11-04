import { describe, expect, test } from "bun:test";
import { compiled, isCompiled, isCompiledExecPath, isCompiledUrl } from "./compiled.ts";

describe("compiled build or checkout", () => {
	test("the embedded module URLs of a compiled build", () => {
		expect(isCompiledUrl("file:///$bunfs/root/yard")).toBe(true);
		expect(isCompiledUrl("file:///B:/~BUN/root/yard.exe")).toBe(true);
		expect(isCompiledUrl("file:///B:/%7EBUN/root/yard.exe")).toBe(true);
		expect(isCompiledUrl("file:///B:/%7eBUN/root/yard.exe")).toBe(true);
		expect(isCompiledUrl("B:\\~BUN\\root\\yard.exe")).toBe(true);
	});

	test("a checkout's module URL", () => {
		expect(isCompiledUrl("file:///C:/src/ai-workspace/apps/runner/src/cli.ts")).toBe(false);
		expect(isCompiledUrl("file:///home/hen/ai-workspace/apps/runner/src/cli.ts")).toBe(false);
		expect(isCompiledUrl("file:///C:/Users/hen/~BUNDLE/cli.ts")).toBe(false);
	});

	test("the executable it runs as", () => {
		for (const bun of ["C:\\Users\\hen\\.bun\\bin\\bun.exe", "/usr/local/bin/bun", "/opt/bun-debug", "C:\\bun\\BUN.EXE"]) expect(isCompiledExecPath(bun)).toBe(false);
		for (const yard of ["C:\\Users\\hen\\AppData\\Local\\Yard\\bin\\yard.exe", "/usr/local/bin/yard"]) expect(isCompiledExecPath(yard)).toBe(true);
	});

	test("either signal is enough; a checkout run with bun is neither", () => {
		expect(isCompiled("file:///C:/src/ai-workspace/apps/runner/src/cli.ts", "C:\\Users\\hen\\AppData\\Local\\Yard\\bin\\yard.exe")).toBe(true);
		expect(isCompiled("file:///B:/~BUN/root/yard.exe", "C:\\weird\\name.exe")).toBe(true);
		expect(isCompiled("file:///C:/src/ai-workspace/apps/runner/src/cli.ts", "C:\\Users\\hen\\.bun\\bin\\bun.exe")).toBe(false);
	});

	test("these tests run from a checkout", () => {
		expect(compiled).toBe(false);
	});
});
