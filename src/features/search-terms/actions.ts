"use server";

import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  searchTerms,
  searchTermTypeValues,
  type SearchTermSource,
  type SearchTermType,
} from "@/db/schema";
import type { Db } from "@/db/client";
import type { ActionResult } from "@/lib/action-result";
import { TERM_TEXT_MAX_LENGTH } from "./limits";

export interface SaveTermsResult {
  insertedCount: number;
  /** 同じ種類・同じ語がすでにあるため、追加しなかった件数。 */
  duplicateCount: number;
  /** 上限文字数を超えるため、追加しなかった語。 */
  tooLongTerms: string[];
}

interface NewTerm {
  termType: SearchTermType;
  text: string;
  parentTermId: string | null;
}

function assertTermTypes(types: SearchTermType[]): void {
  // Server Action の引数の型は実行時には保証されない。未知の種類を保存すると、検索語の画面が開けなくなる。
  if (types.some((type) => !searchTermTypeValues.includes(type))) {
    throw new Error("検索語の種類が不正です");
  }
}

/** 語の前後の空白を除き、空の語と長すぎる語を外して保存する。登録済みの語（同一案件・同一種類・同一テキスト）は無視する。 */
async function insertTerms(
  caseId: string,
  source: SearchTermSource,
  terms: NewTerm[],
): Promise<SaveTermsResult> {
  assertTermTypes(terms.map((term) => term.termType));
  const trimmed = terms
    .map((term) => ({ ...term, text: term.text.trim() }))
    .filter((term) => term.text.length > 0);
  const tooLongTerms = trimmed
    .filter((term) => term.text.length > TERM_TEXT_MAX_LENGTH)
    .map((term) => term.text);
  const valid = trimmed.filter((term) => term.text.length <= TERM_TEXT_MAX_LENGTH);
  if (valid.length === 0) {
    return { insertedCount: 0, duplicateCount: 0, tooLongTerms };
  }

  const { db } = await import("@/db/client");
  const inserted = await db
    .insert(searchTerms)
    .values(valid.map((term) => ({ id: nanoid(), caseId, source, ...term })))
    .onConflictDoNothing()
    .returning({ id: searchTerms.id });

  return {
    insertedCount: inserted.length,
    duplicateCount: valid.length - inserted.length,
    tooLongTerms,
  };
}

/**
 * ユーザーが入力した検索語を termType: "original", source: "user" として一括保存する。
 * 同一案件・同一テキストの重複（`search_terms_case_id_term_type_text_unique`）は無視する。
 * `@/db/client` は関数呼び出し時に遅延インポートする（他featureと同じパターン）。
 */
export async function addSearchTerms(caseId: string, terms: string[]): Promise<SaveTermsResult> {
  return insertTerms(
    caseId,
    "user",
    terms.map((text) => ({ termType: "original", text, parentTermId: null })),
  );
}

export interface SelectedExpansionTerm {
  type: SearchTermType;
  text: string;
  sourceTerm: string;
}

/**
 * `sourceTerm`（展開元の語テキスト）に一致する既存の`search_terms`行を同一案件内から探す。
 * 「概念グループ」は`parentTermId`をルート（`parentTermId`がnullの行）まで辿った先を指すため、
 * 展開元自体がすでに他の語の子（非ルート）であっても、その行のidをそのまま親として使う
 * （ルート解決は検索実行時 `search-service.ts` 側で行う）。
 * 同一テキストの行が複数見つかった場合はルート（`parentTermId`がnull）を優先し、
 * それでも複数あれば最も古い行を採用する。
 */
async function resolveParentIdsBySourceText(
  db: Db,
  caseId: string,
  sourceTexts: string[],
): Promise<Map<string, string>> {
  const parentIdByText = new Map<string, string>();
  if (sourceTexts.length === 0) {
    return parentIdByText;
  }

  const candidateRows = await db
    .select({
      id: searchTerms.id,
      text: searchTerms.text,
      parentTermId: searchTerms.parentTermId,
      createdAt: searchTerms.createdAt,
    })
    .from(searchTerms)
    .where(and(eq(searchTerms.caseId, caseId), inArray(searchTerms.text, sourceTexts)));

  for (const text of sourceTexts) {
    const matches = candidateRows.filter((row) => row.text === text);
    if (matches.length === 0) {
      continue;
    }
    const root = matches.find((row) => row.parentTermId === null);
    const preferred =
      root ??
      matches.reduce((oldest, row) => (row.createdAt < oldest.createdAt ? row : oldest));
    parentIdByText.set(text, preferred.id);
  }

  return parentIdByText;
}

