# ERC-8004 Verification Protocol

A minimal verification protocol on top of the [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) Validation Registry that produces a **0–100 validation score** for an agent task using:

- A **signed Mandate** (client + server signatures)
- An **action receipt** (agent’s execution evidence)
- **Ranking** derived from Mandate core attributes (primitive-specific fields)

## Architecture

```mermaid
flowchart TD
    Agent["Agent (owner of agentId)"] -->|"1. validationRequest(routerAddr, agentId, requestURI, requestHash)"| VR["ERC-8004 Validation Registry"]
    VR -->|"2. emit ValidationRequest event"| Router["Router Service (validatorAddress)"]
    Router -->|"3. fetch requestURI"| Storage["IPFS / HTTP storage"]
    Storage -->|"4. payload: mandate + receipt"| Router
    Router -->|"5a. route by mandate.core.kind"| IV["Mandate Integrity Verifier"]
    Router -->|"5b. route by mandate.core.kind"| SV["Swap@1 Receipt Verifier"]
    IV -->|"6a. score: 0-100 + notes"| Router
    SV -->|"6b. score: 0-100 + notes"| Router
    Router -->|"7. average(scores) -> finalScore"| Router
    Router -->|"8. upload response payload"| Storage2["Response storage"]
    Router -->|"9. validationResponse(...)"| VR
    CLI["Trust CLI"] -->|"getSummary / getAgentValidations"| VR
```

## Components

| Component | Description |
|-----------|-------------|
| **Router** | Single validator address; listens for `ValidationRequest` events, fetches payload from `requestURI`, verifies `requestHash`, routes by `mandate.core.kind`, runs verifiers, aggregates scores, submits `validationResponse(0-100)` on-chain. |
| **Mandate Integrity Verifier** | Validates required fields, deadline, and client/server signatures (via `@quillai-network/mandates-core`). Score 0–100. |
| **Swap@1 Receipt Verifier** | Validates receipt against `mandate.core.payload` (chainId, tokenIn/Out, amountIn, minOut). Score 0–100. |
| **Trust CLI** | Given an `agentId`, shows average/latest validation scores from the Validation Registry. |

## Prerequisites

- Node.js 20+
- `npm install`

## How to Run End-to-End

1. **Install and build**

   ```bash
   npm install
   npm run build
   ```

2. **Run the E2E demo (no chain required)**

   The demo creates a signed `swap@1` Mandate, a mock receipt, serves the payload over HTTP, runs the verification pipeline, and prints the final score and response URI.

   ```bash
   npm run e2e
   ```

   You should see a final score (e.g. 100) and a response file under `./storage/e2e-responses/`.

3. **Run the Router (with a chain)**

   Set env vars and start the router so it listens for `ValidationRequest` events and submits `validationResponse`:

   ```bash
   export RPC_URL="https://sepolia.base.org"
   export PRIVATE_KEY="0x..."
   export VALIDATOR_ADDRESS="0x..."   # your router EOA
   export NETWORK=base-sepolia
   export VALIDATION_REGISTRY_ADDRESS="0x..."  # if different from network default
   npm run start
   ```

   The app starts an HTTP server (default port 3000) and subscribes to the Validation Registry. For each request targeting `VALIDATOR_ADDRESS`, it fetches the payload, runs verifiers, aggregates, and calls `validationResponse(...)`.

4. **Query trust snapshot for an agent**

   ```bash
   export RPC_URL="https://sepolia.base.org"
   export VALIDATION_REGISTRY_ADDRESS="0x..."
   npm run trust -- --agent-id 42
   ```

   Optional: `--validator 0x...` to filter by validator, `--network base-sepolia` (or set `NETWORK`).

---

### On-chain end-to-end flow (register → submit → trust score)

1. **register-agent** — Register an agent on the Identity Registry (get an `agentId`).
2. **Start the router** — So it can listen for events and submit the score.
3. **submit-onchain** — Call `validationRequest`; the router processes and posts the score.
4. **trust** — Query the agent’s validation count and average score.

You can use the **Wach CLI** for steps 1, 3, and 4 (see below), or the npm scripts. Run the four steps in order. Have the router running (step 2) before you run submit (step 3).

#### Wach CLI

After `npm run build`, run the CLI via the npm script or npx (from the project directory):

```bash
# Register a new agent (get an agent ID)
npm run wach -- register
# Or: npx wach register
# With flags: npm run wach -- register --rpc-url <url> --registry <address> --private-key <key>

# Submit a validation request (router must be running)
npm run wach -- submit --agent-id <id>
# Or: npx wach submit --agent-id 123 --router-url http://localhost:3000

# Query trust snapshot for an agent
npm run wach -- trust --agent-id <id>
# Or: npx wach trust --agent-id 123 --validator 0x... --network base-sepolia
```

To use the `wach` command directly, run `npm link` in the project once. Use `npm run wach -- --help` and `npm run wach -- <command> --help` for all options. Env vars (e.g. `RPC_URL`, `REGISTRY_ADDRESS`, `PRIVATE_KEY`) are used when flags are not provided.

**Step 1 — Register an agent**

The Validation Registry allows only the **owner of `agentId`** (in the Identity Registry) to call `validationRequest`. Register once per agent:

```bash
export RPC_URL="https://sepolia.base.org"
export REGISTRY_ADDRESS="0x..."   # Validation Registry
export PRIVATE_KEY="0x..."        # wallet that will own the agent (and later call validationRequest)
npm run register-agent
# Or: wach register
```

