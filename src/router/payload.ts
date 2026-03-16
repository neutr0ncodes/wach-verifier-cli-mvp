import { createHash } from "node:crypto";
import type { ValidationPayload } from "../types/index.js";

const IPFS_GATEWAY =
  process.env.IPFS_GATEWAY ?? "https://gateway.pinata.cloud/ipfs/";

export function computeHash(data: string): string {
  return (
    "0x" + createHash("sha256").update(data, "utf-8").digest("hex")
  );
}

export async function fetchPayload(
  uri: string,
): Promise<{ raw: string; parsed: ValidationPayload }> {
  let url = uri;
  if (uri.startsWith("ipfs://")) {
    url = `${IPFS_GATEWAY}${uri.slice(7)}`;
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Payload fetch failed (${res.status}): ${url}`);
  }

  const raw = await res.text();
  const parsed = JSON.parse(raw) as ValidationPayload;
  return { raw, parsed };
}

export function verifyPayloadHash(
  raw: string,
  expectedHash: string,
): boolean {
  return computeHash(raw) === expectedHash.toLowerCase();
}
