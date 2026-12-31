/**
 * Fixture for the Research example viewer's stories: a 3D scene made in code (boxes and lights, no files to load),
 * a material playground, a shader with a mistake in it, and a `web` example of two HUD styles as plain HTML. Nothing
 * is fetched: every file's text is inline and the scene is a `SceneBuilder`.
 */
import type { ExampleView } from "#lib/research/examples/manifest.ts";
import type { SceneBuilder } from "#lib/research/examples/stage.ts";

/** A grid of boxes on a floor under a ring of coloured point lights, swaying (the "lantern sway" clip). */
export const buildLightsScene: SceneBuilder = (THREE, params) => {
	const root = new THREE.Group();
	const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.85 })); // tokens-allow: fixture scene colour (three.js reads numbers, not the theme)
	floor.rotation.x = -Math.PI / 2;
	root.add(floor);
	const boxMaterial = new THREE.MeshStandardMaterial({ color: 0xc8c2b8, roughness: 0.55, metalness: 0.05 }); // tokens-allow: fixture scene colour
	for (let x = -3; x <= 3; x++) {
		for (let z = -3; z <= 3; z++) {
			const h = 0.4 + ((x * 7 + z * 13 + 49) % 5) * 0.28;
			const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, h, 0.7), boxMaterial);
			box.position.set(x * 1.4, h / 2, z * 1.4);
			root.add(box);
		}
	}
	root.add(new THREE.HemisphereLight(0x8899bb, 0x202020, 0.35)); // tokens-allow: fixture scene light colours
	const sun = new THREE.DirectionalLight(0xffffff, 0.6); // tokens-allow: fixture scene light colour
	sun.position.set(4, 8, 3);
	root.add(sun);

	const lanterns = new THREE.Group();
	lanterns.name = "lanterns";
	const tones = [0xff8a3d, 0x4fb0ff, 0x7dd87d, 0xf05a7e]; // tokens-allow: fixture light colours
	const lights: InstanceType<typeof THREE.PointLight>[] = [];
	for (let i = 0; i < 64; i++) {
		const tone = tones[i % tones.length]!;
		const a = (i / 64) * Math.PI * 2 * 3;
		const r = 1.5 + (i % 8) * 0.6;
		const light = new THREE.PointLight(tone, 3, 3.2, 2);
		light.position.set(Math.cos(a) * r, 1.4 + (i % 3) * 0.35, Math.sin(a) * r);
		const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: tone }));
		light.add(bulb);
		lanterns.add(light);
		lights.push(light);
	}
	root.add(lanterns);

	const sway = new THREE.AnimationClip("Lantern sway", 6, [
		new THREE.NumberKeyframeTrack("lanterns.rotation[y]", [0, 3, 6], [0, Math.PI / 3, 0]),
		new THREE.NumberKeyframeTrack("lanterns.position[y]", [0, 1.5, 3, 4.5, 6], [0, 0.25, 0, 0.25, 0]),
	]);

	const update = (p: Record<string, unknown>) => {
		const count = Math.round(Number(p.lights ?? 32));
		const range = Number(p.range ?? 3.2);
		const deferred = p.pipeline === "deferred";
		lights.forEach((l, i) => {
			l.visible = i < count;
			l.distance = range;
			// The deferred side draws its lights a touch harder: a stand-in for its different falloff.
			l.intensity = deferred ? 4 : 3;
		});
		boxMaterial.roughness = Number(p.roughness ?? 0.55);
	};
	update(params);
	return { root, clips: [sway], update };
};

const HUD_CSS = `body { margin: 0; font: 14px system-ui, sans-serif; }
.frame { position: relative; height: 100vh; min-height: 320px; overflow: hidden;
  background: radial-gradient(circle at 70% 30%, #fff7d6, #f4c95d 35%, #8a5a2b 80%); } /* tokens-allow: fixture game frame, a bright sky */
.hud { position: absolute; left: 16px; right: 16px; bottom: 16px; display: flex; gap: 12px; align-items: center;
  padding: 10px 14px; border-radius: 10px; }
.hud b { font-size: 22px; }
.bar { flex: 1; height: 8px; border-radius: 4px; background: rgba(0,0,0,.2); overflow: hidden; }
.bar i { display: block; height: 100%; width: 70%; background: var(--accent); }
`;