You’ll see something like: `Agent ID: 123` and `Owner: 0x...`. Note the agent ID for the next step.

**Step 2 — Start the router** (keep this running in a separate terminal)

```bash
export RPC_URL="https://sepolia.base.org"
export REGISTRY_ADDRESS="0x..."
export ROUTER_ADDRESS="0x..."     # your validator address (e.g. router wallet)
export PRIVATE_KEY="0x..."        # router wallet (submits validationResponse)
npm run start
```

**Step 3 — Submit a validation request**

Uses the agent from step 1 and the same wallet. The router from step 2 will pick up the event, run verifiers, and submit the score.

```bash
export AGENT_ID=123               # from step 1
export SUBMIT_PRIVATE_KEY="0x..." # same wallet that owns agent 123 (step 1)
export ROUTER_ADDRESS="0x..."     # same as in step 2
npm run submit-onchain
# Or: wach submit --agent-id 123
```

**Step 4 — Get the trust score for the agent**

After the router has processed the request and submitted `validationResponse`:

```bash
export RPC_URL="https://sepolia.base.org"
export VALIDATION_REGISTRY_ADDRESS="0x..."   # or REGISTRY_ADDRESS
npm run trust -- --agent-id 123
# Or: wach trust --agent-id 123
```

Optional: `--validator 0x...` (your `ROUTER_ADDRESS`) to filter by validator.

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `RPC_URL` | Yes (router / trust) | JSON-RPC endpoint for the chain |
| `PRIVATE_KEY` | Yes (router) | Signer for submitting `validationResponse` |
| `VALIDATOR_ADDRESS` | Yes (router) | Router address used as `validatorAddress` in `validationRequest` |
| `NETWORK` | No | One of `base-sepolia`, `hardhat` (default: `base-sepolia` for trust) |
| `VALIDATION_REGISTRY_ADDRESS` | No | Overrides network default for Validation Registry |
| `RESPONSE_STORAGE_DIR` | No | Directory for response payloads (default: `./storage/responses`) |
| `RESPONSE_BASE_URL` | No | Base URL for response URIs (e.g. `http://localhost:3000/responses`) |
| `REGISTRY_ADDRESS` | Yes (submit-onchain / register-agent) | Validation Registry contract address |
| `ROUTER_ADDRESS` | Yes (submit-onchain) | Validator address this router uses (same as `VALIDATOR_ADDRESS`) |
| `SUBMIT_PRIVATE_KEY` | Yes (submit-onchain) | Wallet that **owns** `agentId` in Identity Registry (calls `validationRequest`) |
| `AGENT_ID` | No (submit-onchain) | Agent ID in payload and in `validationRequest` (default: 42) |

## Project Layout

```
src/
  cli.ts           # Wach CLI entry (register, submit, trust)
  types/           # ValidationPayload, Receipt, VerifierResult
  contracts/       # Validation Registry ABI, network addresses
  verifiers/       # IVerifier, integrity verifier, swap@1 verifier, registry
  router/          # processValidationRequest, event listener, Express app
  trust/           # Trust snapshot CLI (runTrust)
  utils/            # hash, storage, sybil (Identity check, rate limit)
  config.ts        # Env-based config
  index.ts         # Entry (starts router)
  e2e.ts           # End-to-end demo
  submit-onchain.ts # Submit validationRequest on-chain (caller must own agentId)
  register-agent.ts # Register a new agent on Identity Registry
```

## Adding a New Verifier

1. **Implement the interface** in `src/verifiers/`:

   ```ts
   import type { IVerifier } from "./interface.js";
   import type { MandateJSON, Receipt, VerifierResult } from "../types/index.js";

   export const myVerifier: IVerifier = {
     name: "MyVerifier",
     async verify(mandate: MandateJSON, receipt: Receipt): Promise<VerifierResult> {
       const notes: string[] = [];
       let score = 0;
       // ... your logic, score 0-100, push to notes
       return { score, notes };
     },
   };
   ```

2. **Register for a mandate kind**:

   ```ts
   import { registerVerifier } from "./registry.js";
   registerVerifier("swap@1", myVerifier);   // or "*" for all kinds
   ```

3. **Import the module** so it runs (e.g. in `router/router.ts` or `router/index.ts`):

   ```ts
   import "../verifiers/my-verifier.js";
   ```

## Adding a New Primitive (core.kind)

1. **Define the payload type** (e.g. in `src/types/index.ts`) and any receipt shape you need.

2. **Implement a verifier** that reads `mandate.core.kind` and `mandate.core.payload` and scores 0–100 based on the receipt and mandate.

3. **Register the verifier** for the new kind:

   ```ts
   registerVerifier("myPrimitive@1", myPrimitiveVerifier);
   ```

4. The **Integrity Verifier** is already registered for `"*"`, so it runs for every kind. Your primitive verifier runs only when `mandate.core.kind === "myPrimitive@1"`.

## Sybil Resistance

- **Identity Registry check**: Before scoring, the router checks that `agentId` is registered in the ERC-8004 Identity Registry (`ownerOf(agentId) !== 0`). If not, the request is rejected.
- **Rate limiting**: Per `agentId`, at most 10 validation requests per minute are processed; excess requests are skipped.

## Contract Addresses

Network defaults are in `src/contracts/addresses.ts`. The Validation Registry is still **unstable** per the ERC-8004 spec; on some networks its address may be zero. Set `VALIDATION_REGISTRY_ADDRESS` to a deployed contract when available.

## License

ISC
