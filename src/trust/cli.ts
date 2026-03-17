/**
 * Trust Snapshot CLI
 *
 * Given an agentId, show average/latest validation score(s) from the ERC-8004 Validation Registry.
 * If ROUTER_HTTP_URL is set, fetches each validation's breakdown from the router (individual
 * verifier scores: MandateIntegrityVerifier, SwapReceiptVerifier, etc.).
 *
 * Usage:
 *   npx ts-node src/trust/cli.ts --agent-id 42
 *   npx ts-node src/trust/cli.ts --agent-id 42 --validator 0x...
 *   RPC_URL=... VALIDATION_REGISTRY_ADDRESS=0x... node dist/trust/cli.js --agent-id 42
 *   ROUTER_HTTP_URL=http://localhost:3000 node dist/trust/cli.js --agent-id 42  # include per-verifier scores
 */

import "dotenv/config";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { JsonRpcProvider, Contract } from "ethers";
import { VALIDATION_REGISTRY_ABI } from "../contracts/abi.js";
import { ADDRESSES } from "../contracts/addresses.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

interface RouterResponse {
  breakdown?: Array<{ verifier: string; result: { score: number; notes?: string[] } }>;
}

async function fetchRouterBreakdown(
  routerHttpUrl: string,
  requestHash: string
): Promise<RouterResponse | null> {
  const normalizedHash = requestHash.toLowerCase();
  const url = `${routerHttpUrl.replace(/\/$/, "")}/responses/${encodeURIComponent(normalizedHash)}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as RouterResponse;
  } catch {
    return null;
  }
}

export interface TrustOptions {
  agentId: number;
  validatorAddress?: string;
  network?: string;
  rpcUrl?: string;
  registryAddress?: string;
  routerHttpUrl?: string;
}

async function main(opts: TrustOptions): Promise<void> {
  const { agentId, validatorAddress, network } = opts;
  const rpcUrl = opts.rpcUrl ?? process.env.RPC_URL;
  const registryAddress = opts.registryAddress ?? process.env.VALIDATION_REGISTRY_ADDRESS;

  if (!rpcUrl) {
    console.error("Missing RPC_URL environment variable (or pass --rpc-url)");
    process.exit(1);
  }

  const net = network ?? process.env.NETWORK ?? "base-sepolia";
  const addresses = ADDRESSES[net];
  if (!addresses) {
    console.error(`Unknown network: ${net}. Known: ${Object.keys(ADDRESSES).join(", ")}`);
    process.exit(1);
  }

  const resolvedRegistry = registryAddress ?? addresses.validationRegistry;
  if (!resolvedRegistry || resolvedRegistry === ZERO_ADDRESS) {
    console.error(
      "Validation Registry is not deployed on this network (address is zero). " +
        "Set VALIDATION_REGISTRY_ADDRESS to a deployed contract address, or use a network with a deployed registry."
    );
    process.exit(1);
  }

  const provider = new JsonRpcProvider(rpcUrl);
  const registry = new Contract(resolvedRegistry, VALIDATION_REGISTRY_ABI, provider);

  console.log(`\nTrust snapshot for agentId=${agentId}`);
  console.log(`Network: ${net}, Registry: ${resolvedRegistry}\n`);

  try {
    const getSummaryFn = registry.getFunction("getSummary");
    const getAgentValidationsFn = registry.getFunction("getAgentValidations");
    const getValidationStatusFn = registry.getFunction("getValidationStatus");
    if (!getSummaryFn || !getAgentValidationsFn || !getValidationStatusFn) {
      throw new Error("Validation Registry ABI missing required functions");
    }

    const validatorAddresses = validatorAddress ? [validatorAddress] : [];
    const [count, averageResponse] = (await getSummaryFn(
      agentId,
      validatorAddresses,
      ""
    )) as [bigint, number];

    console.log("--- Summary ---");
    console.log(`Validation count: ${count}`);
    console.log(`Average score (0-100): ${averageResponse}`);

    const requestHashes = (await getAgentValidationsFn(agentId)) as string[];
    const routerHttpUrl = opts.routerHttpUrl ?? process.env.ROUTER_HTTP_URL;
    console.log(`\n--- Validation request hashes (${requestHashes.length}) ---`);
    if (requestHashes.length === 0) {
      console.log("(none)");
    } else {
      for (const hash of requestHashes) {
        const [validatorAddr, _agentId, response, _responseHash, tag, lastUpdate] =
          (await getValidationStatusFn(hash)) as [string, bigint, number, string, string, bigint];
        console.log(`  ${hash}`);
        console.log(`    validator: ${validatorAddr}, score: ${response}, tag: ${tag || "(none)"}, lastUpdate: ${lastUpdate}`);
        if (routerHttpUrl) {
          const routerRes = await fetchRouterBreakdown(routerHttpUrl, hash);
          if (routerRes?.breakdown && routerRes.breakdown.length > 0) {
            console.log(`    breakdown:`);
            for (const b of routerRes.breakdown) {
              console.log(`      ${b.verifier}: ${b.result.score}`);
            }
          }
        }
      }
    }
    console.log("");
  } catch (err) {
    console.error("Error querying Validation Registry:", err);
    process.exit(1);
  }
}

export async function runTrust(opts: TrustOptions): Promise<void> {
  await main(opts);
}

function parseArgs(): TrustOptions {
  const args = process.argv.slice(2);
  let agentId: number | undefined;
  let validatorAddress: string | undefined;
  let network: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--agent-id" && args[i + 1] !== undefined) {
      agentId = parseInt(args[i + 1]!, 10);
      i++;
    } else if (args[i] === "--validator" && args[i + 1] !== undefined) {
      validatorAddress = args[i + 1];
      i++;
    } else if (args[i] === "--network" && args[i + 1] !== undefined) {
      network = args[i + 1];
      i++;
    }
  }

  if (agentId === undefined || Number.isNaN(agentId) || agentId < 0) {
    console.error("Usage: wach trust --agent-id <number> [--validator <address>] [--network <network>]");
    process.exit(1);
  }

  const out: TrustOptions = { agentId };
  if (validatorAddress !== undefined) out.validatorAddress = validatorAddress;
  if (network !== undefined) out.network = network;
  return out;
}

const __filename = fileURLToPath(import.meta.url);
const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(__filename);
if (isMain) {
  runTrust(parseArgs()).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
