import type { MandateJSON } from "@quillai-network/mandates-core";
import type { Receipt, VerifierResult } from "../types/index.js";

export interface IVerifier {
  name: string;
  verify(mandate: MandateJSON, receipt: Receipt): Promise<VerifierResult>;
}
