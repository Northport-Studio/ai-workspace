import type { FeedbackRunner } from "./contract/agent.ts";

/** A feedback's runner in one line, for the admin inbox and the webhook: `org runner 0.14.2 · docker · linux/x64 · GPU (off for this workspace)`. */
export const feedbackRunnerLine = (r: FeedbackRunner): string =>
	[`${r.kind} runner${r.version ? ` ${r.version}` : ""}`, r.driver, r.os ? `${r.os}${r.arch ? `/${r.arch}` : ""}` : null, r.gpu ? (r.useGpu ? "GPU" : "GPU (off for this workspace)") : "no GPU"].filter(Boolean).join(" · ");