const HUD_JS = `const root = document.documentElement;
yard.on("data", (d) => {
  const p = (d && d.params) || {};
  root.style.setProperty("--accent", p.accent || "#3dd68c");
  root.style.setProperty("--plate", String(p.plate ?? 0.6));
  document.body.classList.toggle("outlined", !!p.outline);
  document.querySelectorAll("[data-hp]").forEach((el) => (el.textContent = String(Math.round((p.health ?? 70)))));
  document.querySelectorAll(".bar i").forEach((el) => (el.style.width = (p.health ?? 70) + "%"));
});
`;

const page = (title: string, style: string) => `<!doctype html>
<html><head><title>${title}</title><link rel="stylesheet" href="hud.css"><style>${style}</style></head>
<body><div class="frame"><div class="hud"><span>HP</span><b data-hp>70</b><div class="bar"><i></i></div><span>Ammo 24</span></div></div>
<script src="hud.js"></script></body></html>`;

// tokens-allow: fixture HUD styles inside a sandboxed page, which cannot read the app's theme
const PLATE = page("Dark plate", ".hud { color: #fff; background: rgba(12,14,20,var(--plate)); } body.outlined .hud { box-shadow: 0 0 0 2px #000; }");
// tokens-allow: fixture HUD styles inside a sandboxed page
const OUTLINE = page("Outlined text", ".hud { color: #fff; text-shadow: 0 0 3px #000, 0 0 1px #000; } body.outlined .hud b { -webkit-text-stroke: 1px #000; }");

const BROKEN_FRAG = `uniform float uTime;
uniform vec3 uTint;
uniform float uBands;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  float band = step(0.5, fract(vUv.y * uBands + uTime * 0.2));
  vec3 base = mix(uTint, vec3(1.0), band * 0.35)
  gl_FragColor = vec4(base * (0.4 + 0.6 * max(dot(vNormal, normalize(vec3(0.4, 0.8, 0.5))), 0.0)), 1.0);
}
`;

export const SCENE_EXAMPLE: ExampleView = {
	id: "exm_lights",
	madeBy: "agent · run 2306",
	manifest: {
		kind: "scene",
		title: "64 lights, two pipelines",
		summary: "The same 64-light scene drawn with Forward+ (clustered) and deferred shading, to compare their frame cost on a mid-range laptop.",
		entry: "scene.js",
		params: [
			{ key: "lights", label: "Lights", type: "number", default: 64, min: 1, max: 64, step: 1 },
			{ key: "range", label: "Light range", type: "number", default: 3.2, min: 0.5, max: 6, step: 0.1, unit: "m" },
			{ key: "roughness", type: "number", default: 0.55, min: 0, max: 1, step: 0.05 },
		],
		measurements: [
			{ label: "Frame", value: 11.2, unit: "ms", variant: "forward", better: "lower" },
			{ label: "Frame", value: 14.8, unit: "ms", variant: "deferred", better: "lower" },
			{ label: "GPU memory", value: 96, unit: "MB", variant: "forward" },
			{ label: "GPU memory", value: 212, unit: "MB", variant: "deferred" },
			{ label: "Speed-up", value: 1.3, unit: "×" },
		],
		measured: { device: "M2 MacBook Air, Chrome 131", run: "run 2306", at: "2026-12-29" },
		citations: [
			{ source: 2, title: "Clustered shading (Olsson et al.)", where: "Details ¶3" },
			{ source: 5, title: "three.js forward renderer notes", where: "Verdict" },
		],
		variants: [
			{ id: "forward", label: "Forward+", params: { pipeline: "forward" } },
			{ id: "deferred", label: "Deferred", params: { pipeline: "deferred" } },
		],
	},
	files: [
		{ path: "scene.js", size: 2140, text: "// The scene is made in code by the viewer's fixture (boxes, a floor, 64 point lights)." },
		{ path: "results.json", size: 412, text: "{}" },
	],
};

