/**
 * The hosting doctor's report (docs/public/install/behind-proxy.md): what deployment mode a runner was found in,
 * a checklist, and a proposed change as a diff. The runner builds it read-only; the settings page and
 * `yard hosting doctor` show the same object. Nothing in it changes anything: `hosting.doctor.apply` does, for the
 * proposal named by its id, and only on request.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

/** a: by hand or systemd on the host; b: plain docker run or compose; c: Coolify; d: another proxy on the host; e: nothing else on 80/443. */
export const HostingDoctorMode = z.enum(["host-direct", "container", "coolify", "host-proxy", "standalone"]);
export type HostingDoctorMode = z.infer<typeof HostingDoctorMode>;

export const HostingDoctorCheck = z.object({
	id: z.string().max(60),
	status: z.enum(["ok", "warn", "fail", "skipped"]),
	title: z.string().max(200),
	/** One line. */
	reason: z.string().max(500),
});
export type HostingDoctorCheck = z.infer<typeof HostingDoctorCheck>;

export const HostingDoctorChange = z.object({
	/** `listen`: the runner's listen address; `route-file`: the generated route file in the proxy's dynamic directory. */
	kind: z.enum(["listen", "route-file"]),
	target: z.string().max(500),
	before: z.string().max(20_000).nullable(),
	after: z.string().max(20_000),
});
export type HostingDoctorChange = z.infer<typeof HostingDoctorChange>;

export const HostingDoctorProposal = z.object({
	/** A hash of the changes: apply takes this id and refuses it when the situation changed since the report. */
	id: z.string().max(80),
	summary: z.string().max(500),
	changes: z.array(HostingDoctorChange).max(10),
	unifiedDiff: z.string().max(60_000),
	/** Steps only a person can do (paste a file where the proxy reads it, reload the proxy). */
	manual: z.array(z.string().max(500)).max(20),
	/** Whether Apply can do at least the listen change. */
	applicable: z.boolean(),
});
export type HostingDoctorProposal = z.infer<typeof HostingDoctorProposal>;

export const HostingDoctorRoute = z.object({
	ok: z.boolean(),
	cause: z.string().max(40),
	host: z.string().max(253).nullable(),
	message: z.string().max(600),
	fix: z.string().max(600).nullable(),
});
export type HostingDoctorRoute = z.infer<typeof HostingDoctorRoute>;

export const HostingDoctorReport = z
	.object({
		mode: HostingDoctorMode,
		/** The one sentence stated first: "runner runs directly on the host; proxy is Caddy on 80/443". */
		modeSummary: z.string().max(400),
		checks: z.array(HostingDoctorCheck).max(40),
		skipped: z.array(z.object({ check: z.string().max(60), why: z.string().max(300) })).max(40),
		proposal: HostingDoctorProposal.nullable(),
		route: HostingDoctorRoute.nullable(),
	})
	.meta({ id: "HostingDoctorReport" });
export type HostingDoctorReport = z.infer<typeof HostingDoctorReport>;

export const HostingDoctorApplyResult = z
	.object({
		/** What was written or saved, one line each. */
		applied: z.array(z.string().max(300)).max(10),
		/** The doctor run again after applying, with the route test. */
		report: HostingDoctorReport,
	})
	.meta({ id: "HostingDoctorApplyResult" });
export type HostingDoctorApplyResult = z.infer<typeof HostingDoctorApplyResult>;

export const hostingDoctorMethods = {
	/** Read only: what mode this runner is in, a checklist, and a proposed fix. Changes nothing. */
	"hosting.doctor": defineMethod(z.object({}), HostingDoctorReport),
	/** Applies only what the proposal with this id listed, then runs the doctor again. */
	"hosting.doctor.apply": defineMethod(z.object({ proposalId: z.string().max(80) }), HostingDoctorApplyResult),
} as const;
