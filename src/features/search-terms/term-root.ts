interface TermNode {
  id: string;
  parentTermId: string | null;
}

/** 親をたどり、概念グループの根になる検索語の ID を返す。`termsById` には案件の全検索語を渡す。 */
export function resolveRootId(term: TermNode, termsById: ReadonlyMap<string, TermNode>): string {
  let current = term;
  const visited = new Set([current.id]);
  while (current.parentTermId) {
    const parent = termsById.get(current.parentTermId);
    if (!parent || visited.has(parent.id)) {
      break;
    }
    visited.add(parent.id);
    current = parent;
  }
  return current.id;
}
