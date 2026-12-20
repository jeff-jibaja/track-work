/**
 * Google OAuth Desktop flow for the Drive sync (HU-013).
 *
 * - Loopback redirect on `127.0.0.1` with an ephemeral port (Google's
 *   documented native-app pattern) + PKCE (S256).
 * - The consent page opens in the *system* browser via `shell.openExternal`;
 *   no embedded webview, so the user's session/2FA stay theirs.
 * - The refresh token is encrypted with the OS keychain (`safeStorage`) and
 *   stored at `userData/credentials.bin`, the same pattern as the database
 *   password. No secret ever touches disk in plaintext.
 * - Scopes: `drive.appdata` (app folder only) + `openid email` so the UI can
 *   show which account is connected. Nothing else in the user's Drive is
 *   reachable with these scopes.
 *
 * OAuth client credentials (id + secret) come from
 * `userData/google-oauth.json` (`{ "clientId": "...", "clientSecret": "..." }`)
 * or the `TRACKWORK_GOOGLE_CLIENT_ID` / `TRACKWORK_GOOGLE_CLIENT_SECRET` env
 * vars. They are identifiers, not user secrets, and the app ships without
 * them: the user creates their own Google Cloud OAuth client.
 */

import { createServer, type IncomingMessage, type Server } from 'node:http';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { shell } from 'electron';
import { google } from 'googleapis';
import { CodeChallengeMethod } from 'google-auth-library/build/src/auth/oauth2client';

type OAuth2Client = InstanceType<typeof google.auth.OAuth2>;

export const CREDENTIALS_FILE = 'credentials.bin';
export const OAUTH_CONFIG_FILE = 'google-oauth.json';
const SCOPES = ['https://www.googleapis.com/auth/drive.appdata', 'openid', 'email'];
/** Drive file kept in `appDataFolder`; the only object this app touches. */
export const DRIVE_FILE_NAME = 'track-work.sqlite';

/** Actionable message shown when the OAuth client has not been set up yet. */
export const MISSING_CONFIG_ERROR =
  'Google Drive sync is not configured yet. Create an OAuth "Desktop app" ' +
  'client in Google Cloud Console (enable the Drive API first), then save ' +
  `{"clientId": "...", "clientSecret": "..."} to ` +
  'userData/google-oauth.json (or set TRACKWORK_GOOGLE_CLIENT_ID / ' +
  'TRACKWORK_GOOGLE_CLIENT_SECRET). Remember to publish the OAuth consent ' +
  'screen in "Production" mode, otherwise the refresh token expires every ' +
  '7 days.';

export interface OAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface StoredTokens {
  readonly refreshToken: string | null;
  readonly accessToken: string | null;
  readonly expiryDate: number | null;
  readonly accountEmail: string | null;
}

/**
 * Thrown for expected, user-facing sync failures. `code` lets callers give
 * setup problems a distinct treatment from transient network failures.
 */
export class SyncError extends Error {
  constructor(
    readonly code:
      | 'not-configured'
      | 'auth-failed'
      | 'auth-timeout'
      | 'offline'
      | 'drive-error',
    message: string,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

/** Reads the OAuth client credentials from userData file or env vars. */
export function loadOAuthConfig(userDataPath: string): OAuthConfig {
  if (process.env['TRACKWORK_GOOGLE_CLIENT_ID'] && process.env['TRACKWORK_GOOGLE_CLIENT_SECRET']) {
    return {
      clientId: process.env['TRACKWORK_GOOGLE_CLIENT_ID'],
      clientSecret: process.env['TRACKWORK_GOOGLE_CLIENT_SECRET'],
    };
  }

  const configPath = path.join(userDataPath, OAUTH_CONFIG_FILE);
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      clientId?: string;
      clientSecret?: string;
    };
    if (parsed.clientId && parsed.clientSecret) {
      return { clientId: parsed.clientId, clientSecret: parsed.clientSecret };
    }
  }

  throw new SyncError('not-configured', MISSING_CONFIG_ERROR);
}

/** Minimal surface of Electron `safeStorage`, for typing. */
export interface TokenCipher {
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  isEncryptionAvailable(): boolean;
}

/**
 * PKCE pair: a high-entropy verifier plus its S256 challenge, per RFC 7636.
 * Kept as a pure function for clarity and reuse.
 */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/**
 * Verifies the id_token signature and audience against Google's public keys
 * and returns the account email. A decoded-but-unverified JWT payload must
 * never be trusted, even when it arrives over the token endpoint.
 */
