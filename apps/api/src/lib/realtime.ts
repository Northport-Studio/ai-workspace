/**
 * Publishing on the topics of the new model (plan F55): `project:<id>`, `org:<id>` and `user:<id>`, beside the old
 * `ws:<id>`. Who may subscribe is decided in `ws/hub.ts` (`project:` like `ws:`, `org:` for members, `user:` for that
 * person). Payload shapes: `@yard/shared/realtime` `TopicPayloads`.
 */
import { channels } from "@yard/shared/protocol";
import type { TopicPayloads } from "@yard/shared/realtime";
import type { Broker } from "../ws/broker.ts";

type Name = keyof TopicPayloads;

export const publishProject = <N extends Name>(broker: Pick<Broker, "publish">, projectId: string, name: N, payload: TopicPayloads[N]): void => broker.publish(channels.project(projectId), name, payload);

export const publishOrg = <N extends Name>(broker: Pick<Broker, "publish">, orgId: string, name: N, payload: TopicPayloads[N]): void => broker.publish(channels.org(orgId), name, payload);

export const publishUser = <N extends Name>(broker: Pick<Broker, "publish">, userId: string, name: N, payload: TopicPayloads[N]): void => broker.publish(channels.user(userId), name, payload);

/** The same event to several people, each on their own channel. */
export function publishUsers<N extends Name>(broker: Pick<Broker, "publish">, userIds: Iterable<string>, name: N, payload: TopicPayloads[N] | ((userId: string) => TopicPayloads[N])): void {
	for (const userId of new Set(userIds)) publishUser(broker, userId, name, typeof payload === "function" ? (payload as (u: string) => TopicPayloads[N])(userId) : payload);
}
