import type { MandateJSON } from "@quillai-network/mandates-core";
import type { Receipt, SwapPayload, VerifierResult } from "../types/index.js";
import type { IVerifier } from "./interface.js";
import { registerVerifier } from "./registry.js";

function normalizeAddress(addr: string): string {
  return addr.toLowerCase();
}

export const swapReceiptVerifier: IVerifier = {
  name: "SwapReceiptVerifier",

  async verify(mandate: MandateJSON, receipt: Receipt): Promise<VerifierResult> {
    let score = 0;
    const notes: string[] = [];
    const payload = mandate.core.payload as unknown as SwapPayload;

    // 1. Chain ID match (20 pts)
    if (receipt.chainId === payload.chainId) {
      score += 20;
      notes.push("chainId matches (20/20)");
    } else {
      notes.push(
        `chainId mismatch: receipt=${receipt.chainId}, mandate=${payload.chainId} (0/20)`,
      );
    }

    // 2. tokenIn match (20 pts)
    if (normalizeAddress(receipt.tokenIn) === normalizeAddress(payload.tokenIn)) {
      score += 20;
      notes.push("tokenIn matches (20/20)");
    } else {
      notes.push(
        `tokenIn mismatch: receipt=${receipt.tokenIn}, mandate=${payload.tokenIn} (0/20)`,
      );
    }

    // 3. tokenOut match (20 pts)
    if (normalizeAddress(receipt.tokenOut) === normalizeAddress(payload.tokenOut)) {
      score += 20;
      notes.push("tokenOut matches (20/20)");
    } else {
      notes.push(
        `tokenOut mismatch: receipt=${receipt.tokenOut}, mandate=${payload.tokenOut} (0/20)`,
      );
    }

    // 4. amountIn at least as large as mandated (20 pts)
    if (BigInt(receipt.amountIn) >= BigInt(payload.amountIn)) {
      score += 20;
      notes.push("amountIn meets mandate requirement (20/20)");
    } else {
      notes.push(
        `amountIn insufficient: receipt=${receipt.amountIn}, mandate=${payload.amountIn} (0/20)`,
      );
    }

    // 5. amountOut meets minimum output (20 pts)
    if (BigInt(receipt.amountOut) >= BigInt(payload.minOut)) {
      score += 20;
      notes.push("amountOut meets minimum output (20/20)");
    } else {
      notes.push(
        `amountOut below minimum: receipt=${receipt.amountOut}, mandate minOut=${payload.minOut} (0/20)`,
      );
    }

    return { score, notes };
  },
};

registerVerifier("swap@1", swapReceiptVerifier);
