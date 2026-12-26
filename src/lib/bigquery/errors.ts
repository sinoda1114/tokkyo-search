/** BigQueryの処理が時間内に終わらなかった場合に投げるエラー。 */
export class BigQueryTimeoutError extends Error {
  constructor() {
    super("検索に時間がかかりすぎたため中断しました。期間や検索語を絞って、もう一度お試しください。");
    this.name = "BigQueryTimeoutError";
  }
}
