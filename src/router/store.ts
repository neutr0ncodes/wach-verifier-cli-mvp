import type { NamedVerifierResult } from "./scoring.js";

export interface StoredResponse {
  requestHash: string;
  agentId: string;
  mandateKind: string;
  finalScore: number;
  breakdown: NamedVerifierResult[];
  responseURI: string;
  responseHash: string;
  processedAt: number;
  txHash?: string;
}

const processedRequests = new Set<string>();
const responses = new Map<string, StoredResponse>();

export function isDuplicate(requestHash: string): boolean {
  return processedRequests.has(requestHash.toLowerCase());
}

export function markProcessed(requestHash: string): void {
  processedRequests.add(requestHash.toLowerCase());
}

export function storeResponse(
  requestHash: string,
  data: StoredResponse,
): void {
  responses.set(requestHash.toLowerCase(), data);
}

export function getResponse(
  requestHash: string,
): StoredResponse | undefined {
  return responses.get(requestHash.toLowerCase());
}
