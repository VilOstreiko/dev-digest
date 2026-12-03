import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';

const makeLog = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('loadConfig', () => {
  it('uses defaults and strips trailing slashes', () => {
    const log = makeLog();
    expect(loadConfig({}, log)).toEqual({
      apiUrl: 'http://localhost:3001',
      waitSeconds: 90,
      httpTimeoutMs: 15000,
    });
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://127.0.0.1:3001///' }, log).apiUrl).toBe('http://127.0.0.1:3001');
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('rejects non-http URLs and garbage with a stderr warning', () => {
    const log = makeLog();
    expect(loadConfig({ DEVDIGEST_API_URL: 'file:///etc/passwd' }, log).apiUrl).toBe('http://localhost:3001');
    expect(loadConfig({ DEVDIGEST_API_URL: 'not a url' }, log).apiUrl).toBe('http://localhost:3001');
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it('clamps wait seconds and falls back on invalid numbers', () => {
    const log = makeLog();
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_SECONDS: '500' }, log).waitSeconds).toBe(120);
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_SECONDS: '0' }, log).waitSeconds).toBe(0);
    expect(loadConfig({ DEVDIGEST_MCP_WAIT_SECONDS: '-5' }, log).waitSeconds).toBe(90);
    expect(loadConfig({ DEVDIGEST_MCP_HTTP_TIMEOUT_MS: 'abc' }, log).httpTimeoutMs).toBe(15000);
    expect(loadConfig({ DEVDIGEST_MCP_HTTP_TIMEOUT_MS: '2000' }, log).httpTimeoutMs).toBe(2000);
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});
