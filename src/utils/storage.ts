import { randomBytes } from "crypto";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import type { ValidationPayload } from "../types/index.js";

/**
 * Fetch validation payload from requestURI (HTTP or IPFS gateway).
 */
export async function fetchPayload(requestURI: string): Promise<ValidationPayload> {
  const res = await fetch(requestURI);
  if (!res.ok) {
    throw new Error(`Failed to fetch requestURI ${requestURI}: ${res.status} ${res.statusText}`);
  }
  const json = (await res.json()) as unknown;
  if (
    json == null ||
    typeof (json as Record<string, unknown>).agentId !== "number" ||
    typeof (json as Record<string, unknown>).mandate !== "object" ||
    typeof (json as Record<string, unknown>).receipt !== "object"
  ) {
    throw new Error(`Invalid ValidationPayload at ${requestURI}`);
  }
  return json as ValidationPayload;
}

export interface ResponsePayload {
  requestHash: string;
  agentId: number;
  tag: string;
  finalScore: number;
  verifierResults: Array< { name: string; score: number; notes: string[] }>;
  responseTimestamp: string;
}

/**
 * Store response payload to local directory and return URI and content for hashing.
 * For MVP uses local file storage; responseURI is file path or baseURL + id.
 */
export async function uploadResponse(
  payload: ResponsePayload,
  options: { storageDir: string; baseUrl?: string }
): Promise<{ uri: string; payload: ResponsePayload }> {
  const { storageDir, baseUrl } = options;
  await mkdir(storageDir, { recursive: true });
  const id = randomBytes(16).toString("hex");
  const filename = `${id}.json`;
  const filePath = join(storageDir, filename);
  const json = JSON.stringify(payload, null, 2);
  await writeFile(filePath, json, "utf-8");
  const uri = baseUrl ? `${baseUrl.replace(/\/$/, "")}/${filename}` : `file://${filePath}`;
  return { uri, payload };
}
