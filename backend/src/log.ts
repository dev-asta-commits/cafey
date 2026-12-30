import { env } from "./env";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
};

const SECRET_KEY_RE =
    /(secret|token|password|passwd|cookie|authorization|api[-_]?key|session)/i;
const SECRET_VALUE_RE = /\b(token|secret|password|code|key)=([^&\s"']+)/gi;

/** Masks secret-looking query/key-value fragments and truncates long strings. */
export function redactString(value: string, maxLen = 500): string {
    const masked = value.replace(SECRET_VALUE_RE, "$1=***");
    return masked.length > maxLen
        ? `${masked.slice(0, maxLen)}…(${masked.length} chars)`
        : masked;
}

export function serializeError(err: unknown): Record<string, unknown> {
    if (err instanceof Error) {
        return {
            name: err.name,
            message: redactString(err.message, 1000),
            stack: err.stack ? redactString(err.stack, 4000) : undefined,
        };
    }
    return { message: redactString(String(err)) };
}

/** Deep-redacts an arbitrary value for logging. */
export function redact(value: unknown, depth = 0): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value === "string") return redactString(value);
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (value instanceof Error) return serializeError(value);
    if (value instanceof Date) return value.toISOString();
    if (depth > 4) return "[truncated]";
    if (Array.isArray(value))
        return value.slice(0, 50).map((v) => redact(v, depth + 1));
    if (typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            out[k] = SECRET_KEY_RE.test(k)
                ? "[redacted]"
                : redact(v, depth + 1);
        }
        return out;
    }
    return String(value);
}

export interface Logger {
    debug(msg: string, fields?: Record<string, unknown>): void;
    info(msg: string, fields?: Record<string, unknown>): void;
    warn(msg: string, fields?: Record<string, unknown>): void;
    error(msg: string, fields?: Record<string, unknown>): void;
    child(bindings: Record<string, unknown>): Logger;
}

export type LogSink = (line: string) => void;

export interface LoggerOptions {
    level?: LogLevel;
    sink?: LogSink;
    bindings?: Record<string, unknown>;
}

function defaultLevel(): LogLevel {
    const overrides = (
        globalThis as { __CAFEY_ENV__?: Record<string, string | undefined> }
    ).__CAFEY_ENV__;
    const raw = (
        overrides?.LOG_LEVEL ??
        (typeof process !== "undefined" ? process.env?.LOG_LEVEL : undefined)
    )?.toLowerCase();
    if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error")
        return raw;
    return env.isProduction ? "info" : "debug";
}

export function createLogger(opts: LoggerOptions = {}): Logger {
    const level = opts.level ?? defaultLevel();
    const sink: LogSink =
        opts.sink ??
        ((line) => {
            if (typeof process !== "undefined" && process.stdout?.write) {
                process.stdout.write(`${line}\n`);
            } else {
                console.log(line);
            }
        });
    const bindings = opts.bindings ?? {};

    const emit = (
        lvl: LogLevel,
        msg: string,
        fields?: Record<string, unknown>,
    ) => {
        if (LEVEL_ORDER[lvl] < LEVEL_ORDER[level]) return;
        let line: string;
        try {
            const record: Record<string, unknown> = {
                ts: new Date().toISOString(),
                level: lvl,
                msg: redactString(msg),
                ...(redact(bindings) as Record<string, unknown>),
                ...(fields ? (redact(fields) as Record<string, unknown>) : {}),
            };
            line = JSON.stringify(record);
        } catch {
            line = JSON.stringify({
                ts: new Date().toISOString(),
                level: lvl,
                msg: redactString(msg),
                logError: "unserializable fields",
            });
        }
        sink(line);
    };

    return {
        debug: (msg, fields) => emit("debug", msg, fields),
        info: (msg, fields) => emit("info", msg, fields),
        warn: (msg, fields) => emit("warn", msg, fields),
        error: (msg, fields) => emit("error", msg, fields),
        child: (extra) =>
            createLogger({ level, sink, bindings: { ...bindings, ...extra } }),
    };
}

export const logger: Logger = createLogger();