async function verifiedEmail(
  client: OAuth2Client,
  idToken: string | null | undefined,
  clientId: string,
): Promise<string | null> {
  if (!idToken) {
    return null;
  }
  try {
    const ticket = await client.verifyIdToken({ idToken, audience: clientId });
    const payload = ticket.getPayload();
    return typeof payload?.email === 'string' ? payload.email : null;
  } catch {
    return null;
  }
}

/**
 * Decodes an id_token payload (JWT) to extract the account email WITHOUT
 * verifying its signature. Kept for diagnostics only: never use it to make a
 * trust decision. `connect()` uses `verifiedEmail` instead.
 */
export function emailFromIdToken(idToken: string | null | undefined): string | null {
  if (!idToken) {
    return null;
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    ) as { email?: string };
    return typeof payload.email === 'string' ? payload.email : null;
  } catch {
    return null;
  }
}

/**
 * OAuth lifecycle: config, token persistence and the interactive loopback
 * consent flow. One instance lives in the main process (lazy-created on the
 * first sync IPC call, so startup never pays for it).
 */
export class GoogleOAuthService {
  private client: OAuth2Client | null = null;

  constructor(
    private readonly userDataPath: string,
    private readonly cipher: TokenCipher,
  ) {}

  get credentialsPath(): string {
    return path.join(this.userDataPath, CREDENTIALS_FILE);
  }

  /** True when OAuth client credentials are available (file or env). */
  isConfigured(): boolean {
    try {
      loadOAuthConfig(this.userDataPath);
      return true;
    } catch {
      return false;
    }
  }

  hasStoredTokens(): boolean {
    return fs.existsSync(this.credentialsPath);
  }

  /** Restores the client from the encrypted store, refreshing if expired. */
  async restoreClient(): Promise<OAuth2Client | null> {
    if (!this.hasStoredTokens()) {
      return null;
    }

    const tokens = this.readTokens();
    const config = loadOAuthConfig(this.userDataPath);
    const client = new google.auth.OAuth2(config.clientId, config.clientSecret);
    client.setCredentials({
      refresh_token: tokens.refreshToken ?? undefined,
      access_token: tokens.accessToken ?? undefined,
      expiry_date: tokens.expiryDate ?? undefined,
    });
    // Persist rotated access tokens transparently.
    client.on('tokens', (fresh: { refresh_token?: string | null; access_token?: string | null; expiry_date?: number | null }) => {
      this.writeTokens({
        refreshToken: fresh.refresh_token ?? tokens.refreshToken,
        accessToken: fresh.access_token ?? tokens.accessToken,
        expiryDate: fresh.expiry_date ?? tokens.expiryDate,
        accountEmail: tokens.accountEmail,
      });
    });
    this.client = client;
    return client;
  }

  /** The restored client, or null when no account is connected. */
  async getConnectedClient(): Promise<OAuth2Client | null> {
    if (this.client) {
      return this.client;
    }
    return this.restoreClient();
  }

  getAccountEmail(): string | null {
    return this.readTokens().accountEmail;
  }

  /**
   * Interactive consent: loopback server on an ephemeral 127.0.0.1 port,
   * PKCE, system browser, code exchange. Resolves with the authenticated
   * client; rejects with `SyncError` on user abort/timeout/offline.
   */
  async connect(): Promise<OAuth2Client> {
    const config = loadOAuthConfig(this.userDataPath);
    const { verifier, challenge } = createPkcePair();
    // CSRF protection: Google echoes this value on the loopback redirect and
    // any request with a different state is ignored (see waitForCode).
    const state = crypto.randomBytes(32).toString('base64url');

    const redirect = await this.withLoopbackServer(async (server, port) => {
      const redirectUri = `http://127.0.0.1:${port}/callback`;
      const authUrl = new (google.auth.OAuth2)(config.clientId, config.clientSecret, redirectUri)
        .generateAuthUrl({
          access_type: 'offline',
          prompt: 'consent',
          scope: SCOPES,
          code_challenge: challenge,
          // google-auth-library models this as an enum.
          code_challenge_method: CodeChallengeMethod.S256,
          state,
        });

      await shell.openExternal(authUrl);
      return await this.waitForCode(server, state);
    });

    if (!redirect.ok) {
      throw new SyncError('auth-failed', redirect.reason ?? 'Authorization was cancelled.');
    }

    const redirectUri = `http://127.0.0.1:${redirect.port}/callback`;
    const client = new google.auth.OAuth2(config.clientId, config.clientSecret, redirectUri);
    let exchanged;
    try {
      exchanged = await client.getToken({ code: redirect.code, codeVerifier: verifier });
    } catch (error) {
      throw new SyncError(
        'auth-failed',
        'Google rejected the authorization. Check that the Drive API is ' +
          'enabled and the OAuth client is a "Desktop app" type. ' +
          describe(error),
      );
    }

    const email = await verifiedEmail(client, exchanged.tokens.id_token, config.clientId);
    this.writeTokens({
      refreshToken: exchanged.tokens.refresh_token ?? null,
      accessToken: exchanged.tokens.access_token ?? null,
      expiryDate: exchanged.tokens.expiry_date ?? null,
      accountEmail: email,
    });
    client.on('tokens', (fresh: { refresh_token?: string | null; access_token?: string | null; expiry_date?: number | null }) => {
      const current = this.readTokens();
      this.writeTokens({
        refreshToken: fresh.refresh_token ?? current.refreshToken,
        accessToken: fresh.access_token ?? current.accessToken,
        expiryDate: fresh.expiry_date ?? current.expiryDate,
        accountEmail: current.accountEmail,
      });
    });

    this.client = client;
    return client;
  }

