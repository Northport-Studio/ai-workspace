import type { IntegrationProvider } from "@yard/shared/contract";
import type { Env } from "../../env.ts";
import { luma } from "./luma.ts";
import { mistral } from "./mistral.ts";
import type { DriverFactory, IntegrationDriver } from "./provider.ts";

/** Every provider's driver, by id. A new provider is one entry here and one in `INTEGRATIONS`. */
const FACTORIES: Record<IntegrationProvider, DriverFactory> = { mistral, luma };

export type DriverRegistry = Record<IntegrationProvider, IntegrationDriver>;

export function createDrivers(env: Env): DriverRegistry {
	return Object.fromEntries(Object.entries(FACTORIES).map(([id, factory]) => [id, factory(env)])) as DriverRegistry;
}

export { Integrations } from "./integrations.ts";
export type { IntegrationDriver } from "./provider.ts";
