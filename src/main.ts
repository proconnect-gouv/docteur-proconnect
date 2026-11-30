import { parse_config } from "./config";
import { exception_attributes, log, set_log_level } from "./log";
import { create_server } from "./server";
import { create_session_store } from "./session";

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (error: unknown) => {
    log.fatal("exception", exception_attributes(error));
    process.exit(1);
  });
}

const config = parse_config();
set_log_level(config.LOG_LEVEL);
log.debug("config.loaded", {
  config: {
    ...config,
    PC_CLIENT_SECRET: "*".repeat(config.PC_CLIENT_SECRET.length),
    SESSION_SECRET: "*".repeat(config.SESSION_SECRET.length),
  },
});
const session_store = create_session_store(config.SESSION_SECRET);
const server = create_server(config.PORT, session_store, config);

log.info("server.started", {
  "server.port": server.port,
  "url.full": server.url.href,
});
