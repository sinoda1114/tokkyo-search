/** E2E テスト専用。本番で誤って有効にならないよう、値が "1" のときだけ BigQuery と Gemini を固定の応答に替える。 */
export function isMockExternalApisEnabled(): boolean {
  return process.env.MOCK_EXTERNAL_APIS === "1";
}
