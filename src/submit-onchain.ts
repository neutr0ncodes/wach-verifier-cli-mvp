/**
 * Submit a validation request on-chain and simulate verification.
 *
 * 1. Creates a swap@1 mandate + receipt, serves payload at a local URL.
 * 2. Computes requestHash with the SAME hash the router uses (SHA256 of raw JSON).
 * 3. Calls validationRequest(routerAddress, agentId, requestURI, requestHash) on the
 *    Validation Registry contract.
 * 4. Polls the router's GET /responses/:requestHash until the router has processed and stored
 *    the response, then exits (no fixed 90s wait).
 *
 * Prerequisites:
 * - The wallet that calls validationRequest (SUBMIT_PRIVATE_KEY or PRIVATE_KEY) must be
 *   the OWNER of agentId in the Identity Registry. Otherwise the contract reverts "not authorized".
 *   → Register an agent first: call register() on the Identity Registry (see addresses.ts);
 *     use the returned agentId and the same wallet as SUBMIT_PRIVATE_KEY.
 * - Router is already running (npm start) with same RPC, REGISTRY_ADDRESS, ROUTER_ADDRESS.
 * - requestURI must be reachable by the router (localhost works if router runs on same machine).
 *
 * Usage:
 *   npm run build && node dist/submit-onchain.js
 *
 * Optional: AGENT_ID=42 PAYLOAD_PORT=3999 SUBMIT_PRIVATE_KEY=0x... ROUTER_HTTP_URL=http://localhost:3000
 */

import "dotenv/config";
import http from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet, JsonRpcProvider, Contract } from "ethers";
import { Mandate, caip10 } from "@quillai-network/mandates-core";
import { computeHash } from "./router/payload.js";
import { VALIDATION_REGISTRY_ABI, IDENTITY_REGISTRY_ABI } from "./contracts/abi.js";
import { withRetryOnRateLimit } from "./utils/retry.js";
import type { ValidationPayload, Receipt } from "./types/index.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const POLL_INTERVAL_MS = 800;
const POLL_TIMEOUT_MS = 60_000; // stop polling after 60s

export interface SubmitOnchainOptions {
  rpcUrl?: string;
  registryAddress?: string;
  routerAddress?: string;
  privateKey?: string;
  agentId?: number;
  payloadPort?: number;
  routerHttpUrl?: string;
  requestUri?: string;
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (v == null || v === "") throw new Error(`Missing env: ${name}`);
  return v;
}

function getOptions(opts?: SubmitOnchainOptions) {
  const payloadPort = opts?.payloadPort ?? parseInt(process.env.PAYLOAD_PORT ?? "3999", 10);
  const agentId = opts?.agentId ?? parseInt(process.env.AGENT_ID ?? "1983", 10);
  const routerHttpUrl = opts?.routerHttpUrl ?? process.env.ROUTER_HTTP_URL ?? "http://localhost:3000";
  return {
    rpcUrl: opts?.rpcUrl ?? requireEnv("RPC_URL"),
    registryAddress: opts?.registryAddress ?? requireEnv("REGISTRY_ADDRESS"),
    routerAddress: opts?.routerAddress ?? requireEnv("ROUTER_ADDRESS"),
    privateKey: opts?.privateKey ?? process.env.SUBMIT_PRIVATE_KEY ?? process.env.PRIVATE_KEY ?? undefined,
    agentId,
    payloadPort,
    routerHttpUrl,
    requestUri: opts?.requestUri ?? process.env.REQUEST_URI ?? undefined,
  };
}

