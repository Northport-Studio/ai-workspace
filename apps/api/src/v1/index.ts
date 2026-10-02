import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { registerHealthRoutes } from "./health.ts";

/** One file per resource, each exporting `register<X>Routes(v1, deps)`. */
export function installV1Routes(v1: App, _deps: AppDeps): void {
	registerHealthRoutes(v1);
}
