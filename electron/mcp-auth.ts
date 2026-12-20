/**
 * Optional bearer-token authentication for the local MCP HTTP server.
 *
 * The server binds to 127.0.0.1, but any local process (or a browser page
 * abusing a permissive CORS setup) could still reach it. When a token is
 * configured (`TRACKWORK_MCP_TOKEN`, or `TRACKWORK_MCP_AUTH=required` which
 * generates `userData/mcp-token`), every request must present it as
 * `Authorization: Bearer <token>`.
 */

/** Constant-time string comparison for equal-length secrets. */
export function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

/** True when `header` is `Bearer <expected>` (scheme is case-insensitive). */
export function isAuthorizedMcpHeader(
  header: string | undefined,
  expectedToken: string,
): boolean {
  const expected = expectedToken.trim();
  if (!expected || typeof header !== 'string') {
    return false;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) {
    return false;
  }
  return safeEqual(match[1].trim(), expected);
}