/**
 * AI展開結果からユーザーが選んだ候補語を termType: 選択されたタイプ, source: "llm" として一括保存する。
 * 重複（同一案件・同一タイプ・同一テキスト）は無視する。
 * `sourceTerm`から解決できる既存の検索語があれば`parentTermId`として紐づけ、AND検索の
 * 概念グループを構成できるようにする（見つからない場合はnullのまま保存する）。
 */
export async function saveSelectedExpansions(
  caseId: string,
  selected: SelectedExpansionTerm[],
): Promise<SaveTermsResult> {
  const { db } = await import("@/db/client");
  const sourceTexts = Array.from(
    new Set(selected.map((term) => term.sourceTerm.trim()).filter((text) => text.length > 0)),
  );
  const parentIdByText = await resolveParentIdsBySourceText(db, caseId, sourceTexts);

  return insertTerms(
    caseId,
    "llm",
    selected.map((term) => ({
      termType: term.type,
      text: term.text,
      parentTermId: parentIdByText.get(term.sourceTerm.trim()) ?? null,
    })),
  );
}

export interface ResearchTerm {
  termType: SearchTermType;
  text: string;
}

/**
 * AI文献解析結果からユーザーが選んだ語を、source: "analysis" として一括保存する。
 * `parentTermId` を渡すと、その検索語と同じグループ（OR条件）に入れる。
 * null のときは語ごとに別のグループになり、検索ではすべてがAND条件になる。
 */
export async function addResearchTerms(
  caseId: string,
  terms: ResearchTerm[],
  parentTermId: string | null,
): Promise<ActionResult<SaveTermsResult>> {
  if (parentTermId !== null) {
    const { db } = await import("@/db/client");
    const parents = await db
      .select({ id: searchTerms.id })
      .from(searchTerms)
      .where(and(eq(searchTerms.caseId, caseId), eq(searchTerms.id, parentTermId)))
      .limit(1);
    if (parents.length === 0) {
      return {
        ok: false,
        message: "追加先の検索語が見つかりません。画面を再読み込みして選び直してください。",
      };
    }
  }

  const result = await insertTerms(
    caseId,
    "analysis",
    terms.map((term) => ({ ...term, parentTermId })),
  );
  return { ok: true, ...result };
}

/**
 * 指定した検索語を削除する。`parentTermId`で本語を親として参照している子語（AI展開で
 * 増えた類義語等）はカスケードで一緒に削除する。`search_terms.parentTermId` にはDB側の
 * 外部キー制約を張っていないため、アプリケーション側で子を先に再帰的に削除してから
 * 本体を削除する。他案件の検索語IDを指定した場合は何もしない（caseIdの一致を必須とする）。
 */
export async function deleteSearchTerm(caseId: string, termId: string): Promise<void> {
  const { db } = await import("@/db/client");
  const caseTerms = await db
    .select({ id: searchTerms.id, parentTermId: searchTerms.parentTermId })
    .from(searchTerms)
    .where(eq(searchTerms.caseId, caseId));

  const childIdsByParent = new Map<string, string[]>();
  for (const { id, parentTermId } of caseTerms) {
    if (parentTermId) {
      childIdsByParent.set(parentTermId, [...(childIdsByParent.get(parentTermId) ?? []), id]);
    }
  }

  // Set は反復中に追加した要素も後で巡回し、重複は無視するため、循環参照があっても終わる。
  const idsToDelete = new Set([termId]);
  for (const id of idsToDelete) {
    for (const childId of childIdsByParent.get(id) ?? []) {
      idsToDelete.add(childId);
    }
  }

  await db
    .delete(searchTerms)
    .where(and(eq(searchTerms.caseId, caseId), inArray(searchTerms.id, Array.from(idsToDelete))));
}
