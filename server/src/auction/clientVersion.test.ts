import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CLIENT_VERSION,
  getClientVersion,
  loadClientVersion,
  resetClientVersionCache,
  setClientVersion,
} from './clientVersion.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'maple-cv-'));
  process.env.MAPLE_AUCTION_DATA_DIR = dir;
  delete process.env.MAPLE_CLIENT_VERSION;
  resetClientVersionCache();
});

afterEach(async () => {
  delete process.env.MAPLE_AUCTION_DATA_DIR;
  delete process.env.MAPLE_CLIENT_VERSION;
  await rm(dir, { recursive: true, force: true });
});

describe('clientVersion', () => {
  it('아무것도 없으면 빌드 시점 기본값을 쓴다', async () => {
    expect(await loadClientVersion()).toBe(DEFAULT_CLIENT_VERSION);
  });

  it('환경변수가 기본값과 캐시를 모두 이긴다', async () => {
    await setClientVersion('1.0.9');
    process.env.MAPLE_CLIENT_VERSION = '2.0.0';
    expect(getClientVersion()).toBe('2.0.0');
  });

  it('형식이 깨진 환경변수는 무시한다', () => {
    process.env.MAPLE_CLIENT_VERSION = 'latest';
    expect(getClientVersion()).toBe(DEFAULT_CLIENT_VERSION);
  });

  it('탐지 결과를 디스크에 저장하고 다음 프로세스에서 되읽는다', async () => {
    await setClientVersion('1.0.7');
    const saved = JSON.parse(
      await readFile(join(dir, 'client-version.json'), 'utf8')
    );
    expect(saved.version).toBe('1.0.7');

    resetClientVersionCache(); // 재시작 흉내
    expect(await loadClientVersion()).toBe('1.0.7');
  });

  it('semver가 아닌 값은 저장하지 않는다', async () => {
    await setClientVersion('nope');
    expect(getClientVersion()).toBe(DEFAULT_CLIENT_VERSION);
  });
});
