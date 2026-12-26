import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import { searchTermTypeValues } from "@/db/schema";

export const expansionTermTypeSchema = z.enum(searchTermTypeValues).exclude(["original"]);
export const expansionTermTypeValues = expansionTermTypeSchema.options;
export type ExpansionTermType = z.infer<typeof expansionTermTypeSchema>;

export const expansionResultSchema = z.object({
  terms: z.array(
    z.object({
      type: expansionTermTypeSchema,
      text: z.string().min(1),
      sourceTerm: z.string().min(1),
    }),
  ),
});
export type ExpansionResult = z.infer<typeof expansionResultSchema>;

export const expansionResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    terms: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            enum: [...expansionTermTypeValues],
          },
          text: { type: Type.STRING },
          sourceTerm: { type: Type.STRING },
        },
        required: ["type", "text", "sourceTerm"],
      },
    },
  },
  required: ["terms"],
};

export const analysisSearchCandidateSchema = z.object({
  type: expansionTermTypeSchema,
  text: z.string().min(1),
});

const SEARCH_CANDIDATE_MAX_LENGTH = 40;

export const analysisResultSchema = z.object({
  overview: z.string().nullable(),
  background: z.string().nullable(),
  problem: z.string().nullable(),
  solution: z.string().nullable(),
  effect: z.string().nullable(),
  keyTerms: z.array(z.string()),
  // 長すぎる候補は検索語にならない。1件のために解析全体を失敗させず、その候補だけを捨てる。
  searchCandidates: z
    .array(analysisSearchCandidateSchema)
    .transform((candidates) =>
      candidates.filter((candidate) => candidate.text.length <= SEARCH_CANDIDATE_MAX_LENGTH),
    ),
  citedReferences: z.array(z.string()),
});
export type AnalysisResult = z.infer<typeof analysisResultSchema>;

export const analysisResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    overview: { type: Type.STRING, nullable: true },
    background: { type: Type.STRING, nullable: true },
    problem: { type: Type.STRING, nullable: true },
    solution: { type: Type.STRING, nullable: true },
    effect: { type: Type.STRING, nullable: true },
    keyTerms: { type: Type.ARRAY, items: { type: Type.STRING } },
    searchCandidates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, enum: [...expansionTermTypeValues] },
          text: { type: Type.STRING },
        },
        required: ["type", "text"],
      },
    },
    citedReferences: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    "overview",
    "background",
    "problem",
    "solution",
    "effect",
    "keyTerms",
    "searchCandidates",
    "citedReferences",
  ],
};
