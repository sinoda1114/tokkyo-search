const ERA_LETTERS: Record<string, string> = { 平: "H", 昭: "S" };

function padSerial(serial: string): string {
  return serial.padStart(6, "0");
}

/**
 * 公開番号の表記ゆれを、データベースと BigQuery が使う形（例: "JP-2015000123-A"）に直す。
 *
 * AI が抜き出す引用文献は「特開2015-000123号公報」「JP2015-000123A」「特許第6123456号」のように
 * 日本の公報の書き方になる。特許公報は番号だけでは種別が決まらないため、候補を複数返す。
 * 解釈できない表記は、前後の空白だけを除いて返す。
 */
export function toPublicationNumberCandidates(input: string): string[] {
  const value = input.normalize("NFKC").toUpperCase().replace(/\s/g, "").replace(/[‐‑–—−]/g, "-");

  const westernYear =
    value.match(/^特[開表]((?:19|20)\d{2})-(\d{1,6})(?:号|公報|$)/) ??
    value.match(/^JP-?((?:19|20)\d{2})-(\d{1,6})-?A\d?$/) ??
    value.match(/^JP-?((?:19|20)\d{2})(\d{6})-?A\d?$/);
  if (westernYear) {
    return [`JP-${westernYear[1]}${padSerial(westernYear[2])}-A`];
  }

  const japaneseYear =
    value.match(/^特[開表]([平昭])(\d{1,2})-(\d{1,6})(?:号|公報|$)/) ??
    value.match(/^JP-?([HS])(\d{1,2})-(\d{1,6})-?A\d?$/) ??
    value.match(/^JP-?([HS])(\d{2})(\d{6})-?A\d?$/);
  if (japaneseYear) {
    const [, era, year, serial] = japaneseYear;
    return [`JP-${ERA_LETTERS[era] ?? era}${year.padStart(2, "0")}${padSerial(serial)}-A`];
  }

  const grant = value.match(/^特許第?(\d{7})(?:号|公報|$)/);
  if (grant) {
    return [`JP-${grant[1]}-B2`, `JP-${grant[1]}-B1`];
  }

  const grantWithKind = value.match(/^JP-?(\d{7})-?(B\d)$/);
  if (grantWithKind) {
    return [`JP-${grantWithKind[1]}-${grantWithKind[2]}`];
  }

  return [input.trim()];
}
