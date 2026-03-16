import { Mandate, type MandateJSON } from "@quillai-network/mandates-core";
import type { Receipt, VerifierResult } from "../types/index.js";
import type { IVerifier } from "./interface.js";
import { registerVerifier } from "./registry.js";

const REQUIRED_FIELDS = [
  "mandateId",
  "version",
  "client",
  "server",
  "core",
  "signatures",
] as const;

export const integrityVerifier: IVerifier = {
  name: "MandateIntegrityVerifier",

  async verify(mandate: MandateJSON, _receipt: Receipt): Promise<VerifierResult> {
    let score = 0;
    const notes: string[] = [];
    const record = mandate as unknown as Record<string, unknown>;

    // 1. Required fields present (25 pts, proportional)
    const present = REQUIRED_FIELDS.filter((f) => record[f] != null);
    const fieldScore = Math.round((present.length / REQUIRED_FIELDS.length) * 25);
    score += fieldScore;

    if (fieldScore < 25) {
      const missing = REQUIRED_FIELDS.filter((f) => record[f] == null);
      notes.push(`Missing fields: ${missing.join(", ")} (${fieldScore}/25)`);
    } else {
      notes.push("All required fields present (25/25)");
    }

    // 2. Deadline not expired (25 pts)
    if (mandate.deadline) {
      const deadlineMs = new Date(mandate.deadline).getTime();
      if (deadlineMs > Date.now()) {
        score += 25;
        notes.push("Deadline valid (25/25)");
      } else {
        notes.push(`Deadline expired: ${mandate.deadline} (0/25)`);
      }
    } else {
      notes.push("Deadline missing (0/25)");
    }

    // Reconstruct a Mandate instance for SDK-based signature verification
    let m: Mandate;
    try {
      m = Mandate.fromObject(mandate);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      notes.push(`Cannot reconstruct mandate: ${msg}`);
      notes.push("Server signature: skipped (0/25)");
      notes.push("Client signature: skipped (0/25)");
      return { score, notes };
    }

    // 3. Server signature valid (25 pts)
    try {
      m.verifyRole("server");
      score += 25;
      notes.push("Server signature valid (25/25)");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      notes.push(`Server signature invalid: ${msg} (0/25)`);
    }

    // 4. Client signature valid (25 pts)
    try {
      m.verifyRole("client");
      score += 25;
      notes.push("Client signature valid (25/25)");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      notes.push(`Client signature invalid: ${msg} (0/25)`);
    }

    return { score, notes };
  },
};

registerVerifier("*", integrityVerifier);
