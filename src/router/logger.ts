import pino from "pino";

export type { Logger } from "pino";

export const logger = pino({
  name: "erc8004-router",
  level: process.env.LOG_LEVEL ?? "info",
});
