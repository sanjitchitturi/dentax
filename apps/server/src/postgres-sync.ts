import {
  MessageChannel,
  Worker,
  receiveMessageOnPort,
  type MessagePort,
} from "node:worker_threads";
import "pg";
import type { SQLInputValue, SQLOutputValue } from "node:sqlite";
import {
  POSTGRES_SCHEMA,
  normalizeExec,
  postgresErrorMessage,
  toPostgresQuery,
} from "./postgres-sql.ts";

interface ReadyMessage {
  ready: boolean;
  message?: string;
}

interface ResultMessage {
  ok: boolean;
  rows?: Array<Record<string, unknown>>;
  count?: number | null;
  code?: string;
  constraint?: string;
  message?: string;
}

const workerSource = `
const { parentPort } = require("node:worker_threads");
const { Client } = require("pg");

let client = null;
let url = "";
let schema = "";

function isDead(error) {
  const message = String(error && error.message ? error.message : "");
  const code = error && error.code ? String(error.code) : "";
  return (
    code === "57P01" ||
    code === "57P02" ||
    code === "57P03" ||
    code === "08006" ||
    code === "08003" ||
    code === "08001" ||
    /terminating connection/i.test(message) ||
    /connection.*(?:closed|ended|terminated|refused)/i.test(message) ||
    /Client has encountered a connection error/i.test(message) ||
    /Connection terminated/i.test(message) ||
    /not queryable/i.test(message)
  );
}

async function connect() {
  if (client) {
    try { await client.end(); } catch {}
    client = null;
  }
  client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 15000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });
  await client.connect();
  await client.query(schema);
}

async function runQuery(text, params, allowRetry) {
  try {
    if (!client) await connect();
    const result = await client.query(text, params);
    return { ok: true, rows: result.rows, count: result.rowCount };
  } catch (error) {
    if (allowRetry && isDead(error)) {
      try { await connect(); } catch (reconnectError) {
        const message = String(reconnectError && reconnectError.message ? reconnectError.message : "reconnect failed").replace(/postgres(?:ql)?:\\/\\/\\S+/gi, "postgres://redacted");
        return { ok: false, message };
      }
      return runQuery(text, params, false);
    }
    const message = String(error && error.message ? error.message : "The database request failed.").replace(/postgres(?:ql)?:\\/\\/\\S+/gi, "postgres://redacted");
    return {
      ok: false,
      code: error && error.code,
      constraint: error && error.constraint,
      message,
    };
  }
}

parentPort.once("message", (init) => {
  const port = init.port;
  url = init.url;
  schema = init.schema;
  port.on("message", (query) => {
    runQuery(query.text, query.params, true).then((result) => port.postMessage(result));
  });
  connect()
    .then(() => port.postMessage({ ready: true }))
    .catch((error) => {
      const message = String(error && error.message ? error.message : "The database did not connect.").replace(/postgres(?:ql)?:\\/\\/\\S+/gi, "postgres://redacted");
      port.postMessage({ ready: false, message });
    });
});
`;

const sleep = new Int32Array(new SharedArrayBuffer(4));

export function openPostgresDatabase(url: string): PostgresDatabase {
  return new PostgresDatabase(url);
}

class PostgresDatabase {
  private readonly url: string;
  private worker: Worker | null = null;
  private port: MessagePort | null = null;
  private failed: Error | null = null;

  constructor(url: string) {
    this.url = url;
    this.connect();
  }

  exec(sql: string): void {
    const text = normalizeExec(sql);
    if (text === "BEGIN" || text === "COMMIT" || text === "ROLLBACK") {
      this.query(text, []);
      return;
    }
    this.query(text, []);
  }

  prepare(sql: string): PostgresStatement {
    return new PostgresStatement(sql, (text, params) =>
      this.query(text, params),
    );
  }

