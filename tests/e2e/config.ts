/** E2E実行中だけ使うNext.jsの待受ポート。開発中の `next dev`（既定3000番）と衝突しないようにする。 */
export const E2E_PORT = 3100;

export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

export const E2E_DB_FILE = "./e2e-test.db";

export const E2E_DIST_DIR = ".next-e2e";
