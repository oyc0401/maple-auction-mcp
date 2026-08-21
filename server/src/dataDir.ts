import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * MCP 재시작 후에도 살아남는 로컬 데이터 디렉터리.
 *
 * nexon/responseCache.ts도 같은 규약을 쓰지만 그쪽은 폴더 밖을 import 하지
 * 않는다는 규칙(nexon-open-api.test.ts)이 있어 자체 구현을 유지한다.
 * 경로 규약을 바꿀 일이 생기면 두 곳을 함께 고쳐야 한다.
 */
export function getDataDirectory(): string {
  if (process.env.MAPLE_AUCTION_DATA_DIR)
    return process.env.MAPLE_AUCTION_DATA_DIR;
  if (process.platform === 'darwin') {
    return join(
      homedir(),
      'Library',
      'Application Support',
      'maple-auction-mcp'
    );
  }
  if (process.platform === 'win32') {
    return join(
      process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
      'maple-auction-mcp'
    );
  }
  return join(
    process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'),
    'maple-auction-mcp'
  );
}
