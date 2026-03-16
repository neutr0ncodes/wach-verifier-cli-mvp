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
import { Wallet, JsonRpcProvider, Contract } from "ethers";
import { VALIDATION_REGISTRY_ABI, IDENTITY_REGISTRY_ABI } from "./contracts/abi.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (v == null || v === "") throw new Error(`Missing env: ${name}`);
  return v;
}

async function main(): Promise<void> {
  const rpcUrl = requireEnv("RPC_URL");
  const registryAddress = requireEnv("REGISTRY_ADDRESS");
  const privateKey = process.env.REGISTER_PRIVATE_KEY ?? process.env.PRIVATE_KEY;
  if (!privateKey) throw new Error("Set REGISTER_PRIVATE_KEY or PRIVATE_KEY");

  const provider = new JsonRpcProvider(rpcUrl);
  const signer = new Wallet(privateKey, provider);

  const validationRegistry = new Contract(
    registryAddress,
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
  const receipt = await tx.wait(1);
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
  console.log("Next: AGENT_ID=" + agentId.toString() + " SUBMIT_PRIVATE_KEY=<same key> npm run submit-onchain");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
