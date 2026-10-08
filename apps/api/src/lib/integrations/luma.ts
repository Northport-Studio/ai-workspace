import { RequestError } from "@yard/shared";
import Luma from "luma-agents";
import type { DriverFactory, DriverJobInput, DriverJobPoll } from "./provider.ts";

/** Image models: `uni-1` is the default tier, `uni-1-max` the higher-quality one. */
const IMAGE_MODELS = ["uni-1", "uni-1-max"];
const VIDEO_MODEL = "ray-3.2";
const IMAGE_RATIOS = ["3:1", "2:1", "16:9", "3:2", "1:1", "2:3", "9:16", "1:2", "1:3"];
const VIDEO_RATIOS = ["9:16", "3:4", "1:1", "4:3", "16:9", "21:9"];

/** Luma's `failure_code`s, in words for the canvas. The retryable ones are started again once. */
const FAILURES: Record<string, { message: string; retryable?: boolean }> = {
	content_moderated: { message: "Luma declined the prompt or an image (content moderation)." },
	budget_exhausted: { message: "The Luma account ran out of balance. Add funds and try again." },
	generation_failed: { message: "Luma could not generate it.", retryable: true },
	output_not_found: { message: "Luma lost the result.", retryable: true },
	rate_limited: { message: "Luma is rate-limited right now.", retryable: true },
	image_too_large: { message: "An input image is too large for Luma." },
	unsupported_format: { message: "Luma cannot read an input's format." },
	corrupt_input: { message: "Luma could not decode an input." },
	invalid_request: { message: "Luma refused the request as invalid." },
};

/** What Luma's generation endpoints return, images and video alike (the SDK types only images so far). */
interface Generation {
	id: string;
	state: "queued" | "processing" | "completed" | "failed";
	failure_code?: string | null;
	failure_reason?: string | null;
	output?: { type: string; url: string }[];
}

