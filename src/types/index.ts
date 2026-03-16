import type { MandateJSON } from "@quillai-network/mandates-core";

export interface SwapPayload {
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  minOut: string;
}

export interface Receipt {
  txHash: string;
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  amountOut: string;
  recipient: string;
  timestamp: number;
}

export interface ValidationPayload {
  agentId: number;
  mandate: MandateJSON;
  receipt: Receipt;
}

export interface VerifierResult {
  score: number;
  notes: string[];
}
