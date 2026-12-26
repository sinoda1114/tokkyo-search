import { describe, expect, it } from "vitest";
import { resolveRootId } from "./term-root";

function resolve(startId: string, parents: Record<string, string | null>) {
  const nodes = Object.entries(parents).map(([id, parentTermId]) => ({ id, parentTermId }));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return resolveRootId(byId.get(startId)!, byId);
}

describe("resolveRootId", () => {
  it("親を根までたどる", () => {
    expect(resolve("c", { a: null, b: "a", c: "b" })).toBe("a");
  });

  it("親が見つからないとき、たどれた所を根とする", () => {
    expect(resolve("b", { b: "削除済み" })).toBe("b");
  });

  it("親子関係が循環していても止まる", () => {
    expect(resolve("a", { a: "b", b: "a" })).toBe("b");
  });
});
