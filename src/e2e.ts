/**
 * Phase 8: End-to-end demo script.
 *
 * 1. Create a swap@1 Mandate using mandates-core SDK
 * 2. Sign as both client and server
 * 3. Construct a mock Receipt matching the mandate
 * 4. Build ValidationPayload and host at a local URI
 * 5. Submit validation request to the Router (processValidationRequest; with a live chain
 *    you would call validationRequest() on-chain and the router would pick it up via events)
 * 6. Router fetches payload, runs verifiers, aggregates score, stores response
 * 7. Query result (trust snapshot style: score, tag, response URI; with a live chain
 *    use: getSummary(agentId, [validatorAddress], tag) and getAgentValidations(agentId))
 *
 * Usage: npm run e2e
 */

import "dotenv/config";
import http from "node:http";
import { Wallet } from "ethers";
import { Mandate, caip10 } from "@quillai-network/mandates-core";
import { processValidationRequest } from "./router/router.js";
import { hashPayload } from "./utils/hash.js";
import type { Config } from "./config.js";
import type { ValidationPayload, Receipt } from "./types/index.js";

import "./verifiers/integrity.js";
import "./verifiers/swap-receipt.js";

const PORT = 39542;

async function runE2E(): Promise<void> {
  console.log("=== ERC-8004 Verification Protocol E2E ===\n");

  const client = Wallet.createRandom();
  const server = Wallet.createRandom();
  const chainId = 1;

  const deadline = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const payloadDeadline = "2025-12-31T00:00:00Z";
  const tokenIn = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
  const tokenOut = "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599";
  const amountIn = "100000000";
  const minOut = "165000";

  const mandate = new Mandate({
    mandateId: "01J9X9A3T3DMD3M3CYAJW1Y0SZ",
    version: "0.1.0",
    client: caip10(chainId, client.address),
    server: caip10(chainId, server.address),
    createdAt: new Date().toISOString(),
    deadline,
    intent: "Swap 100 USDC for WBTC",
    core: {
      kind: "swap@1",
      payload: {
        chainId,
        tokenIn,
        tokenOut,
        amountIn,
        minOut,
        recipient: client.address,
        deadline: payloadDeadline,
      },
    },
    signatures: {},
  });

  await mandate.signAsServer(server, "eip191");
  await mandate.signAsClient(client, "eip191");

  const mandateJson = mandate.toJSON();
  if (!mandateJson || typeof mandateJson !== "object") {
    throw new Error("Mandate toJSON failed");
  }

  const receipt: Receipt = {
    txHash: "0x" + "ab".repeat(32),
    chainId,
    tokenIn,
    tokenOut,
    amountIn,
    amountOut: minOut,
    recipient: client.address,
    timestamp: Math.floor(Date.now() / 1000),
  };

  const agentId = 42;
  const payload: ValidationPayload = {
    agentId,
    mandate: mandateJson as ValidationPayload["mandate"],
    receipt,
  };

  const requestHash = hashPayload(payload);
  const payloadJson = JSON.stringify(payload);

  const serverInstance = http.createServer((req, res) => {
    if (req.url === "/" || req.url === "/payload") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(payloadJson);
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise<void>((resolve) => {
    serverInstance.listen(PORT, "127.0.0.1", () => resolve());
  });

  const requestURI = `http://127.0.0.1:${PORT}/`;
  const config: Config = {
    rpcUrl: "http://127.0.0.1:8545",
    privateKey: "0x0000000000000000000000000000000000000000000000000000000000000001",
    validatorAddress: "0x0000000000000000000000000000000000000000",
    network: "hardhat",
    addresses: {
      identityRegistry: "0x0000000000000000000000000000000000000000",
      reputationRegistry: "0x0000000000000000000000000000000000000000",
      validationRegistry: "0x0000000000000000000000000000000000000000",
    },
    responseStorageDir: "./storage/e2e-responses",
  };

  try {
    const result = await processValidationRequest(requestHash, requestURI, config);

    console.log("Request hash:", requestHash);
    console.log("Request URI:", requestURI);
    console.log("\n--- Result ---");
    console.log("Final score (0-100):", result.finalScore);
    console.log("Tag:", result.tag);
    console.log("Response URI:", result.responseURI);
    console.log("Response hash:", result.responseHash);

    if (result.finalScore < 80) {
      throw new Error(`Expected score >= 80 for valid mandate+receipt, got ${result.finalScore}`);
    }

    // 7. Trust snapshot (query result)
    console.log("\n--- Trust snapshot (validation result) ---");
    console.log(`Agent ID: ${agentId}`);
    console.log(`Validation count: 1`);
    console.log(`Average score (0-100): ${result.finalScore}`);
    console.log(`Tag: ${result.tag}`);
    console.log(`Response URI: ${result.responseURI}`);
    console.log("(With a live chain, run: npm run trust -- --agent-id 42 to query getSummary / getAgentValidations)");

    console.log("\nE2E passed: verification pipeline produced score", result.finalScore);
  } finally {
    serverInstance.close();
  }
}

runE2E().catch((err) => {
  console.error("E2E failed:", err);
  process.exit(1);
});
