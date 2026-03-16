import "dotenv/config";
import { getAddress } from "ethers";
import type { NetworkAddresses } from "./contracts/addresses.js";
import { ADDRESSES } from "./contracts/addresses.js";

export interface Config {
  rpcUrl: string;
  privateKey: string;
  validatorAddress: string;
  network: string;
  addresses: NetworkAddresses;
  /** Base URL for response URIs (e.g. http://localhost:3000/responses/) - used when storing responses locally */
  responseBaseUrl?: string | undefined;
  /** Directory to store response payloads (MVP local file storage) */
  responseStorageDir: string;
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (v == null || v === "") {
    throw new Error(`Missing required env: ${name}`);
  }
  return v;
}

export function loadConfig(): Config {
  const network = process.env.NETWORK ?? "hardhat";
  const addresses = ADDRESSES[network];
  if (!addresses) {
    throw new Error(`Unknown network: ${network}. Known: ${Object.keys(ADDRESSES).join(", ")}`);
  }

  const rpcUrl = requireEnv("RPC_URL");
  const privateKey = requireEnv("PRIVATE_KEY");
  const validatorAddress = requireEnv("VALIDATOR_ADDRESS");

  // Ensure validator address is checksummed
  const validatorAddressChecksum = getAddress(validatorAddress);

  return {
    rpcUrl,
    privateKey,
    validatorAddress: validatorAddressChecksum,
    network,
    addresses,
    responseBaseUrl: process.env.RESPONSE_BASE_URL ?? undefined,
    responseStorageDir: process.env.RESPONSE_STORAGE_DIR ?? "./storage/responses",
  };
}
