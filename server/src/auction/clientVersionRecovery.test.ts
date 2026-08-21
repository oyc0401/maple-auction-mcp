import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AuctionCommandInput, MapleAuctionApi } from './api.js';
import { getClientVersion, resetClientVersionCache } from './clientVersion.js';
import {
  discoverClientVersion,
  ENTRY_HTML_URL,
} from './discoverClientVersion.js';

vi.mock('./discoverClientVersion.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./discoverClientVersion.js')>()),
  discoverClientVersion: vi.fn(),
}));

const discover = vi.mocked(discoverClientVersion);

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'maple-cvr-'));
  process.env.MAPLE_AUCTION_DATA_DIR = dir;
  delete process.env.MAPLE_CLIENT_VERSION;
  resetClientVersionCache();
  discover.mockReset();
});

afterEach(async () => {
  delete process.env.MAPLE_AUCTION_DATA_DIR;
  await rm(dir, { recursive: true, force: true });
});

/**
 * 첫 API 요청은 426, 재시도는 성공. HTML 프로브(확장 경유)는 별도로 집계한다.
 * calls에는 API 요청만 담긴다 — 재시도가 원 요청과 동일한지 보기 위해서다.
 */
function transportFailingOnce(
  calls: AuctionCommandInput[],
  htmlCalls: string[] = []
) {
  return {
    connected: true,
    request: async (cmd: AuctionCommandInput) => {
      if (cmd.url === ENTRY_HTML_URL) {
        htmlCalls.push(cmd.url);
        return {
          id: 'h',
          ok: true as const,
          status: 200,
          bodyText: '<html></html>',
        };
      }
      calls.push(cmd);
      return calls.length === 1
        ? {
            id: 'x',
            ok: false as const,
            code: 'HTTP_ERROR' as const,
            status: 426,
            error: 'HTTP 426',
          }
        : { id: 'x', ok: true as const, status: 200, data: { ok: 1 } };
    },
  };
}

describe('426 자가복구', () => {
  it('번들에서 새 버전을 실측하면 갱신하고 원 요청을 재시도한다', async () => {
    discover.mockResolvedValue('1.0.9');
    const calls: AuctionCommandInput[] = [];
    const api = new MapleAuctionApi(transportFailingOnce(calls));

    const r = await api.getDailyLimit();

    expect(r.ok).toBe(true);
    expect(getClientVersion()).toBe('1.0.9');
    expect(discover).toHaveBeenCalledTimes(1);
    // 재시도는 원 요청과 동일해야 한다 (검색 POST가 프로브로 둔갑하면 안 됨)
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
  });

  it('탐지가 실패하면 원래 426을 그대로 반환한다', async () => {
    discover.mockResolvedValue(null);
    const calls: AuctionCommandInput[] = [];
    const api = new MapleAuctionApi(transportFailingOnce(calls));

    const r = await api.getDailyLimit();

    expect(!r.ok && r.status).toBe(426);
    expect(calls).toHaveLength(1);
  });

  it('이미 쓰던 값과 같으면 재시도하지 않는다 (426 원인이 버전이 아님)', async () => {
    discover.mockResolvedValue(getClientVersion());
    const calls: AuctionCommandInput[] = [];
    const api = new MapleAuctionApi(transportFailingOnce(calls));

    const r = await api.getDailyLimit();

    expect(!r.ok && r.status).toBe(426);
    expect(calls).toHaveLength(1);
  });

  it('쿨다운 안에서는 번들을 다시 받지 않는다', async () => {
    discover.mockResolvedValue(null);
    const calls: AuctionCommandInput[] = [];
    const api = new MapleAuctionApi({
      connected: true,
      request: async (cmd: AuctionCommandInput) => {
        calls.push(cmd);
        return {
          id: 'x',
          ok: false as const,
          code: 'HTTP_ERROR' as const,
          status: 426,
          error: 'HTTP 426',
        };
      },
    });

    await api.getDailyLimit();
    await api.getDailyLimit();
    await api.getDailyLimit();

    expect(discover).toHaveBeenCalledTimes(1);
  });

  it('환경변수가 지정돼 있으면 탐지값보다 우선한다', async () => {
    process.env.MAPLE_CLIENT_VERSION = '3.1.4';
    discover.mockResolvedValue('1.0.9');
    const calls: AuctionCommandInput[] = [];
    const api = new MapleAuctionApi(transportFailingOnce(calls));

    await api.getDailyLimit();

    expect(getClientVersion()).toBe('3.1.4');
  });
});
