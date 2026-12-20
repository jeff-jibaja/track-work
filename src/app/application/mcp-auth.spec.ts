import { isAuthorizedMcpHeader, safeEqual } from '../../../electron/mcp-auth';

describe('MCP bearer auth', () => {
  it('accepts a matching bearer token and rejects wrong or missing values', () => {
    expect(isAuthorizedMcpHeader('Bearer s3cret', 's3cret')).toBe(true);
    expect(isAuthorizedMcpHeader('bearer s3cret', 's3cret')).toBe(true);
    expect(isAuthorizedMcpHeader('Bearer wrong', 's3cret')).toBe(false);
    expect(isAuthorizedMcpHeader('Basic s3cret', 's3cret')).toBe(false);
    expect(isAuthorizedMcpHeader(undefined, 's3cret')).toBe(false);
    expect(isAuthorizedMcpHeader('Bearer ', 's3cret')).toBe(false);
  });

  it('rejects any header when no token is configured', () => {
    expect(isAuthorizedMcpHeader('Bearer s3cret', '')).toBe(false);
    expect(isAuthorizedMcpHeader('Bearer ', '   ')).toBe(false);
  });

  it('compares equal-length secrets without leaking a match', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
