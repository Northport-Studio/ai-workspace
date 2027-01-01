/**
 * The example viewer's three.js viewport: one WebGL renderer drawing one scene, or two side by side (an A/B split:
 * the same camera, each side drawn in its own scissor box), with OrbitControls, Lit / Wire, renderer stats, the
 * glTF's animation clips on an AnimationMixer, and a material or shader playground whose values come from the
 * example's params. three.js and its loaders are imported here only, and this module is imported by the viewer
 * when an example opens, so none of it is in the docs bundle.
 *
 * Not a component: the viewer (Stage3D.svelte) makes one per canvas, sends it what changes and disposes it.
 */
import type * as T from "three";
import type { OrbitControls as Orbit } from "three/addons/controls/OrbitControls.js";
import type { MeshFormat } from "./manifest.ts";
import type { ParamValues } from "./params.ts";
import { mapShaderLog, preludeLines } from "./shader-lines.ts";

type Three = typeof import("three");

/** What a scene made in code gives back (a fixture, a mod's scene): its root, its clips, how params change it. */
export interface BuiltScene {
	root: T.Object3D;
	clips?: T.AnimationClip[];
	update?: (params: ParamValues) => void;
}
export type SceneBuilder = (three: Three, params: ParamValues) => BuiltScene;

/** What one side of the viewport shows. */
export type SideSource =
	| { type: "gltf" | "obj"; url: string; playground?: "material" }
	| { type: "mesh"; format: MeshFormat; url: string; playground?: "material" }
	| { type: "builder"; build: SceneBuilder }
	| { type: "shader"; vertex?: string; fragment: string }
	| { type: "material" };

/** One side's live values: params by key, and the uniforms they set. */
export interface SideParams {
	values: ParamValues;
	uniforms: Record<string, number | [number, number, number]>;
}

export interface StageStats {
	fps: number;
	calls: number;
	triangles: number;
}

/** A world axis as the camera sees it: where its tip is on a unit circle, and whether it points away. */
export interface GizmoAxis {
	axis: "x" | "y" | "z";
	x: number;
	y: number;
	back: boolean;
}

export interface StageColors {
	background: string;
	wire: string;
}

export interface StageEvents {
	onstats?: (stats: StageStats) => void;
	onclips?: (clips: { name: string; duration: number }[]) => void;
	ontime?: (time: number, playing: boolean) => void;
	/** Compile errors of the shader, per side: empty when it compiled. */
	onshader?: (errors: string[]) => void;
	ongizmo?: (axes: GizmoAxis[]) => void;
}

export type StageMode = "lit" | "wire";
export type StageTool = "orbit" | "pan" | "zoom";

export interface Stage {
	/** Load side A, and side B for a split (null: one scene). Rejects with the reason a file did not load. */
	load(a: SideSource, b: SideSource | null, params: [SideParams, SideParams | null]): Promise<void>;
	setParams(params: [SideParams, SideParams | null]): void;
	setMode(mode: StageMode): void;
	setTool(tool: StageTool): void;
	/** Where the divider is, 0–1 from the left. */
	setSplit(at: number): void;
	setColors(colors: StageColors): void;
	play(): void;
	pause(): void;
	seek(time: number): void;
	setClip(index: number): void;
	resize(width: number, height: number): void;
	resetView(): void;
	dispose(): void;
}

