import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // E2E の実行が、開発中の `next dev` の `.next` を壊さないよう分ける。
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
