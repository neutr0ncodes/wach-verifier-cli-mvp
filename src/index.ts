import { startRouter } from "./router/index.js";

startRouter().catch((err) => {
  console.error("Fatal: failed to start router", err);
  process.exit(1);
});
