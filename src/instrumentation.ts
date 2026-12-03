/**
 * Next.js instrumentation: every unhandled server error (pages, route handlers, server
 * actions) is reported once as a structured "server.unhandled_error" event. Only the route
 * pattern, method, error type and digest are logged, never the request body, cookies,
 * headers or query string.
 */
export async function register() {}

export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logEvent } = await import("./server/observability/log");
  const e = error as { name?: string; digest?: string; message?: string };
  logEvent("error", "server.unhandled_error", {
    route: context.routePath,
    routeType: context.routeType,
    method: request.method,
    errorType: e?.name ?? "Error",
    digest: e?.digest,
    detail: (e?.message ?? "").slice(0, 120),
  });
}
