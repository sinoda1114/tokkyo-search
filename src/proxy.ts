import { NextResponse, type NextRequest } from "next/server";

interface Credentials {
  user: string;
  password: string;
}

/** Authorizationヘッダーを読む。Basic認証でない場合と、壊れている場合はnullを返す。 */
function parseBasicAuth(header: string | null): Credentials | null {
  const encoded = header?.match(/^Basic +(\S+)$/i)?.[1];
  if (!encoded) {
    return null;
  }
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const separatorIndex = decoded.indexOf(":");
    if (separatorIndex === -1) {
      return null;
    }
    return { user: decoded.slice(0, separatorIndex), password: decoded.slice(separatorIndex + 1) };
  } catch {
    return null;
  }
}

/**
 * サイト全体へのBasic認証ゲート。アプリのビジネスロジック（Server Actions /
 * Route Handlers / features配下）には一切依存せず、リクエストがルーティングに
 * 入る前段でのみ完結する。外す場合はこのファイルを削除するだけでよい。
 *
 * BASIC_AUTH_USER / BASIC_AUTH_PASSWORD がどちらも未設定の場合は認証をスキップする
 * （ローカル開発を妨げないため）。片方だけの場合は設定の誤りとみなし、公開せずに拒否する。
 */
export default function proxy(request: NextRequest): NextResponse {
  const user = process.env.BASIC_AUTH_USER;
  const password = process.env.BASIC_AUTH_PASSWORD;

  if (!user && !password) {
    return NextResponse.next();
  }
  if (!user || !password) {
    return new NextResponse("認証の設定が不完全なため、表示できません", { status: 503 });
  }

  const provided = parseBasicAuth(request.headers.get("authorization"));
  if (provided?.user === user && provided.password === password) {
    return NextResponse.next();
  }

  return new NextResponse("認証が必要です", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="tokkyo-search", charset="UTF-8"' },
  });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
