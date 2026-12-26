export class JpoNotConfiguredError extends Error {
  constructor(message = "特許庁 特許情報取得APIの認証情報が設定されていません。") {
    super(message);
    this.name = "JpoNotConfiguredError";
  }
}

export class JpoRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JpoRequestError";
  }
}
