/**
 * Two-phase confirmation for destructive MCP tools.
 *
 * A `delete-*` call never destroys anything on its first invocation: it
 * returns `status: 'confirmation_required'` plus a single-use token. The
 * client repeats the SAME tool with the SAME arguments and that token, which
 * proves the caller (and, per the server instructions, the user) saw the
 * summary. Tokens expire and are bound to one tool + argument set, so a token
 * minted for `delete-task` can never confirm a `delete-project`.
 */

/** How long a confirmation token stays valid. */
export const CONFIRMATION_TTL_MS = 120_000;

export interface PendingDeletion {
  readonly tool: string;
  readonly argsKey: string;
  readonly summary: string;
  readonly expiresAt: number;
}

export interface ConfirmationTicket {
  readonly token: string;
  readonly expiresInSeconds: number;
}

export type ConfirmationCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/** Stable key for the arguments of one destructive call. */
function argsKeyOf(args: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(
    Object.keys(args)
      .sort()
      .map((key) => [key, args[key]]),
  );
}

export class DeletionConfirmationStore {
  private readonly pending = new Map<string, PendingDeletion>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs: number = CONFIRMATION_TTL_MS,
  ) {}

  /** Mints a one-shot token for a destructive action. */
  create(
    tool: string,
    args: Readonly<Record<string, unknown>>,
    summary: string,
  ): ConfirmationTicket {
    this.prune();
    const token = globalThis.crypto.randomUUID();
    this.pending.set(token, {
      tool,
      argsKey: argsKeyOf(args),
      summary,
      expiresAt: this.now() + this.ttlMs,
    });
    return { token, expiresInSeconds: Math.round(this.ttlMs / 1000) };
  }

  /** Consumes the token only when it matches the same tool and arguments. */
  consume(
    token: string,
    tool: string,
    args: Readonly<Record<string, unknown>>,
  ): ConfirmationCheck {
    this.prune();
    const entry = this.pending.get(token);
    if (!entry) {
      return {
        ok: false,
        reason:
          'Unknown or expired confirmation token. Call the tool again without ' +
          'confirmationToken to get a new one.',
      };
    }
    // Single use: a token is invalid whether it matched or not.
    this.pending.delete(token);
    if (entry.tool !== tool || entry.argsKey !== argsKeyOf(args)) {
      return {
        ok: false,
        reason: 'The confirmation token does not match this tool and arguments.',
      };
    }
    return { ok: true };
  }

  /** Drops expired tokens so a long-running app does not accumulate them. */
  prune(): void {
    const now = this.now();
    for (const [token, entry] of this.pending) {
      if (entry.expiresAt <= now) {
        this.pending.delete(token);
      }
    }
  }
}
