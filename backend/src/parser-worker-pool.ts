import { fork, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const CURRENT_FILE = __filename;
const DIST_DIR = path.dirname(CURRENT_FILE);
const WORKER_SCRIPT_PATH = path.join(DIST_DIR, 'parser-worker.js');

const DEFAULT_POOL_SIZE = Math.min(
  4,
  Math.max(
    1,
    typeof os.availableParallelism === 'function'
      ? os.availableParallelism()
      : os.cpus().length,
  ),
);
const DEFAULT_RESTART_DELAY_MS = 1000;

type PoolSlot = {
  index: number;
  child: ChildProcess | null;
  restartTimer: NodeJS.Timeout | null;
  restartCount: number;
};

class ParserWorkerPoolLauncher {
  private readonly poolSize: number;
  private readonly restartDelayMs: number;
  private readonly slots: PoolSlot[] = [];
  private stopping = false;

  constructor() {
    this.poolSize = resolveIntegerEnv(
      process.env.PARSER_WORKER_POOL_SIZE,
      DEFAULT_POOL_SIZE,
      1,
      64,
    );
    this.restartDelayMs = resolveIntegerEnv(
      process.env.PARSER_WORKER_RESTART_DELAY_MS,
      DEFAULT_RESTART_DELAY_MS,
      250,
      60_000,
    );
  }

  start(): void {
    if (!path.isAbsolute(WORKER_SCRIPT_PATH)) {
      throw new Error('Worker script path is invalid.');
    }

    console.log(
      `[parser-worker-pool] Starting ${this.poolSize} workers from ${WORKER_SCRIPT_PATH}`,
    );

    for (let index = 0; index < this.poolSize; index += 1) {
      this.spawnSlot(index);
    }

    this.installSignalHandlers();
  }

  private spawnSlot(index: number): void {
    const slot = this.slots[index] ?? {
      index,
      child: null,
      restartTimer: null,
      restartCount: 0,
    };

    if (slot.restartTimer) {
      clearTimeout(slot.restartTimer);
      slot.restartTimer = null;
    }

    const child = fork(WORKER_SCRIPT_PATH, [], {
      stdio: 'inherit',
      env: {
        ...process.env,
        PARSER_WORKER_POOL_SLOT: String(index),
        PARSER_WORKER_POOL_SIZE: String(this.poolSize),
      },
    });

    slot.child = child;
    this.slots[index] = slot;

    console.log(
      `[parser-worker-pool] Spawned worker slot ${index} with pid ${child.pid ?? 'unknown'}.`,
    );

    child.on('exit', (code, signal) => {
      slot.child = null;

      if (this.stopping) {
        console.log(
          `[parser-worker-pool] Worker slot ${index} exited during shutdown (code=${code ?? 'null'}, signal=${signal ?? 'null'}).`,
        );
        return;
      }

      slot.restartCount += 1;
      console.warn(
        `[parser-worker-pool] Worker slot ${index} exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'}). Restart #${slot.restartCount} in ${this.restartDelayMs}ms.`,
      );

      slot.restartTimer = setTimeout(() => {
        slot.restartTimer = null;
        this.spawnSlot(index);
      }, this.restartDelayMs);
    });

    child.on('error', (error) => {
      console.error(
        `[parser-worker-pool] Worker slot ${index} process error:`,
        error,
      );
    });
  }

  private installSignalHandlers(): void {
    const shutdown = (signal: NodeJS.Signals) => {
      if (this.stopping) {
        return;
      }

      this.stopping = true;
      console.log(`[parser-worker-pool] Received ${signal}. Stopping workers...`);

      for (const slot of this.slots) {
        if (slot.restartTimer) {
          clearTimeout(slot.restartTimer);
          slot.restartTimer = null;
        }

        if (slot.child && !slot.child.killed) {
          slot.child.kill('SIGTERM');
        }
      }

      setTimeout(() => {
        for (const slot of this.slots) {
          if (slot.child && !slot.child.killed) {
            slot.child.kill('SIGKILL');
          }
        }
        process.exit(0);
      }, 5000).unref();
    };

    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }
}

function resolveIntegerEnv(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  if (Number.isNaN(parsed)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, parsed));
}

void new ParserWorkerPoolLauncher().start();