export async function runSubmitOnchain(opts?: SubmitOnchainOptions): Promise<void> {
  const o = getOptions(opts);
  if (!o.privateKey) throw new Error("Set SUBMIT_PRIVATE_KEY or PRIVATE_KEY (or pass --private-key)");

  const client = Wallet.createRandom();
  const server = Wallet.createRandom();
  const chainId = 1;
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
    deadline: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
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
        deadline: "2025-12-31T00:00:00Z",
      },
    },
    signatures: {},
  });

  await mandate.signAsServer(server, "eip191");
  await mandate.signAsClient(client, "eip191");

  const mandateJson = mandate.toJSON();
  if (!mandateJson || typeof mandateJson !== "object") throw new Error("Mandate toJSON failed");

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

  const payload: ValidationPayload = {
    agentId: o.agentId,
    mandate: mandateJson as ValidationPayload["mandate"],
    receipt,
  };

  // Same serialization as we serve; router verifies with SHA256(raw)
  const rawPayload = JSON.stringify(payload, null, 2);
  const requestHash = computeHash(rawPayload);

  const requestURI = o.requestUri ?? `http://localhost:${o.payloadPort}/payload.json`;

  let serverInstance: http.Server | null = null;
  if (!o.requestUri) {
    serverInstance = http.createServer((req, res) => {
      if (req.url === "/payload.json" || req.url === "/") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(rawPayload);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((resolve) => {
      serverInstance!.listen(o.payloadPort, "127.0.0.1", () => resolve());
    });
    console.log(`Payload server: http://localhost:${o.payloadPort}/payload.json`);
  } else {
    console.log(`Using REQUEST_URI: ${requestURI}`);
  }

  console.log(`Request hash (SHA256): ${requestHash}`);
  console.log(`Agent ID: ${o.agentId}, Router: ${o.routerAddress}\n`);

  const provider = new JsonRpcProvider(o.rpcUrl);
  const signer = new Wallet(o.privateKey, provider);
  const registry = new Contract(o.registryAddress, VALIDATION_REGISTRY_ABI, signer);

  // Validation Registry only allows the owner of agentId (in Identity Registry) to call validationRequest.
  const getIdentityRegistry = registry.getFunction("getIdentityRegistry");
  if (getIdentityRegistry) {
    const identityRegistryAddress = (await getIdentityRegistry()) as string;
    if (identityRegistryAddress && identityRegistryAddress !== ZERO_ADDRESS) {
      const identityRegistry = new Contract(
        identityRegistryAddress,
        IDENTITY_REGISTRY_ABI,
        provider
      );
      const ownerOfFn = identityRegistry.getFunction("ownerOf");
      if (ownerOfFn) {
        let owner: string;
        try {
          owner = (await ownerOfFn(o.agentId)) as string;
        } catch {
          throw new Error(
            `Agent ID ${o.agentId} is not registered in the Identity Registry. ` +
              `Register first: call register() on the Identity Registry at ${identityRegistryAddress} ` +
              `with the wallet you use for SUBMIT_PRIVATE_KEY, then set AGENT_ID to the returned id.`
          );
        }
        const ownerNorm = owner?.toLowerCase();
        const signerNorm = signer.address.toLowerCase();
        if (!ownerNorm || ownerNorm === ZERO_ADDRESS.toLowerCase()) {
          throw new Error(
            `Agent ID ${o.agentId} has no owner in the Identity Registry. Register an agent first (call register()).`
          );
        }
        if (ownerNorm !== signerNorm) {
          throw new Error(
            `Only the owner of agentId ${o.agentId} can call validationRequest. ` +
              `Owner is ${owner}. Your signer is ${signer.address}. ` +
              `Set SUBMIT_PRIVATE_KEY to the owner wallet, or register a new agent with your wallet and use that AGENT_ID.`
          );
        }
        console.log(`Agent ID ${o.agentId} owner check passed (${signer.address}).`);
      }
    }
  }

  const validationRequestFn = registry.getFunction("validationRequest");
  if (!validationRequestFn) throw new Error("validationRequest not on contract");

  const tx = await withRetryOnRateLimit(() =>
    validationRequestFn(o.routerAddress, o.agentId, requestURI, requestHash)
  );
  console.log("Tx sent:", tx.hash);
  type WaitResult = Awaited<ReturnType<typeof tx.wait>>;
  const receiptTx: WaitResult | null = await withRetryOnRateLimit((): Promise<WaitResult> => tx.wait(1)).catch(() => null);
  if (receiptTx) console.log("Confirmed in block:", receiptTx.blockNumber);

  const normalizedHash = requestHash.toLowerCase();
  const responseUrl = `${o.routerHttpUrl.replace(/\/$/, "")}/responses/${encodeURIComponent(normalizedHash)}`;

  if (serverInstance) {
    console.log("\nWaiting for router to fetch payload and post response...");
    const start = Date.now();
    let response: unknown = null;
    while (Date.now() - start < POLL_TIMEOUT_MS) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      try {
        const res = await fetch(responseUrl);
        if (res.ok) {
          response = (await res.json()) as unknown;
          break;
        }
      } catch {
        /* router may not be up or not yet processed */
      }
    }
    serverInstance.close();
    if (response) {
      const r = response as { finalScore?: number; tag?: string; responseURI?: string };
      console.log("Router responded. Final score:", r.finalScore ?? "(see below)");
      if (r.tag != null) console.log("Tag:", r.tag);
      if (r.responseURI != null) console.log("Response URI:", r.responseURI);
    } else {
      console.log("Timeout waiting for router response. Check router is running and query later: wach trust --agent-id " + o.agentId);
    }
  } else {
    console.log("Payload served via REQUEST_URI. Query score: wach trust --agent-id " + o.agentId);
  }
}

async function main(): Promise<void> {
  await runSubmitOnchain();
}

const __filename = fileURLToPath(import.meta.url);
const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(__filename);
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
