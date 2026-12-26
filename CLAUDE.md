@AGENTS.md

## クラウドセッションで同梱の pstack を使うときの読み替え

クラウド（claude.ai/code）では pstack プラグインが登録されず、`.claude/pstack/` のファイルを Read するだけになる。
同梱ファイルは配布元と同一に保ち、違いはここで吸収する。

- **専用エージェント**: `pstack:poteto-agent` と `pstack:comment-sicko` は呼び出せない。`general-purpose` に委譲し、`.claude/pstack/agents/poteto-agent.md` または `.claude/pstack/agents/comment-sicko.md` を最初に Read して従うよう指示する。
- **スラッシュコマンド**: `/pstack:<name>` は使えない。`.claude/pstack/skills/<name>/SKILL.md` を Read して従う。
- **パス**: 手順内の `pstack/...`（`git show origin/main:pstack/...` を含む）は `.claude/pstack/...` と読み替える。計画ファイルへ転記するときも読み替えた後のパスを書く。
- **未同梱のスクリプト**: `poteto-mode/scripts/`（`watch-pr`・`check-plan.mjs`・`orch.ts` など）は無い。PR の状態は `gh pr view`・`gh pr checks` と未解決のレビュースレッドで判定する。GitHub CLI が無ければ GitHub の連携ツールを使う。計画の検査や worktree の監査は手で確認し、スクリプトを使っていないと明記する。
- **外部プラグインのスキル**: `control-ui`・`control-cli`・`deslop` は無い。UI の確認は、Playwright があればそれで行う。代替が無い工程は、飛ばしたことを明記する。