/** Whether this browser can draw WebGL at all (headless browsers and locked-down machines often cannot). */
export function webglAvailable(): boolean {
	if (typeof document === "undefined") return false;
	try {
		const canvas = document.createElement("canvas");
		return !!(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
	} catch {
		return false;
	}
}

/** A CSS colour (a token's oklch, color-mix, rgb) as three.js can read it: drawn once on a 1×1 canvas. */
export function cssColorToHex(css: string, fallback = "#000000"): string {
	if (typeof document === "undefined" || !css.trim()) return fallback;
	const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
	if (!ctx) return fallback;
	ctx.fillStyle = fallback;
	ctx.fillStyle = css;
	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
	return `#${[r, g, b].map((n) => (n ?? 0).toString(16).padStart(2, "0")).join("")}`;
}

const DEFAULT_VERTEX = `varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vPosition;
void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  vPosition = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

interface Side {
	scene: T.Scene;
	root: T.Object3D | null;
	mixer: T.AnimationMixer | null;
	clips: T.AnimationClip[];
	action: T.AnimationAction | null;
	update?: (params: ParamValues) => void;
	shader: T.ShaderMaterial | null;
	/** The material playground's materials (the preview mesh's, or every mesh of a model). */
	materials: T.Material[];
}

export async function createStage(canvas: HTMLCanvasElement, events: StageEvents = {}): Promise<Stage> {
	const [THREE, { OrbitControls }] = await Promise.all([import("three"), import("three/addons/controls/OrbitControls.js")]);

	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
	renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.info.autoReset = false;
	let shaderErrors: string[] = [];
	// With parallel compiling, three checks a program when it first draws: errors can come frames after `compile`.
	let reported = 0;
	// The logs count lines from the top of three's prelude; map them to the example's own lines (shader-lines.ts).
	renderer.debug.onShaderError = (gl, program, vs, fs) => {
		const materials = sides.map((s) => s?.shader).filter((m): m is T.ShaderMaterial => !!m);
		const mapped = (shader: WebGLShader, kind: "vertexShader" | "fragmentShader", label: string) => {
			const log = gl.getShaderInfoLog(shader)?.trim();
			if (!log) return null;
			const final = gl.getShaderSource(shader);
			const user = materials.map((m) => m[kind]).find((src) => final != null && preludeLines(final, src) != null);
			return user == null ? log : mapShaderLog(log, final, user, label);
		};
		const logs = [mapped(vs, "vertexShader", "Vertex shader"), mapped(fs, "fragmentShader", "Fragment shader"), gl.getProgramInfoLog(program)?.trim()].filter(
			(l): l is string => !!l,
		);
		shaderErrors.push(...(logs.length ? logs : ["The shader did not compile."]));
	};

	const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
	camera.position.set(4, 3, 6);
	const controls: Orbit = new OrbitControls(camera, canvas);
	controls.enableDamping = true;
	const clock = new THREE.Clock();
	const wire = new THREE.MeshBasicMaterial({ wireframe: true, color: 0xffffff });
	const background = new THREE.Color(0x000000);

	const emptySide = (): Side => ({ scene: new THREE.Scene(), root: null, mixer: null, clips: [], action: null, shader: null, materials: [] });
	let sides: [Side, Side | null] = [emptySide(), null];
	let split = 0.5;
	let mode: StageMode = "lit";
	let playing = false;
	let clipIndex = 0;
	let size = { w: 1, h: 1 };
	let home: { pos: T.Vector3; target: T.Vector3 } | null = null;
	let frame = 0;
	let disposed = false;
	let loadId = 0;
	let frames = 0;
	let statsAt = performance.now();
	let timeAt = 0;
	let lastStats: StageStats = { fps: 0, calls: 0, triangles: 0 };
	const uniformsTime = { value: 0 };

	function addLights(scene: T.Scene) {
		scene.add(new THREE.HemisphereLight(0xdde6ff, 0x202430, 1.2));
		const sun = new THREE.DirectionalLight(0xffffff, 2);
		sun.position.set(5, 8, 4);
		scene.add(sun);
	}

	/** A model in one of the other formats, each loader imported only when a file of its kind opens. */
	async function loadMesh(format: MeshFormat, url: string): Promise<T.Object3D> {
		const surface = () => new THREE.MeshStandardMaterial({ color: 0xc9c4bb, roughness: 0.55, metalness: 0.05 });
		const meshOf = (geometry: T.BufferGeometry) => {
			const colored = !!geometry.attributes.color;
			// A PLY scan without faces is a point cloud.
			if (format === "ply" && !geometry.index) return new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.01, color: colored ? 0xffffff : 0xc9c4bb, vertexColors: colored }));
			if (!geometry.attributes.normal) geometry.computeVertexNormals();
			const material = surface();
			material.vertexColors = colored;
			return new THREE.Mesh(geometry, material);
		};
		if (format === "stl") {
			const { STLLoader } = await import("three/addons/loaders/STLLoader.js");
			return meshOf(await new STLLoader().loadAsync(url));
		}
		if (format === "ply") {
			const { PLYLoader } = await import("three/addons/loaders/PLYLoader.js");
			return meshOf(await new PLYLoader().loadAsync(url));
		}
		if (format === "fbx") {
			const { FBXLoader } = await import("three/addons/loaders/FBXLoader.js");
			return await new FBXLoader().loadAsync(url);
		}
		if (format === "dae") {
			const { ColladaLoader } = await import("three/addons/loaders/ColladaLoader.js");
			const dae = await new ColladaLoader().loadAsync(url);
			if (!dae) throw new Error("The Collada file has no scene.");
			return dae.scene;
		}
		if (format === "3mf") {
			const { ThreeMFLoader } = await import("three/addons/loaders/3MFLoader.js");
			return await new ThreeMFLoader().loadAsync(url);
		}
		const { PCDLoader } = await import("three/addons/loaders/PCDLoader.js");
		return await new PCDLoader().loadAsync(url);
	}

	const disposeObject = (root: T.Object3D) =>
		root.traverse((o) => {
			const mesh = o as T.Mesh;
			mesh.geometry?.dispose();
			const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
			for (const m of mats) {
				for (const v of Object.values(m)) if (v && typeof v === "object" && (v as T.Texture).isTexture) (v as T.Texture).dispose();
				m.dispose();
			}
		});
	const disposeSide = (side: Side | null) => {
		if (!side) return;
		side.mixer?.stopAllAction();
		for (const child of [...side.scene.children]) disposeObject(child);
		side.scene.clear();
	};

	async function build(source: SideSource, params: SideParams): Promise<Side> {
		const side = emptySide();
		const scene = side.scene;
		scene.background = background;
		if (source.type === "builder") {
			const made = source.build(THREE, params.values);
			side.root = made.root;
			side.clips = made.clips ?? [];
			side.update = made.update;
		} else if (source.type === "gltf") {
			const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
			const gltf = await new GLTFLoader().loadAsync(source.url);
			side.root = gltf.scene;
			side.clips = gltf.animations;
			addLights(scene);
		} else if (source.type === "obj") {
			const { OBJLoader } = await import("three/addons/loaders/OBJLoader.js");
			side.root = await new OBJLoader().loadAsync(source.url);
			addLights(scene);
		} else if (source.type === "mesh") {
			side.root = await loadMesh(source.format, source.url);
			addLights(scene);
		} else if (source.type === "shader") {
			const uniforms: Record<string, T.IUniform> = { uTime: uniformsTime, uResolution: { value: new THREE.Vector2(size.w, size.h) } };
			side.shader = new THREE.ShaderMaterial({ vertexShader: source.vertex ?? DEFAULT_VERTEX, fragmentShader: source.fragment, uniforms });
			side.root = new THREE.Mesh(new THREE.SphereGeometry(1.4, 96, 64), side.shader);
		} else {
			const material = new THREE.MeshPhysicalMaterial({ color: 0xd9d4cc, roughness: 0.4, metalness: 0 });
			side.materials = [material];
			const group = new THREE.Group();
			group.add(new THREE.Mesh(new THREE.SphereGeometry(1.2, 96, 64), material));
			const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.9 }));
			floor.rotation.x = -Math.PI / 2;
			floor.position.y = -1.2;
			group.add(floor);
			side.root = group;
			addLights(scene);
		}
		if (source.type !== "shader" && source.type !== "material" && "playground" in source && source.playground === "material") {
			side.root?.traverse((o) => {
				const mesh = o as T.Mesh;
				if (mesh.isMesh) side.materials.push(...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
			});
		}
		if (side.root) scene.add(side.root);
		if (side.clips.length && side.root) side.mixer = new THREE.AnimationMixer(side.root);
		apply(side, params);
		return side;
	}

	/** Sets a material's property from a param of the same name: a number, a switch, a colour. */
	function setMaterial(m: T.Material, key: string, value: number | string | boolean) {
		const target = m as unknown as Record<string, unknown>;
		const name = key === "baseColor" ? "color" : key;
		const current = target[name];
		if (current instanceof THREE.Color && typeof value === "string") current.set(value);
		else if (typeof current === "number" && typeof value === "number") target[name] = value;
		else if (typeof current === "boolean" && typeof value === "boolean") target[name] = value;
		else return;
		if (name === "opacity" && typeof value === "number") m.transparent = value < 1;
		m.needsUpdate = true;
	}

	function apply(side: Side, params: SideParams) {
		side.update?.(params.values);
		for (const m of side.materials) for (const [key, value] of Object.entries(params.values)) setMaterial(m, key, value);
		if (side.shader) {
			for (const [name, value] of Object.entries(params.uniforms)) {
				const u = side.shader.uniforms[name];
				const next = Array.isArray(value) ? new THREE.Vector3(...value) : value;
				if (u) u.value = next;
				else side.shader.uniforms[name] = { value: next };
			}
		}
	}

	function frameView(root: T.Object3D | null) {
		const box = root ? new THREE.Box3().setFromObject(root) : new THREE.Box3();
		if (box.isEmpty()) box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
		const center = box.getCenter(new THREE.Vector3());
		const radius = box.getSize(new THREE.Vector3()).length() / 2 || 1;
		const distance = radius / Math.sin((camera.fov * Math.PI) / 360);
		const dir = new THREE.Vector3(0.55, 0.38, 0.75).normalize();
		home = { pos: center.clone().addScaledVector(dir, distance * 1.05), target: center };
		camera.near = Math.max(0.01, distance / 200);
		camera.far = distance * 50;
		camera.updateProjectionMatrix();
		resetView();
	}

	function resetView() {
		if (!home) return;
		camera.position.copy(home.pos);
		controls.target.copy(home.target);
		controls.update();
		gizmo();
	}

	function gizmo() {
		const inv = camera.quaternion.clone().invert();
		const axes = (["x", "y", "z"] as const).map((axis) => {
			const v = new THREE.Vector3(axis === "x" ? 1 : 0, axis === "y" ? 1 : 0, axis === "z" ? 1 : 0).applyQuaternion(inv);
			return { axis, x: v.x, y: -v.y, back: v.z < 0 };
		});
		events.ongizmo?.(axes);
	}
	controls.addEventListener("change", gizmo);

	function compileCheck() {
		const shaded = sides.filter((s): s is Side => !!s?.shader);
		if (!shaded.length) return;
		shaderErrors = [];
		for (const s of shaded) renderer.compile(s.scene, camera);
		reported = shaderErrors.length;
		events.onshader?.([...new Set(shaderErrors)]);
	}

	function playClip() {
		for (const side of sides) {
			if (!side?.mixer) continue;
			side.action?.stop();
			const name = sides[0].clips[clipIndex]?.name;
			const clip = side.clips.find((c) => c.name === name) ?? side.clips[clipIndex] ?? side.clips[0];
			side.action = clip ? side.mixer.clipAction(clip).play() : null;
			if (side.action) side.action.paused = !playing;
		}
	}

	function render() {
		const dt = Math.min(0.1, clock.getDelta());
		uniformsTime.value += dt;
		controls.update();
		if (playing) for (const side of sides) side?.mixer?.update(dt);
		renderer.info.reset();
		const [a, b] = sides;
		for (const side of sides) if (side) side.scene.overrideMaterial = mode === "wire" ? wire : null;
		if (b) {
			const x = Math.round(size.w * split);
			renderer.setScissorTest(true);
			renderer.setScissor(0, 0, x, size.h);
			renderer.render(a.scene, camera);
			renderer.setScissor(x, 0, size.w - x, size.h);
			renderer.render(b.scene, camera);
			renderer.setScissorTest(false);
		} else renderer.render(a.scene, camera);

		if (shaderErrors.length !== reported) {
			reported = shaderErrors.length;
			events.onshader?.([...new Set(shaderErrors)]);
		}
		frames++;
		const now = performance.now();
		if (now - statsAt >= 500) {
			lastStats = { fps: Math.round((frames * 1000) / (now - statsAt)), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
			events.onstats?.(lastStats);
			frames = 0;
			statsAt = now;
		}
		if (playing && sides[0].mixer && now - timeAt > 100) {
			timeAt = now;
			events.ontime?.(sides[0].action?.time ?? 0, true);
		}
	}
	const loop = () => {
		if (disposed) return;
		frame = requestAnimationFrame(loop);
		render();
	};
	frame = requestAnimationFrame(loop);

	const stage: Stage = {
		async load(a, b, params) {
			const id = ++loadId;
			const [sa, sb] = await Promise.all([build(a, params[0]), b ? build(b, params[1] ?? params[0]) : Promise.resolve(null)]);
			if (disposed || id !== loadId) {
				disposeSide(sa);
				disposeSide(sb);
				return;
			}
			disposeSide(sides[0]);
			disposeSide(sides[1]);
			sides = [sa, sb];
			clipIndex = 0;
			events.onclips?.(sa.clips.map((c) => ({ name: c.name || "Clip", duration: c.duration })));
			playing = sa.clips.length > 0;
			playClip();
			events.ontime?.(0, playing);
			frameView(sa.root);
			compileCheck();
		},
		setParams(params) {
			apply(sides[0], params[0]);
			if (sides[1]) apply(sides[1], params[1] ?? params[0]);
		},
		setMode(next) {
			mode = next;
		},
		setTool(tool) {
			const action = tool === "orbit" ? THREE.MOUSE.ROTATE : tool === "pan" ? THREE.MOUSE.PAN : THREE.MOUSE.DOLLY;
			controls.mouseButtons = { LEFT: action, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: tool === "pan" ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN };
			controls.touches = { ONE: tool === "pan" ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
		},
		setSplit(at) {
			split = Math.min(1, Math.max(0, at));
		},
		setColors(colors) {
			background.set(cssColorToHex(colors.background, "#0d1522"));
			wire.color.set(cssColorToHex(colors.wire, "#ffffff"));
		},
		play() {
			playing = true;
			for (const side of sides) if (side?.action) side.action.paused = false;
			events.ontime?.(sides[0].action?.time ?? 0, true);
		},
		pause() {
			playing = false;
			for (const side of sides) if (side?.action) side.action.paused = true;
			events.ontime?.(sides[0].action?.time ?? 0, false);
		},
		seek(time) {
			for (const side of sides) {
				if (!side?.action || !side.mixer) continue;
				side.action.time = time;
				side.mixer.update(0);
			}
			events.ontime?.(time, playing);
		},
		setClip(index) {
			clipIndex = index;
			playClip();
			events.ontime?.(0, playing);
		},
		resize(width, height) {
			size = { w: Math.max(1, Math.round(width)), h: Math.max(1, Math.round(height)) };
			renderer.setSize(size.w, size.h, false);
			camera.aspect = size.w / size.h;
			camera.updateProjectionMatrix();
			for (const side of sides) side?.shader?.uniforms.uResolution?.value.set(size.w, size.h);
		},
		resetView,
		dispose() {
			disposed = true;
			cancelAnimationFrame(frame);
			controls.removeEventListener("change", gizmo);
			controls.dispose();
			disposeSide(sides[0]);
			disposeSide(sides[1]);
			wire.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
	return stage;
}
