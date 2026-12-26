/**
 * 保存系の Server Action の結果。
 * 本番では Server Action が投げた例外のメッセージが伏せられるため、利用者に見せる理由は戻り値で返す。
 */
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };
