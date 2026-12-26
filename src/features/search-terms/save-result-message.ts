import type { SaveTermsResult } from "./actions";
import { TERM_TEXT_MAX_LENGTH } from "./limits";

/** 検索語の保存結果を、追加しなかった語とその理由も含めて利用者向けの文にする。 */
export function describeSavedTerms(result: SaveTermsResult): string {
  const { insertedCount, duplicateCount, tooLongTerms } = result;
  const parts: string[] = [];
  if (insertedCount > 0) {
    parts.push(`${insertedCount}件の検索語を登録しました。`);
  }
  if (duplicateCount > 0) {
    parts.push(`${duplicateCount}件は同じ種類の同じ語が登録済みのため、追加していません。`);
  }
  if (tooLongTerms.length > 0) {
    parts.push(
      `${tooLongTerms.length}件は${TERM_TEXT_MAX_LENGTH}文字を超えるため、登録していません。`,
    );
  }
  return parts.join("");
}
