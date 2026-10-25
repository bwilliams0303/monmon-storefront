import type { Instrumentation } from "next";
import { reportError } from "@/lib/monitoring/report";

/**
 * Called by Next for every server error (rendering, route handlers, server
 * actions, proxy). Request headers are deliberately not read: they carry
 * cookies and the Authorization header.
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  reportError(error, {
    path: request.path,
    method: request.method,
    routeType: context.routeType,
    routePath: context.routePath,
  });
};
