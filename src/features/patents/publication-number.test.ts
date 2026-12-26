import { describe, expect, it } from "vitest";
import { toPublicationNumberCandidates } from "./publication-number";

describe("toPublicationNumberCandidates", () => {
  it.each([
    "特開2015-000123号公報",
    "特開2015-000123",
    "特開2015-123号公報",
    "特開２０１５－０００１２３号公報",
    "JP2015-000123A",
    "JP2015-123A",
    "JP2015000123A",
    "JP 2015-000123 A",
    "JP-2015000123-A",
    " jp-2015000123-a ",
  ])("公開公報の表記 %s をそろえる", (input) => {
    expect(toPublicationNumberCandidates(input)).toEqual(["JP-2015000123-A"]);
  });

  it.each(["特開平5-123456号公報", "JPH05-123456A", "JPH05123456A", "JP-H05123456-A"])(
    "和暦の表記 %s をそろえる",
    (input) => {
      expect(toPublicationNumberCandidates(input)).toEqual(["JP-H05123456-A"]);
    },
  );

  it("昭和の公報と、公表公報も扱う", () => {
    expect(toPublicationNumberCandidates("特開昭63-1234号")).toEqual(["JP-S63001234-A"]);
    expect(toPublicationNumberCandidates("特表2015-500001号公報")).toEqual(["JP-2015500001-A"]);
  });

  it("特許公報は、番号だけでは決まらない種別を両方返す", () => {
    expect(toPublicationNumberCandidates("特許第6123456号")).toEqual([
      "JP-6123456-B2",
      "JP-6123456-B1",
    ]);
    expect(toPublicationNumberCandidates("JP6123456B1")).toEqual(["JP-6123456-B1"]);
  });

  it("解釈できない表記は、書き換えずに返す", () => {
    expect(toPublicationNumberCandidates(" US2015/0123456A1 ")).toEqual(["US2015/0123456A1"]);
  });
});
