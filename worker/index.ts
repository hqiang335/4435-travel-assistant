import { handleWeatherRequest } from "../lib/weather-service.mjs";
import { handleAccountRequest } from "../lib/account-workspace.mjs";
import { handleLocationRequest } from "../lib/location-service.mjs";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

import { handleMapRequest } from "../lib/map-service.mjs";
import { handlePlaceRequest } from "../lib/place-service.mjs";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const account = await handleAccountRequest(request, env.DB, null, import.meta.env.DEV);
    if (account) return account;
    if (new URL(request.url).pathname === "/api/location/convert") return handleLocationRequest(request, env);
    const weather = await handleWeatherRequest(request, env);
    if (weather) return weather;
    const placed = await handlePlaceRequest(request, env);
    if (placed) return placed;
    const mapped = await handleMapRequest(request, env);
    if (mapped) return mapped;
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
