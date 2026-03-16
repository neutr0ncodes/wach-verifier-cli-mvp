import { keccak256, toUtf8Bytes } from "ethers";

/**
 * Deterministic JSON stringify (sorted keys) for consistent hashing.
 */
function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalStringify).join(",") + "]";
  }
  const keys = Object.keys(value as object).sort();
  const pairs = keys.map(
    (k) => JSON.stringify(k) + ":" + canonicalStringify((value as Record<string, unknown>)[k])
  );
  return "{" + pairs.join(",") + "}";
}

/**
 * Keccak256 hash of a JSON-serializable payload using canonical serialization.
 */
export function hashPayload(payload: unknown): string {
  const str = canonicalStringify(payload);
  return keccak256(toUtf8Bytes(str));
}

/**
 * Compare digest with a bytes32 (0x-prefixed) request or response hash.
 */
export function hashesMatch(computed: string, expected: string): boolean {
  const a = computed.toLowerCase();
  const b = expected.toLowerCase();
  return a === b;
}
