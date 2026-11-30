import { AsyncLocalStorage } from "node:async_hooks";

export const severities = ["DEBUG", "INFO", "WARN", "ERROR", "FATAL"] as const;
type Severity = (typeof severities)[number];

const max_cause_depth = 10;
const request_context = new AsyncLocalStorage<
  { "request.id": string } & Record<string, unknown>
>();
let threshold: Severity = "INFO";

export const set_log_level = (severity: Severity) => {
  threshold = severity;
};

export const with_request_id = <T>(request_id: string, run: () => T): T =>
  request_context.run({ "request.id": request_id }, run);

export const add_request_attributes = (attributes: Record<string, unknown>) => {
  Object.assign(request_context.getStore() ?? {}, attributes);
};

export const current_request_id = () =>
  request_context.getStore()?.["request.id"];

const write =
  (severity: Severity) =>
  (name: string, attributes: Record<string, unknown> = {}) => {
    if (severities.indexOf(severity) < severities.indexOf(threshold)) return;
    try {
      process.stdout.write(
        `${JSON.stringify({
          timestamp: new Date().toISOString(),
          severity,
          "event.name": name,
          ...request_context.getStore(),
          ...attributes,
        })}\n`,
      );
    } catch {
      process.stderr.write(`${severity} ${name}: log event not serializable\n`);
    }
  };

export const log = {
  debug: write("DEBUG"),
  error: write("ERROR"),
  fatal: write("FATAL"),
  info: write("INFO"),
  warn: write("WARN"),
};

export const exception_attributes = (error: unknown) => {
  if (!(error instanceof Error)) {
    return { "error.type": typeof error, "exception.message": String(error) };
  }
  const chain: Error[] = [];
  let link: unknown = error;
  while (
    link instanceof Error &&
    chain.length < max_cause_depth &&
    !chain.includes(link)
  ) {
    chain.push(link);
    link = link.cause;
  }
  const first_code = chain
    .map((cause) =>
      "code" in cause && typeof cause.code === "string"
        ? cause.code
        : undefined,
    )
    .find((code) => code !== undefined);

  return {
    "error.type": first_code ?? error.name,
    "exception.causes": chain
      .slice(1)
      .map((cause) => ({ message: cause.message, type: cause.name })),
    "exception.message": error.message,
    "exception.stacktrace": error.stack,
    "exception.type": error.name,
  };
};
