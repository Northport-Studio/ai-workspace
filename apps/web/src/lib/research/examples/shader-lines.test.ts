// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { mapShaderLog, preludeLines } from "./shader-lines.ts";

const USER = ["uniform float uTime;", "varying vec2 vUv;", "void main() {", "  gl_FragColor = vec4(vUv, fooo, 1.0);", "}"].join("\n");
// What three.js hands the compiler for a ShaderMaterial: a version line, precision, defines and built-ins, then the source.
const PRELUDE = ["#version 300 es", "#define varying in", "precision highp float;", "uniform mat4 viewMatrix;", "uniform vec3 cameraPosition;", "", "#define gl_FragColor pc_fragColor"];
const FINAL = [...PRELUDE, USER].join("\n");

describe("shader log lines", () => {
	test("finds the prelude by the tail", () => {
		expect(preludeLines(FINAL, USER)).toBe(PRELUDE.length);
		expect(preludeLines(FINAL + "\n\n", USER + "\n")).toBe(PRELUDE.length);
	});

	test("falls back to the first line when three rewrote the tail", () => {
		const rewritten = FINAL.replace("}", "}\n// appended");
		expect(preludeLines(rewritten, USER)).toBe(PRELUDE.length);
		expect(preludeLines(FINAL, "void other() {}")).toBeNull();
	});

	test("maps ANGLE / Mesa logs to the user's lines and quotes the line", () => {
		const log = `ERROR: 0:${PRELUDE.length + 4}: 'fooo' : undeclared identifier\nERROR: 0:${PRELUDE.length + 4}: 'constructor' : not enough data provided\n`;
		expect(mapShaderLog(log, FINAL, USER, "Fragment shader")).toBe(
			[
				"Fragment shader:",
				"ERROR: 0:4: 'fooo' : undeclared identifier",
				"    4 | gl_FragColor = vec4(vUv, fooo, 1.0);",
				"ERROR: 0:4: 'constructor' : not enough data provided",
				"    4 | gl_FragColor = vec4(vUv, fooo, 1.0);",
			].join("\n"),
		);
	});

	test("maps NVIDIA logs", () => {
		expect(mapShaderLog(`0(${PRELUDE.length + 3}) : error C0000: syntax error`, FINAL, USER)).toBe("0(3) : error C0000: syntax error\n    3 | void main() {");
	});

	test("a line in the prelude says so", () => {
		expect(mapShaderLog("ERROR: 0:2: 'x' : redefinition", FINAL, USER)).toBe("ERROR: 0:prelude line 2: 'x' : redefinition");
	});

	test("leaves the log alone without a source to compare", () => {
		expect(mapShaderLog("ERROR: 0:12: bad", null, USER)).toBe("ERROR: 0:12: bad");
		expect(mapShaderLog("ERROR: 0:12: bad", FINAL, "void other() {}")).toBe("ERROR: 0:12: bad");
	});
});
