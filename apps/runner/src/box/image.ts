import type { HostExec } from "../exec.ts";
import { materializeBoxContext } from "./context.ts";

export interface EnsureImageOptions {
	/** The image boxes run, e.g. `yard-box:latest` or `ghcr.io/acme/yard-box:1.2.0`. */
	image: string;
	/** Where the embedded build context is written when the image has to be built. */
	contextDir: string;
	/** Build the GPU variant on top (needs the base image). */
	gpu?: boolean;
	exec: HostExec;
	/** Progress lines (docker build / pull output), one at a time. */
	onLine?: (line: string) => void;
	/** Rebuild even when the image exists. */
	force?: boolean;
}

export type EnsureImageResult = "present" | "pulled" | "built";

/** True for `registry.example.com/x:tag` or `user/x:tag`, false for a local `yard-box:latest`. */
export function looksRemote(image: string): boolean {
	const [first] = image.split("/");
	return image.includes("/") && (first!.includes(".") || first!.includes(":") || first === "localhost" || image.split("/").length === 2);
}

/** Streams a docker command's output line by line to `onLine`. */
export async function streamDocker(args: string[], onLine?: (line: string) => void): Promise<number> {
	const proc = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const pump = async (stream: ReadableStream<Uint8Array> | null) => {
		if (!stream) return;
		let rest = "";
		for await (const chunk of stream) {
			rest += new TextDecoder().decode(chunk);
			const lines = rest.split("\n");
			rest = lines.pop() ?? "";
			for (const line of lines) onLine?.(line.trimEnd());
		}
		if (rest.trim()) onLine?.(rest.trimEnd());
	};
	await Promise.all([pump(proc.stdout as ReadableStream<Uint8Array>), pump(proc.stderr as ReadableStream<Uint8Array>)]);
	return await proc.exited;
}

/**
 * Makes sure the box image exists on this machine's Docker: already there,
 * pulled when it names a registry, otherwise built from the embedded
 * `docker/box` context. Building takes several minutes the first time.
 */
export async function ensureBoxImage(options: EnsureImageOptions): Promise<EnsureImageResult> {
	const { image, exec, onLine } = options;
	if (!options.force) {
		const present = await exec(["docker", "image", "inspect", "--format", "{{.Id}}", image]);
		if (present.code === 0) return "present";
		if (looksRemote(image)) {
			onLine?.(`pulling ${image}…`);
			if ((await streamDocker(["pull", image], onLine)) === 0) return "pulled";
			onLine?.(`could not pull ${image}; building it instead`);
		}
	}
	const context = await materializeBoxContext(options.contextDir);
	onLine?.(`building ${image} (this takes a few minutes the first time)…`);
	const code = await streamDocker(["build", "--progress=plain", "-t", image, context], onLine);
	if (code !== 0) throw new Error(`docker build of ${image} failed (exit ${code})`);
	if (options.gpu) {
		const gpuImage = image.replace(/:[^/]*$/, "") + ":gpu";
		onLine?.(`building ${gpuImage}…`);
		const gpuCode = await streamDocker(["build", "--progress=plain", "-t", gpuImage, "-f", `${context}/Dockerfile.gpu`, context], onLine);
		if (gpuCode !== 0) throw new Error(`docker build of ${gpuImage} failed (exit ${gpuCode})`);
	}
	return "built";
}
