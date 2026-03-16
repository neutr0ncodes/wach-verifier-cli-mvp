import type { IVerifier } from "./interface.js";

const verifiersByKind = new Map<string, IVerifier[]>();

/**
 * Register a verifier for a specific mandate kind.
 * Use "*" to register a verifier that runs for all kinds.
 */
export function registerVerifier(kind: string, verifier: IVerifier): void {
  const existing = verifiersByKind.get(kind);
  if (existing) {
    existing.push(verifier);
  } else {
    verifiersByKind.set(kind, [verifier]);
  }
}

/**
 * Returns all verifiers applicable to the given kind:
 * the wildcard ("*") verifiers plus any kind-specific ones.
 */
export function getVerifiers(kind: string): IVerifier[] {
  const wildcard = verifiersByKind.get("*") ?? [];
  if (kind === "*") return [...wildcard];
  const specific = verifiersByKind.get(kind) ?? [];
  return [...wildcard, ...specific];
}

export { verifiersByKind };
