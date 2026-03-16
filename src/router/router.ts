import { Contract, JsonRpcProvider, Wallet } from "ethers";
import { VALIDATION_REGISTRY_ABI } from "../contracts/abi.js";
import type { Config } from "../config.js";
import type { VerifierResult } from "../types/index.js";
import { getVerifiers } from "../verifiers/registry.js";
import { hashPayload, hashesMatch } from "../utils/hash.js";
import { fetchPayload, uploadResponse } from "../utils/storage.js";
import { checkAgentRegistered, checkRateLimit } from "../utils/sybil.js";
import "../verifiers/integrity.js";
import "../verifiers/swap-receipt.js";

const MAX_SCORE = 100;

export interface RouterOptions {
  config: Config;
}

/**
 * Process a single validation request: fetch payload, verify hash, run verifiers, aggregate, upload response, submit on-chain.
 */
export async function processValidationRequest(
  requestHash: string,
  requestURI: string,
  config: Config
): Promise<{ finalScore: number; responseURI: string; responseHash: string; tag: string }> {
  // 2. Fetch payload from requestURI
  const payload = await fetchPayload(requestURI);

  // 2.5 Sybil resistance: ensure agentId is registered in Identity Registry
  const provider = new JsonRpcProvider(config.rpcUrl);
  const isRegistered = await checkAgentRegistered(
    provider,
    config.addresses.identityRegistry,
    payload.agentId
  );
  if (!isRegistered) {
    throw new Error(
      `Sybil check failed: agentId ${payload.agentId} is not registered in the Identity Registry`
    );
  }

  // 3. Verify hash
  const computedHash = hashPayload(payload);
  if (!hashesMatch(computedHash, requestHash)) {
    throw new Error(
      `Request hash mismatch: computed ${computedHash}, expected ${requestHash}`
    );
  }

  const { mandate, receipt } = payload;
  const kind = mandate.core?.kind ?? "*";

  // 4. Route: get verifiers for this mandate kind
  const verifiers = getVerifiers(kind);
  if (verifiers.length === 0) {
    throw new Error(`No verifiers registered for kind: ${kind}`);
  }

  // 5. Execute verifiers in parallel
  const results: VerifierResult[] = await Promise.all(
    verifiers.map((v) => v.verify(mandate, receipt))
  );

  // 6. Aggregate: average of scores, rounded, clamped 0–100
  const sum = results.reduce((s, r) => s + r.score, 0);
  const finalScore = Math.min(
    MAX_SCORE,
    Math.max(0, Math.round(sum / results.length))
  );

  // 7. Build response payload and upload
  const responsePayload = {
    requestHash,
    agentId: payload.agentId,
    tag: kind,
    finalScore,
    verifierResults: verifiers.map((v, i) => ({
      name: v.name,
      score: results[i]!.score,
      notes: results[i]!.notes,
    })),
    responseTimestamp: new Date().toISOString(),
  };

  const { uri: responseURI, payload: stored } = await uploadResponse(
    responsePayload,
    {
      storageDir: config.responseStorageDir,
      ...(config.responseBaseUrl != null && { baseUrl: config.responseBaseUrl }),
    }
  );

  const responseHash = hashPayload(stored);

  return {
    finalScore,
    responseURI,
    responseHash,
    tag: kind,
  };
}

/**
 * Start the router: subscribe to ValidationRequest events and process each request targeting this validator.
 */
export function startRouter(options: RouterOptions): void {
  const { config } = options;
  const provider = new JsonRpcProvider(config.rpcUrl);
  const wallet = new Wallet(config.privateKey, provider);
  const validationRegistry = new Contract(
    config.addresses.validationRegistry,
    VALIDATION_REGISTRY_ABI,
    wallet
  );

  validationRegistry.on(
    "ValidationRequest",
    async (
      validatorAddress: string,
      agentId: bigint,
      requestURI: string,
      requestHash: string
    ) => {
      if (validatorAddress.toLowerCase() !== config.validatorAddress.toLowerCase()) {
        return;
      }
      const agentIdNum = Number(agentId);
      if (!checkRateLimit(agentIdNum)) {
        console.warn(`[Router] Rate limit exceeded for agentId=${agentId}, skipping`);
        return;
      }
      console.log(
        `[Router] ValidationRequest agentId=${agentId} requestHash=${requestHash} requestURI=${requestURI}`
      );
      try {
        const { finalScore, responseURI, responseHash, tag } =
          await processValidationRequest(requestHash, requestURI, config);

        const submitResponse = validationRegistry.validationResponse;
        if (typeof submitResponse !== "function") {
          throw new Error("validationResponse not available on contract");
        }
        await submitResponse(
          requestHash,
          finalScore,
          responseURI,
          responseHash,
          tag
        );
        console.log(
          `[Router] validationResponse requestHash=${requestHash} score=${finalScore} responseURI=${responseURI}`
        );
      } catch (err) {
        console.error(`[Router] Failed to process request ${requestHash}:`, err);
      }
    }
  );

  console.log(
    `[Router] Listening for ValidationRequest events (validator=${config.validatorAddress}, registry=${config.addresses.validationRegistry})`
  );
}
