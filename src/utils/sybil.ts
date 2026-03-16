/**
 * Sybil resistance helpers for the verification protocol.
 *
 * - Identity Registry check: ensure agentId is registered (owner != 0)
 * - Optional rate limiting per agentId to throttle spam
 */

import type { Provider } from "ethers";
import { Contract } from "ethers";
import { IDENTITY_REGISTRY_ABI } from "../contracts/abi.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

/**
 * Returns true if the agent is registered in the Identity Registry (owner is not zero).
 * Returns false if the registry address is zero or the call reverts (e.g. token does not exist).
 */
export async function checkAgentRegistered(
  provider: Provider,
  identityRegistryAddress: string,
  agentId: number
): Promise<boolean> {
  if (!identityRegistryAddress || identityRegistryAddress === ZERO_ADDRESS) {
    return true; // Skip check when no registry configured
  }
  try {
    const registry = new Contract(
      identityRegistryAddress,
      IDENTITY_REGISTRY_ABI,
      provider
    );
    const ownerOfFn = registry.getFunction("ownerOf");
    if (!ownerOfFn) return false;
    const owner = await ownerOfFn(agentId);
    return owner != null && String(owner).toLowerCase() !== ZERO_ADDRESS.toLowerCase();
  } catch {
    return false;
  }
}

/** In-memory rate limit: max number of requests per agentId per window (ms). */
const rateLimitMap = new Map<number, number[]>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX_PER_WINDOW = 10;

/**
 * Returns true if the request is within rate limit (agentId has fewer than max requests in the window).
 * Side effect: appends current time to the agent's history.
 */
export function checkRateLimit(agentId: number): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  let times = rateLimitMap.get(agentId);
  if (!times) {
    times = [];
    rateLimitMap.set(agentId, times);
  }
  const recent = times.filter((t) => t > cutoff);
  recent.push(now);
  rateLimitMap.set(agentId, recent);
  return recent.length <= RATE_LIMIT_MAX_PER_WINDOW;
}
