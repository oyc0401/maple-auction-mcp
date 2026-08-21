import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getDataDirectory } from '../dataDir.js';

/**
 * api.mskr.nexon.com이 요구하는 x-client-version의 단일 소유처.
 *
 * 이 값은 웹 거래소가 빌드 시점에 번들에 박아두는 상수라, 넥슨이 클라이언트를
 * 패치하면 조용히 올라간다. 낡은 값을 보내면 쿠키가 유효해도 426으로 튕기고
 * 세션까지 무효화되므로, 하드코딩만으로는 매번 npm 릴리스를 기다려야 한다.
 *
 * 우선순위: 환경변수 > 디스크 캐시(자동 탐지 결과) > 빌드 시점 기본값.
 * 환경변수를 최상위에 둔 건 릴리스 전에도 사용자가 스스로 빠져나올 수 있게 하기 위해서다.
 */

// 최후의 폴백. 자동 탐지가 실패해도 최소한 이 값으로는 동작한다.
export const DEFAULT_CLIENT_VERSION = '1.0.2';

const CACHE_FILE = 'client-version.json';
const SEMVER = /^\d+(?:\.\d+){1,3}$/;

interface CachedClientVersion {
  version: string;
  detectedAt: string;
}

let current: string | null = null;

function fromEnvironment(): string | null {
  const raw = process.env.MAPLE_CLIENT_VERSION?.trim();
  return raw && SEMVER.test(raw) ? raw : null;
}

function cacheFile(): string {
  return join(getDataDirectory(), CACHE_FILE);
}

async function readCache(): Promise<string | null> {
  try {
    const parsed = JSON.parse(
      await readFile(cacheFile(), 'utf8')
    ) as Partial<CachedClientVersion>;
    return typeof parsed.version === 'string' && SEMVER.test(parsed.version)
      ? parsed.version
      : null;
  } catch {
    return null;
  }
}

async function writeCache(version: string): Promise<void> {
  try {
    await mkdir(getDataDirectory(), { recursive: true });
    const payload: CachedClientVersion = {
      version,
      detectedAt: new Date().toISOString(),
    };
    await writeFile(cacheFile(), JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // 캐시는 있으면 좋은 것일 뿐이다. 못 써도 메모리 값으로 계속 동작한다.
  }
}

/**
 * 헤더 구성 시점에 쓰는 동기 접근자. 첫 호출 전에 loadClientVersion()이
 * 끝나 있으면 캐시 값을, 아니면 환경변수/기본값을 준다.
 */
export function getClientVersion(): string {
  return fromEnvironment() ?? current ?? DEFAULT_CLIENT_VERSION;
}

/** 프로세스 시작 시 1회. 디스크 캐시를 메모리로 끌어올린다. */
export async function loadClientVersion(): Promise<string> {
  if (current === null) current = await readCache();
  return getClientVersion();
}

/** 자동 탐지가 새 값을 찾았을 때. 환경변수가 있으면 그쪽이 계속 이긴다. */
export async function setClientVersion(version: string): Promise<void> {
  if (!SEMVER.test(version)) return;
  current = version;
  await writeCache(version);
}

/** 테스트 전용. 모듈 수준 캐시를 비운다. */
export function resetClientVersionCache(): void {
  current = null;
}
