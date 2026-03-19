import type { FastifyReply } from 'fastify';
import pino from 'pino';
import { v4 as uuidv4 } from 'uuid';

// --- Types ---

export type SSEChannel = 'discovery' | 'builder' | 'metrics' | 'tasks';

const VALID_CHANNELS: ReadonlySet<string> = new Set<SSEChannel>([
  'discovery',
  'builder',
  'metrics',
  'tasks',
]);

interface SSEClient {
  id: string;
  reply: FastifyReply;
  channel: SSEChannel;
}

// --- SSEManager ---

export class SSEManager {
  private readonly clients: Map<string, SSEClient> = new Map();
  private readonly logger: pino.Logger;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;

  private static readonly KEEPALIVE_INTERVAL_MS = 30_000;

  constructor(logger?: pino.Logger) {
    this.logger = logger ?? pino({
      name: 'sse-manager',
      transport: {
        target: 'pino-pretty',
        options: { colorize: true },
      },
    });

    this.startKeepalive();
  }

  /**
   * Register a new SSE client on the given channel.
   * Sets appropriate headers and sends an initial keepalive comment.
   */
  addClient(reply: FastifyReply, channel: string): void {
    if (!isValidChannel(channel)) {
      this.logger.warn({ channel }, 'Attempted to subscribe to invalid SSE channel');
      return;
    }

    const clientId = uuidv4();

    // Set SSE headers via the raw Node response
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-SSE-Client-Id': clientId,
    });

    // Send initial keepalive so the client knows the stream is open
    reply.raw.write(':keepalive\n\n');

    const client: SSEClient = { id: clientId, reply, channel };
    this.clients.set(clientId, client);

    this.logger.info(
      { clientId, channel, totalClients: this.clients.size },
      'SSE client connected',
    );

    // Clean up when the underlying TCP socket closes
    reply.request.raw.on('close', () => {
      this.removeClient(clientId);
    });
  }

  /**
   * Broadcast an SSE event to every client subscribed to `channel`.
   *
   * Wire format:
   *   event: <name>\n
   *   data: <json>\n\n
   */
  broadcast(channel: string, event: string, data: unknown): void {
    if (!isValidChannel(channel)) {
      this.logger.warn({ channel }, 'Attempted to broadcast on invalid SSE channel');
      return;
    }

    const payload = formatSSE(event, data);
    let sent = 0;

    for (const client of this.clients.values()) {
      if (client.channel !== channel) continue;

      try {
        client.reply.raw.write(payload);
        sent++;
      } catch (err) {
        this.logger.error(
          { clientId: client.id, error: err instanceof Error ? err.message : String(err) },
          'Failed to write SSE payload; removing client',
        );
        this.removeClient(client.id);
      }
    }

    this.logger.debug({ channel, event, recipients: sent }, 'SSE broadcast sent');
  }

  /**
   * Remove a client by its ID (e.g. on disconnect).
   */
  removeClient(clientId: string): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    this.clients.delete(clientId);

    // Attempt to end the response stream gracefully
    try {
      if (!client.reply.raw.writableEnded) {
        client.reply.raw.end();
      }
    } catch {
      // Socket may already be destroyed; nothing to do.
    }

    this.logger.info(
      { clientId, channel: client.channel, totalClients: this.clients.size },
      'SSE client disconnected',
    );
  }

  /**
   * Return the number of connected clients, optionally filtered by channel.
   */
  clientCount(channel?: SSEChannel): number {
    if (!channel) return this.clients.size;
    let count = 0;
    for (const c of this.clients.values()) {
      if (c.channel === channel) count++;
    }
    return count;
  }

  /**
   * Tear down the manager: stop the keepalive timer and disconnect all clients.
   */
  destroy(): void {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }

    for (const clientId of [...this.clients.keys()]) {
      this.removeClient(clientId);
    }

    this.logger.info('SSE manager destroyed');
  }

  // --- Private helpers ---

  private startKeepalive(): void {
    this.keepaliveTimer = setInterval(() => {
      for (const client of this.clients.values()) {
        try {
          client.reply.raw.write(':keepalive\n\n');
        } catch {
          this.removeClient(client.id);
        }
      }

      if (this.clients.size > 0) {
        this.logger.debug({ totalClients: this.clients.size }, 'SSE keepalive sent');
      }
    }, SSEManager.KEEPALIVE_INTERVAL_MS);

    // Allow the Node process to exit even if the timer is still active
    if (this.keepaliveTimer.unref) {
      this.keepaliveTimer.unref();
    }
  }
}

// --- Helpers ---

function isValidChannel(channel: string): channel is SSEChannel {
  return VALID_CHANNELS.has(channel);
}

function formatSSE(event: string, data: unknown): string {
  const json = JSON.stringify(data);
  return `event: ${event}\ndata: ${json}\n\n`;
}

// --- Singleton ---

export const sseManager = new SSEManager();
