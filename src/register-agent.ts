/**
 * Register a new agent on the Identity Registry.
 *
 * The Validation Registry requires the caller of validationRequest(..., agentId, ...)
 * to be the owner of agentId in the Identity Registry. This script registers a new
 * agent so your wallet becomes the owner of the returned agentId.
 *
 * Usage:
 *   RPC_URL=... REGISTRY_ADDRESS=... PRIVATE_KEY=... npm run build && node dist/register-agent.js
 *
 * Then set AGENT_ID=<returned id> and SUBMIT_PRIVATE_KEY=<same key> when running submit-onchain.
 */

import "dotenv/config";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet, JsonRpcProvider, Contract, type ContractTransactionReceipt } from "ethers";
import { VALIDATION_REGISTRY_ABI, IDENTITY_REGISTRY_ABI } from "./contracts/abi.js";
import { withRetryOnRateLimit } from "./utils/retry.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export interface RegisterAgentOptions {
  rpcUrl?: string;
  registryAddress?: string;
  privateKey?: string;
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (v == null || v === "") throw new Error(`Missing env: ${name}`);
  return v;
}

function getOptions(opts?: RegisterAgentOptions) {
  return {
    rpcUrl: opts?.rpcUrl ?? requireEnv("RPC_URL"),
    registryAddress: opts?.registryAddress ?? requireEnv("REGISTRY_ADDRESS"),
    privateKey: opts?.privateKey ?? process.env.REGISTER_PRIVATE_KEY ?? process.env.PRIVATE_KEY ?? undefined,
  };
}

export async function runRegisterAgent(opts?: RegisterAgentOptions): Promise<void> {
  const resolved = getOptions(opts);
  if (!resolved.privateKey) throw new Error("Set REGISTER_PRIVATE_KEY or PRIVATE_KEY (or pass --private-key)");

  const provider = new JsonRpcProvider(resolved.rpcUrl);
  const signer = new Wallet(resolved.privateKey, provider);

  const validationRegistry = new Contract(
    resolved.registryAddress,
    VALIDATION_REGISTRY_ABI,
    provider
  );
  const getIdentityRegistry = validationRegistry.getFunction("getIdentityRegistry");
  if (!getIdentityRegistry) throw new Error("Validation Registry has no getIdentityRegistry");
  const identityRegistryAddress = (await getIdentityRegistry()) as string;
  if (!identityRegistryAddress || identityRegistryAddress === ZERO_ADDRESS) {
    throw new Error("Identity Registry address is zero on this Validation Registry");
  }

  const identityRegistry = new Contract(
    identityRegistryAddress,
    IDENTITY_REGISTRY_ABI,
    signer
  );
  const registerFn = identityRegistry.getFunction("register");
  if (!registerFn) throw new Error("Identity Registry has no register()");

  const tx = await registerFn();
  console.log("Register tx sent:", tx.hash);
  const receipt = await withRetryOnRateLimit(
    (): Promise<ContractTransactionReceipt | null> => tx.wait(1)
  );
  if (!receipt) throw new Error("Tx not confirmed");

  // Parse Transfer(from, to, tokenId) from Identity Registry logs.
  const iface = identityRegistry.interface;
  const transferTopic = iface.getEvent("Transfer")?.topicHash;
  let agentId: bigint | null = null;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== identityRegistryAddress.toLowerCase()) continue;
    if (transferTopic && log.topics[0] !== transferTopic) continue;
    try {
      const parsed = iface.parseLog({ topics: log.topics as string[], data: log.data });
      if (parsed?.name === "Transfer") {
        const to = parsed.args.to;
        if (String(to).toLowerCase() === signer.address.toLowerCase()) {
          agentId = parsed.args.tokenId as bigint;
          break;
        }
      }
    } catch {
      /* ignore */
    }
  }
  if (agentId == null) {
    console.log("Tx confirmed. Check the contract events for the new agent (token) id.");
    console.log("Then set AGENT_ID to that id and SUBMIT_PRIVATE_KEY to", signer.address);
    return;
  }

  console.log("New agent registered.");
  console.log("  Agent ID:", agentId.toString());
  console.log("  Owner:  ", signer.address);
  console.log("");
  console.log("Next: wach submit --agent-id " + agentId.toString());
}

async function main(): Promise<void> {
  await runRegisterAgent();
}

const __filename = fileURLToPath(import.meta.url);
const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(__filename);
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
