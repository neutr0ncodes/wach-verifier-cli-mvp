import { Contract, JsonRpcProvider, Wallet } from "ethers";
import type { Provider } from "ethers";
import { VALIDATION_REGISTRY_ABI } from "../contracts/abi.js";
import { logger } from "./logger.js";

export interface ValidationRequestEvent {
  validatorAddress: string;
  agentId: bigint;
  requestURI: string;
  requestHash: string;
}

export function createProvider(rpcUrl: string): JsonRpcProvider {
  return new JsonRpcProvider(rpcUrl);
}

export function createSigner(
  privateKey: string,
  provider: Provider,
): Wallet {
  return new Wallet(privateKey, provider);
}

export function getRegistryContract(
  address: string,
  signerOrProvider: Wallet | Provider,
): Contract {
  return new Contract(address, VALIDATION_REGISTRY_ABI, signerOrProvider);
}

// subscribes to validation registry filter by validator
export function listenForValidationRequests(
  registry: Contract,
  routerAddress: string,
  onRequest: (event: ValidationRequestEvent) => void,
): void {
  void registry.on(
    "ValidationRequest",
    (
      validatorAddress: string,
      agentId: bigint,
      requestURI: string,
      requestHash: string,
    ) => {
      if (
        validatorAddress.toLowerCase() === routerAddress.toLowerCase()
      ) {
        logger.info(
          {
            validatorAddress,
            agentId: agentId.toString(),
            requestHash,
          },
          "ValidationRequest received",
        );
        onRequest({
          validatorAddress,
          agentId,
          requestURI,
          requestHash,
        });
      }
    },
  );
  logger.info(
    { routerAddress },
    "Listening for ValidationRequest events",
  );
}

export async function submitValidationResponse(
  registry: Contract,
  requestHash: string,
  score: number,
  responseURI: string,
  responseHash: string,
  tag: string,
): Promise<string> {
  const response = Math.min(255, Math.max(0, score));

  logger.info(
    { requestHash, response, responseURI, tag },
    "Submitting validationResponse",
  );

  const fn = registry.getFunction("validationResponse");
  const tx = await fn(requestHash, response, responseURI, responseHash, tag);
  const receipt = await tx.wait(1);

  const txHash = receipt?.hash as string | undefined;
  logger.info(
    { txHash, blockNumber: receipt?.blockNumber },
    "validationResponse confirmed",
  );
  return txHash ?? tx.hash as string;
}
