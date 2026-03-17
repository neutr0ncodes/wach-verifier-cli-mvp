#!/usr/bin/env node
/**
 * Wach CLI — Register agents, submit on-chain validation requests, and query trust scores.
 *
 * Usage:
 *   wach register [options]
 *   wach submit [options]
 *   wach trust --agent-id <id> [options]
 *
 * Environment variables (can be overridden by flags):
 *   RPC_URL, REGISTRY_ADDRESS, PRIVATE_KEY, ROUTER_ADDRESS, AGENT_ID, etc.
 */

import "dotenv/config";
import { Command } from "commander";
import { runRegisterAgent } from "./register-agent.js";
import { runSubmitOnchain } from "./submit-onchain.js";
import { runTrust } from "./trust/cli.js";

const program = new Command();

program
  .name("wach")
  .description("CLI for ERC-8004 validation: register agents, submit validation requests, query trust scores")
  .version("1.0.0")
  .showHelpAfterError("Run 'wach --help' for usage.");

program
  .command("register")
  .description("Register a new agent on the Identity Registry (get an agent ID for submitting validations)")
  .option("--rpc-url <url>", "RPC URL (default: RPC_URL env)")
  .option("--registry <address>", "Validation Registry contract address (default: REGISTRY_ADDRESS env)")
  .option("--private-key <key>", "Wallet private key (default: REGISTER_PRIVATE_KEY or PRIVATE_KEY env)")
  .action(async (opts) => {
    await runRegisterAgent({
      rpcUrl: opts.rpcUrl,
      registryAddress: opts.registry,
      privateKey: opts.privateKey,
    });
  });

program
  .command("submit")
  .description("Submit a validation request on-chain; router must be running")
  .option("--rpc-url <url>", "RPC URL (default: RPC_URL env)")
  .option("--registry <address>", "Validation Registry address (default: REGISTRY_ADDRESS env)")
  .option("--router-address <address>", "Router validator address (default: ROUTER_ADDRESS env)")
  .option("--private-key <key>", "Wallet private key, must own agentId (default: SUBMIT_PRIVATE_KEY or PRIVATE_KEY env)")
  .option("--agent-id <id>", "Agent ID (default: AGENT_ID env or 1983)", (v) => parseInt(v, 10))
  .option("--payload-port <port>", "Port for local payload server (default: 3999)", (v) => parseInt(v, 10))
  .option("--router-url <url>", "Router HTTP URL for polling response (default: http://localhost:3000)", (v) => v)
  .option("--request-uri <uri>", "Public payload URI (if set, no local server)")
  .action(async (opts) => {
    await runSubmitOnchain({
      rpcUrl: opts.rpcUrl,
      registryAddress: opts.registry,
      routerAddress: opts.routerAddress,
      privateKey: opts.privateKey,
      agentId: opts.agentId,
      payloadPort: opts.payloadPort,
      routerHttpUrl: opts.routerUrl,
      requestUri: opts.requestUri,
    });
  });

program
  .command("trust")
  .description("Query trust snapshot for an agent (validation count and average score)")
  .requiredOption("--agent-id <id>", "Agent ID to query", (v) => parseInt(v, 10))
  .option("--validator <address>", "Filter by validator address")
  .option("--network <name>", "Network name (default: base-sepolia or NETWORK env)", (v) => v)
  .option("--rpc-url <url>", "RPC URL (default: RPC_URL env)")
  .option("--registry <address>", "Validation Registry address (default: VALIDATION_REGISTRY_ADDRESS or network default)")
  .option("--router-url <url>", "Router HTTP URL for per-verifier breakdown (default: ROUTER_HTTP_URL env)")
  .action(async (opts) => {
    await runTrust({
      agentId: opts.agentId,
      validatorAddress: opts.validator,
      network: opts.network,
      rpcUrl: opts.rpcUrl,
      registryAddress: opts.registry,
      routerHttpUrl: opts.routerUrl,
    });
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exit(1);
});
