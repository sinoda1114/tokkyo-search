import { useEffect } from "react";

/**
 * 未保存の変更があるとき、再読み込み、タブを閉じる操作、リンクでの移動の前にブラウザの確認を出す。
 * リンクはページ全体を読み込み直すため `beforeunload` で足りる。クライアント側の遷移に変えると確認が出なくなる。
 */
export function useUnsavedChangesWarning(hasUnsavedChanges: boolean): void {
  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);
}
