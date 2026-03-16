import "dotenv/config";
import express from "express";
import { Contract } from "ethers";
import { logger } from "./logger.js";
import { fetchPayload, verifyPayloadHash, computeHash } from "./payload.js";
import { aggregateScores } from "./scoring.js";
import type { NamedVerifierResult } from "./scoring.js";
import {
  createProvider,
  createSigner,
  getRegistryContract,
  listenForValidationRequests,
  submitValidationResponse,
} from "./chain.js";
import {
  isDuplicate,
  markProcessed,
  storeResponse,
  getResponse,
} from "./store.js";
import type { StoredResponse } from "./store.js";
import { getVerifiers } from "../verifiers/registry.js";

import "../verifiers/integrity.js";
import "../verifiers/swap-receipt.js";

const PORT = parseInt(process.env.PORT ?? "3000", 10);

// ---------------------------------------------------------------------------
// Pipeline: fetch → verify hash → run verifiers → aggregate → submit on-chain
// ---------------------------------------------------------------------------

export async function processValidationRequest(
  requestURI: string,
  requestHash: string,
  agentId: string,
  registry: Contract | undefined,
  baseUrl: string | undefined,
): Promise<StoredResponse> {
  const log = logger.child({ requestHash, agentId });

  if (isDuplicate(requestHash)) {
    log.warn("Duplicate request — skipping");
    const existing = getResponse(requestHash);
    if (existing) return existing;
    throw new Error("Duplicate request with no stored response");
  }
  markProcessed(requestHash);

  log.info({ requestURI }, "Fetching payload");
  const { raw, parsed } = await fetchPayload(requestURI);

  if (!verifyPayloadHash(raw, requestHash)) {
    log.error("Payload hash mismatch");
    throw new Error(`Payload hash mismatch: expected ${requestHash}`);
  }
  log.info("Payload hash verified");

  const core = parsed.mandate.core as unknown as Record<string, unknown>;
  const kind =
    typeof core?.kind === "string" ? core.kind : "*";

  const verifiers = getVerifiers(kind);
  log.info(
    { kind, verifierCount: verifiers.length },
    "Routing to verifiers",
  );

  const results: NamedVerifierResult[] = await Promise.all(
    verifiers.map(async (v) => ({
      verifier: v.name,
      result: await v.verify(parsed.mandate, parsed.receipt),
    })),
  );

  const { finalScore, breakdown } = aggregateScores(results);
  log.info({ finalScore }, "Scores aggregated");

  const responseURI = baseUrl
    ? `${baseUrl}/responses/${requestHash}`
    : `http://localhost:${PORT}/responses/${requestHash}`;

  const responseBody = JSON.stringify({
    requestHash,
    agentId,
    mandateKind: kind,
    finalScore,
    breakdown,
    processedAt: Date.now(),
  });
  const responseHash = computeHash(responseBody);

  const stored: StoredResponse = {
    requestHash,
    agentId,
    mandateKind: kind,
    finalScore,
    breakdown,
    responseURI,
    responseHash,
    processedAt: Date.now(),
  };

  if (registry) {
    try {
      const txHash = await submitValidationResponse(
        registry,
        requestHash,
        finalScore,
        responseURI,
        responseHash,
        kind,
      );
      const withTx: StoredResponse = { ...stored, txHash };
      storeResponse(requestHash, withTx);
      log.info({ txHash, finalScore }, "Validation complete");
      return withTx;
    } catch (err) {
      log.error({ err }, "Failed to submit on-chain response");
    }
  }

  storeResponse(requestHash, stored);
  log.info({ finalScore }, "Validation complete (off-chain)");
  return stored;
}

// ---------------------------------------------------------------------------
// Express application
// ---------------------------------------------------------------------------

export function createApp(
  registry: Contract | undefined,
  baseUrl: string | undefined,
) {
  const app = express();
  app.use(express.json());

  app.post("/validate", (req, res) => {
    const body = req.body as {
      requestURI?: string;
      requestHash?: string;
      agentId?: string;
    };

    if (!body.requestURI || !body.requestHash) {
      res
        .status(400)
        .json({ error: "requestURI and requestHash are required" });
      return;
    }

    res.status(202).json({ status: "accepted", requestHash: body.requestHash });

    processValidationRequest(
      body.requestURI,
      body.requestHash,
      body.agentId ?? "unknown",
      registry,
      baseUrl,
    ).catch((err: unknown) => {
      logger.error(
        { err, requestHash: body.requestHash },
        "Validation processing failed",
      );
    });
  });

  app.get("/responses/:requestHash", (req, res) => {
    const stored = getResponse(req.params.requestHash);
    if (!stored) {
      res.status(404).json({ error: "Response not found" });
      return;
    }
    res.json(stored);
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", timestamp: Date.now() });
  });

  return app;
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

export async function startRouter(): Promise<void> {
  const rpcUrl = process.env.RPC_URL;
  const privateKey = process.env.PRIVATE_KEY;
  const registryAddress = process.env.REGISTRY_ADDRESS;
  const routerAddress = process.env.ROUTER_ADDRESS;
  const baseUrl = process.env.BASE_URL;

  let registry: Contract | undefined;

  if (rpcUrl && privateKey && registryAddress) {
    const provider = createProvider(rpcUrl);
    const signer = createSigner(privateKey, provider);
    registry = getRegistryContract(registryAddress, signer);

    if (routerAddress) {
      listenForValidationRequests(registry, routerAddress, (event) => {
        processValidationRequest(
          event.requestURI,
          event.requestHash,
          event.agentId.toString(),
          registry,
          baseUrl,
        ).catch((err: unknown) => {
          logger.error(
            { err, requestHash: event.requestHash },
            "Event-driven validation failed",
          );
        });
      });
    }
  } else {
    logger.warn(
      "Blockchain config incomplete — running in HTTP-only mode",
    );
  }

  const app = createApp(registry, baseUrl);

  app.listen(PORT, () => {
    logger.info({ port: PORT }, "Router service started");
  });
}
