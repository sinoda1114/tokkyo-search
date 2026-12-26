import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // E2E（Playwright）実行時、ローカルの通常dev serverと同じ .next を共有して壊さないよう、
  // NEXT_DIST_DIR が設定されている場合のみビルド出力先を分離する（未設定時は既定の .next）。
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // 別サイトの枠の中に表示して削除ボタンなどを押させる攻撃（クリックジャッキング）を防ぐ。
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