  /** Revokes the refresh token at Google and wipes the local secret. */
  async disconnect(): Promise<void> {
    const client = await this.getConnectedClient();
    if (client) {
      try {
        const token = (await client.getAccessToken()).token;
        if (token) {
          await fetch('https://oauth2.googleapis.com/revoke', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token }).toString(),
          });
        }
      } catch {
        // Revoking is best-effort: offline disconnect must still work.
      }
    }
    this.client = null;
    if (fs.existsSync(this.credentialsPath)) {
      fs.rmSync(this.credentialsPath);
    }
  }

  private readTokens(): StoredTokens {
    if (!fs.existsSync(this.credentialsPath)) {
      return {
        refreshToken: null,
        accessToken: null,
        expiryDate: null,
        accountEmail: null,
      };
    }
    const json = this.cipher.decryptString(fs.readFileSync(this.credentialsPath));
    return JSON.parse(json) as StoredTokens;
  }

  private writeTokens(tokens: StoredTokens): void {
    fs.mkdirSync(this.userDataPath, { recursive: true });
    fs.writeFileSync(
      this.credentialsPath,
      this.cipher.encryptString(JSON.stringify(tokens)),
    );
  }

  /**
   * Runs `fn` with a temporary HTTP server bound to 127.0.0.1 on an ephemeral
   * port, closing it afterwards.
   */
  private withLoopbackServer<T>(
    fn: (server: Server, port: number) => Promise<T>,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const server = createServer();
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        void fn(server, port).then(
          (value) => server.close(() => resolve(value)),
          (error) => server.close(() => reject(error)),
        );
      });
    });
  }

  /**
   * Waits for Google's redirect on `/callback` with a matching `state` and
   * `?code=…` (or `?error=…`), answering with a tiny local page. Requests on
   * other paths (favicon) or with a foreign state get 404/400 and the wait
   * continues. Times out after 5 minutes.
   */
  private waitForCode(
    server: Server,
    expectedState: string,
  ): Promise<{ ok: true; code: string; port: number } | { ok: false; reason: string }> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        cleanup();
        resolve({ ok: false, reason: 'Authorization timed out. Try again.' });
      }, 5 * 60 * 1000);

      const cleanup = (): void => {
        clearTimeout(timeout);
        server.removeAllListeners('request');
      };

      server.on('request', (request: IncomingMessage, response) => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');

        if (url.pathname !== '/callback') {
          response.writeHead(404, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          response.end('Not found');
          return;
        }

        const error = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        const state = url.searchParams.get('state');

        // A request that did not originate from our consent flow must not be
        // able to complete (or abort) it: ignore it and keep waiting.
        if (state !== expectedState) {
          response.writeHead(400, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          response.end(
            '<html><body><h2>TrackWork</h2><p>Invalid authorization response. ' +
              'Return to the app and start the connection again.</p></body></html>',
          );
          return;
        }

        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        response.end(
          error || !code
            ? '<html><body><h2>TrackWork</h2><p>Authorization was not completed. You can close this tab.</p></body></html>'
            : '<html><body><h2>TrackWork</h2><p>Account connected. You can close this tab and return to the app.</p></body></html>',
        );

        cleanup();
        if (error || !code) {
          resolve({ ok: false, reason: error ?? 'Missing authorization code.' });
        } else {
          const address = server.address();
          const port = typeof address === 'object' && address ? address.port : 0;
          resolve({ ok: true, code, port });
        }
      });
    });
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