export const SHADER_EXAMPLE: ExampleView = {
	id: "exm_bands",
	note: "Toon bands",
	manifest: {
		kind: "shader",
		title: "Banded toon shading",
		summary: "A two-tone band shader; this draft is missing a semicolon, so the GPU refuses it.",
		entry: "bands.frag",
		params: [
			{ key: "tint", type: "color", default: "#4f8fe8" }, // tokens-allow: fixture shader uniform
			{ key: "bands", type: "number", default: 6, min: 1, max: 24, step: 1 },
		],
		measurements: [],
		citations: [{ source: 1 }],
		variants: [],
	},
	files: [{ path: "bands.frag", size: BROKEN_FRAG.length, text: BROKEN_FRAG }],
};

export const MATERIAL_EXAMPLE: ExampleView = {
	id: "exm_paint",
	note: "Car paint",
	manifest: {
		kind: "material",
		title: "Clear-coat car paint",
		entry: "paint.material",
		params: [
			{ key: "baseColor", label: "Base colour", type: "color", default: "#a3262a" }, // tokens-allow: fixture material colour
			{ key: "metalness", type: "number", default: 0.6, min: 0, max: 1, step: 0.05 },
			{ key: "roughness", type: "number", default: 0.35, min: 0, max: 1, step: 0.05 },
			{ key: "clearcoat", label: "Clear coat", type: "number", default: 1, min: 0, max: 1, step: 0.05 },
		],
		measurements: [],
		citations: [],
		variants: [],
	},
	files: [{ path: "paint.material", size: 120, text: "{}" }],
};

export const WEB_EXAMPLE: ExampleView = {
	id: "exm_hud",
	madeBy: "agent · run 2311",
	manifest: {
		kind: "web",
		title: "HUD legibility over bright frames",
		summary: "Two ways to keep a game HUD readable over a bright sky: a translucent dark plate behind it, or outlined text with no plate.",
		entry: "plate.html",
		params: [
			{ key: "plate", label: "Plate opacity", type: "number", default: 0.6, min: 0, max: 1, step: 0.05 },
			{ key: "accent", label: "Accent", type: "color", default: "#3dd68c" }, // tokens-allow: fixture HUD colour inside the sandboxed page
			{ key: "health", label: "Health", type: "number", default: 70, min: 0, max: 100, step: 1, unit: "%" },
			{ key: "outline", label: "Outline", type: "boolean", default: false },
		],
		measurements: [
			{ label: "Contrast", value: "9.4 : 1", variant: "plate", pass: true },
			{ label: "Contrast", value: "3.1 : 1", variant: "outline", pass: false },
			{ label: "Needed", value: "4.5 : 1 on the brightest frame" },
		],
		measured: { device: "Pixel 8, Chrome 131", run: "run 2311", at: "2026-12-30" },
		citations: [{ source: 3, title: "WCAG 2.2, contrast (minimum)", url: "https://www.w3.org/TR/WCAG22/#contrast-minimum", where: "Verdict" }],
		variants: [
			{ id: "plate", label: "Dark plate", entry: "plate.html" },
			{ id: "outline", label: "Outlined text", entry: "outline.html" },
		],
	},
	files: [
		{ path: "plate.html", size: PLATE.length, text: PLATE },
		{ path: "outline.html", size: OUTLINE.length, text: OUTLINE },
		{ path: "hud.css", size: HUD_CSS.length, text: HUD_CSS },
		{ path: "hud.js", size: HUD_JS.length, text: HUD_JS },
	],
};

export const BUILDERS: Record<string, SceneBuilder> = { "scene.js": buildLightsScene };
