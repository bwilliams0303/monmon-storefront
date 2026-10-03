import "server-only";
import { authConfig } from "./config";
import { createIdTokenVerifier, type IdTokenVerifier } from "./tokens";

let verifier: IdTokenVerifier | undefined;

/** One verifier per server instance (it caches the pool's signing keys). */
export function idTokenVerifier(): IdTokenVerifier {
  verifier ??= createIdTokenVerifier(authConfig());
  return verifier;
}
