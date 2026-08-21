/**
 * 웹 거래소 번들에서 현재 x-client-version을 실측한다.
 *
 * 넥슨은 이 값을 알려주는 API를 주지 않는다. 웹 앱이 빌드 시점에 상수로 박아
 * 번들에 넣을 뿐이라, 그 상수를 되읽는 것이 유일하게 정확한 방법이다. 버전을
 * 추측해 올려보는 방식은 1.0.2 → 2.0.0 같은 점프를 못 따라가고, 틀린 값을
 * 넥슨에 던지게 된다.
 *
 * 두 단계를 서로 다른 경로로 받는다. 실측(2026-08-22) 결과:
 *
 *   HTML(/buy 등)      Node fetch → 403,  확장 경유 → 200
 *   /assets/*.js       Node fetch → 200,  (CDN이라 WAF 없음)
 *
 * HTML 라우트는 WAF가 브라우저 아닌 클라이언트를 막는다(헤더를 아무리 맞춰도
 * 403 — TLS 지문으로 보인다). 그래서 엔트리 파일명은 확장으로 알아낸다.
 * 번들 자체는 Node가 직접 받는다 — 2.1MB를 웹소켓으로 나르는 대신 스트리밍
 * 중에 마커를 만나면 끊어 ~300KB만 읽고 끝낸다.
 */

const SITE_ORIGIN = 'https://auction.maplestory.nexon.com';
export const ENTRY_HTML_URL = `${SITE_ORIGIN}/buy`;

// CDN은 UA 없으면 403이다. 실제 크롬과 같은 계열이면 충분하다.
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

// Vite 엔트리. <script type="module" crossorigin src="/assets/index-*.js">
const ENTRY_PATTERN =
  /<script[^>]+type="module"[^>]+src="(\/assets\/index-[^"]+\.js)"/;

// 헤더 이름 상수 바로 뒤에 버전 리터럴이 온다.
//   CLIENT_VERSION:"x-client-version"},Jce="1.0.2"
// 식별자는 빌드마다 바뀌므로 안정적인 문자열에만 앵커를 건다. 실측 기준 이 마커는
// 2.1MB 번들에 정확히 1번, 274KB 지점에 등장한다.
const MARKER = 'x-client-version';
const VERSION_NEAR_MARKER =
  /x-client-version[\s\S]{0,200}?["'](\d+(?:\.\d+){1,3})["']/;

const FETCH_TIMEOUT_MS = 15_000;
const MAX_SCAN_BYTES = 3_000_000;

/** 확장 경유로 HTML 원문을 가져오는 함수. 실패하면 null. */
export type HtmlFetcher = (url: string) => Promise<string | null>;

/** 마커를 만나면 즉시 중단한다. 2.1MB를 끝까지 받지 않기 위한 것. */
async function readBundleUntilMarker(
  url: string,
  signal: AbortSignal
): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': BROWSER_UA },
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (buffer.length < MAX_SCAN_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // 마커가 청크 경계에 걸쳐도 buffer에 누적돼 있어 안전하다.
      if (buffer.includes(MARKER)) {
        // 마커 뒤 버전 리터럴까지 확보되도록 한 청크 더 읽어둔다.
        const { value: tail } = await reader.read();
        if (tail) buffer += decoder.decode(tail, { stream: true });
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return buffer;
}

/**
 * 성공하면 semver 문자열, 실패하면 null. 던지지 않는다 —
 * 탐지 실패는 원래 에러를 그대로 사용자에게 돌려주는 것으로 끝나야 한다.
 */
export async function discoverClientVersion(
  fetchHtml: HtmlFetcher
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const html = await fetchHtml(ENTRY_HTML_URL);
    if (!html) return null;

    const entry = ENTRY_PATTERN.exec(html)?.[1];
    if (!entry) return null;

    const bundle = await readBundleUntilMarker(
      `${SITE_ORIGIN}${entry}`,
      controller.signal
    );
    return VERSION_NEAR_MARKER.exec(bundle)?.[1] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