/** Luma's agents API (`luma-agents`): image and video generation. Built per call with the resolved key, never from its env. */
export const luma: DriverFactory = (env) => {
	const client = (key: string) => new Luma({ authToken: key, baseURL: env.LUMA_API_URL, maxRetries: 1, timeout: 60_000 });

	/** Luma's refusals as Yard errors: a bad key is a 409 the person can fix; anything else is the service's problem. */
	async function call<T>(what: string, run: () => Promise<T>): Promise<T> {
		try {
			return await run();
		} catch (err) {
			if (err instanceof Luma.APIError) {
				const detail = detailOf(err.error) ?? err.message;
				if (err.status === 401 || err.status === 403) throw new RequestError(409, "integration_key_refused", `Luma refused the stored key: ${detail}. Connect it again.`);
				if (err.status === 402) throw new RequestError(409, "integration_failed", "The Luma account has no balance left. Add funds and try again.");
				if (err.status === 400 || err.status === 413 || err.status === 422) throw new RequestError(400, "integration_refused", `Luma refused it: ${detail}`);
				if (err.status === 429) throw new RequestError(429, "integration_rate_limited", "Luma is rate-limited right now. Try again in a minute.");
				throw new RequestError(502, "integration_failed", `Luma could not ${what} (${err.status ?? "no answer"}).`);
			}
			throw new RequestError(502, "integration_failed", `Luma could not ${what}.`);
		}
	}

	function body(input: DriverJobInput): Record<string, unknown> {
		const video = input.type.startsWith("video");
		const model = input.model ?? (video ? VIDEO_MODEL : "uni-1");
		if (video ? model !== VIDEO_MODEL : !IMAGE_MODELS.includes(model)) throw new RequestError(400, "invalid_request", `Luma has no ${video ? "video" : "image"} model ${model}.`);
		const ratios = video ? VIDEO_RATIOS : IMAGE_RATIOS;
		if (input.aspectRatio && !ratios.includes(input.aspectRatio)) throw new RequestError(400, "invalid_request", `Luma makes ${video ? "videos" : "images"} in ${ratios.join(", ")}.`);
		const file = (id: string | undefined) => (id ? { file_id: id } : undefined);
		const out: Record<string, unknown> = { type: input.type, model, prompt: input.prompt, user_id: input.userId };
		if (input.aspectRatio) out.aspect_ratio = input.aspectRatio;
		if (input.source) out.source = file(input.source);
		if (input.refs?.length) out.image_ref = input.refs.map((id) => ({ file_id: id }));
		if (video) {
			const options: Record<string, unknown> = {};
			if (input.resolution) options.resolution = input.resolution;
			if (input.durationS) options.duration = `${input.durationS}s`;
			if (input.loop !== undefined) options.loop = input.loop;
			if (input.startFrame) options.start_frame = file(input.startFrame);
			if (input.endFrame) options.end_frame = file(input.endFrame);
			out.video = options;
		}
		return out;
	}

	return {
		async verify(key) {
			try {
				await client(key).get("/files", { query: { limit: 1 }, maxRetries: 0 });
			} catch (err) {
				if (err instanceof Luma.APIError && (err.status === 401 || err.status === 403)) throw new RequestError(400, "integration_key_refused", `Luma refused that key: ${detailOf(err.error) ?? err.message}`);
				if (err instanceof Luma.APIError && err.status === 402) return { warning: "Luma accepted the key, but the account has no balance left. Add funds before generating." };
				throw new RequestError(502, "integration_failed", `Luma could not be reached to check the key${err instanceof Luma.APIError && err.status ? ` (${err.status})` : ""}.`);
			}
		},

		jobs: {
			async start(key, input) {
				const created = await call("start the generation", () => client(key).post<Generation>("/generations", { body: body(input) }));
				return created.id;
			},

			async poll(key, id): Promise<DriverJobPoll> {
				const found = await call("say how the generation is going", () => client(key).get<Generation>(`/generations/${encodeURIComponent(id)}`));
				if (found.state === "completed") return { state: "done", files: (found.output ?? []).map((o) => ({ url: o.url, mime: mimeOf(o.type, o.url) })) };
				if (found.state === "failed") {
					const known = FAILURES[found.failure_code ?? ""];
					return { state: "failed", files: [], failureCode: found.failure_code ?? undefined, message: known?.message ?? (found.failure_reason?.slice(0, 300) || "Luma could not make it."), retryable: !!known?.retryable };
				}
				return { state: found.state === "queued" ? "queued" : "running", files: [] };
			},

			async prepareUpload(key, file) {
				const made = await call("take the file", () =>
					client(key).post<{ id: string; upload: { url: string; headers?: Record<string, string> } | null }>("/files", { body: { filename: file.name, mime_type: file.mime, size_bytes: file.bytes, purpose: "reference" } }),
				);
				if (!made.upload?.url) throw new RequestError(502, "integration_failed", "Luma gave no upload address for the file.");
				return { fileId: made.id, uploadUrl: made.upload.url, headers: made.upload.headers ?? { "content-type": file.mime } };
			},

			async completeUpload(key, fileId) {
				await call("finish the upload", () => client(key).post(`/files/${encodeURIComponent(fileId)}/complete`));
			},

			pollEveryMs: (type) => (type.startsWith("video") ? 15_000 : 5_000),
		},
	};
};

/** Luma's error body is `{ detail }`. */
function detailOf(error: unknown): string | undefined {
	const detail = (error as { detail?: unknown } | undefined)?.detail;
	return typeof detail === "string" ? detail.slice(0, 300) : undefined;
}

/** `image` / `video` outputs as a mime type, from the link's extension when it has one. */
function mimeOf(type: string, url: string): string {
	const ext = new URL(url, "http://x").pathname.split(".").pop()?.toLowerCase();
	if (type === "video") return ext === "webm" ? "video/webm" : ext === "mov" ? "video/quicktime" : "video/mp4";
	return ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "image/png";
}