  private connect(): void {
    if (this.worker !== null) {
      void this.worker.terminate();
      this.worker = null;
      this.port = null;
    }
    this.failed = null;
    const worker = new Worker(workerSource, { eval: true });
    const { port1, port2 } = new MessageChannel();
    worker.on("error", (error: unknown) => {
      this.failed =
        error instanceof Error
          ? error
          : new Error("The practice database stopped.");
    });
    worker.on("exit", () => {
      if (this.worker === worker) {
        this.failed =
          this.failed ?? new Error("The practice database stopped.");
        this.worker = null;
        this.port = null;
      }
    });
    worker.postMessage(
      { url: this.url, schema: POSTGRES_SCHEMA, port: port2 },
      [port2],
    );
    const ready = wait(port1) as ReadyMessage;
    if (!ready.ready) {
      void worker.terminate();
      throw new Error(
        ready.message ?? "The practice database did not connect.",
      );
    }
    this.worker = worker;
    this.port = port1;
  }

  private query(
    text: string,
    params: readonly SQLInputValue[],
  ): { rows: Array<Record<string, SQLOutputValue>>; count: number } {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (this.failed !== null || this.port === null || this.worker === null) {
        this.connect();
      }
      const port = this.port;
      if (port === null)
        throw new Error("The practice database did not connect.");
      try {
        port.postMessage({ text, params });
        const message = wait(port) as ResultMessage;
        if (!message.ok) {
          if (attempt === 0 && isConnectionMessage(message.message ?? "")) {
            this.failed = new Error(message.message ?? "connection lost");
            continue;
          }
          throw new Error(postgresErrorMessage(message));
        }
        return {
          rows: (message.rows ?? []).map(normalizeRow),
          count: message.count ?? 0,
        };
      } catch (error) {
        if (
          attempt === 0 &&
          error instanceof Error &&
          /did not respond|stopped|connect/i.test(error.message)
        ) {
          this.failed = error;
          continue;
        }
        throw error;
      }
    }
    throw new Error("The practice database did not respond.");
  }
}

class PostgresStatement {
  private readonly sql: string;
  private readonly runQuery: (
    text: string,
    params: readonly SQLInputValue[],
  ) => { rows: Array<Record<string, SQLOutputValue>>; count: number };

  constructor(
    sql: string,
    runQuery: (
      text: string,
      params: readonly SQLInputValue[],
    ) => { rows: Array<Record<string, SQLOutputValue>>; count: number },
  ) {
    this.sql = sql;
    this.runQuery = runQuery;
  }

  get(...params: SQLInputValue[]): Record<string, SQLOutputValue> | undefined {
    const query = toPostgresQuery(this.sql, params);
    return this.runQuery(query.text, query.values).rows[0];
  }

  all(...params: SQLInputValue[]): Array<Record<string, SQLOutputValue>> {
    const query = toPostgresQuery(this.sql, params);
    return this.runQuery(query.text, query.values).rows;
  }

  run(...params: SQLInputValue[]): { changes: number } {
    const query = toPostgresQuery(this.sql, params);
    return { changes: this.runQuery(query.text, query.values).count };
  }
}

function wait(port: MessagePort): ReadyMessage | ResultMessage {
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    const received = receiveMessageOnPort(port);
    if (received !== undefined)
      return received.message as ReadyMessage | ResultMessage;
    Atomics.wait(sleep, 0, 0, 20);
  }
  throw new Error("The practice database did not respond.");
}

function isConnectionMessage(message: string): boolean {
  return /terminating connection|connection.*(?:closed|ended|terminated|refused)|not queryable|did not connect|did not respond/i.test(
    message,
  );
}

function normalizeRow(
  row: Record<string, unknown>,
): Record<string, SQLOutputValue> {
  const next: Record<string, SQLOutputValue> = {};
  for (const [key, value] of Object.entries(row)) {
    next[key] = normalizeValue(value);
  }
  return next;
}

function normalizeValue(value: unknown): SQLOutputValue {
  if (value === null || value === undefined) return null;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint"
  )
    return value;
  return String(value);
}
