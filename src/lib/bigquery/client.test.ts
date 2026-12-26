import { beforeEach, describe, expect, it, vi } from "vitest";

const { createQueryJobMock } = vi.hoisted(() => ({ createQueryJobMock: vi.fn() }));

vi.mock("@google-cloud/bigquery", () => ({
  BigQuery: class {
    createQueryJob = createQueryJobMock;
  },
}));

vi.mock("@/lib/env", () => ({
  env: {
    GCP_PROJECT_ID: "test-project",
    GCP_SERVICE_ACCOUNT_KEY: Buffer.from(
      JSON.stringify({ client_email: "test@example.com", private_key: "dummy" }),
    ).toString("base64"),
    BQ_MAX_BYTES_BILLED: 5000,
  },
}));

import { runSearchQuery } from "./client";
import { BigQueryCostLimitError } from "./cost-guard";
import { BigQueryTimeoutError } from "./errors";

const query = { sql: "SELECT 1", params: {} };

function estimateJob(totalBytesProcessed: string) {
  return [{ metadata: { statistics: { query: { totalBytesProcessed } } } }];
}

beforeEach(() => {
  createQueryJobMock.mockReset();
});

describe("runSearchQuery", () => {
  it("完了後に読み直した、実際のスキャン量を返す", async () => {
    createQueryJobMock.mockResolvedValueOnce(estimateJob("1000")).mockResolvedValueOnce([
      {
        metadata: { statistics: {} },
        getQueryResults: async () => [[{ id: 1 }]],
        getMetadata: async () => [{ statistics: { query: { totalBytesBilled: "4096" } } }],
      },
    ]);

    expect(await runSearchQuery(query)).toEqual({ rows: [{ id: 1 }], totalBytesProcessed: 4096 });
    expect(createQueryJobMock.mock.calls[1][0]).toMatchObject({ maximumBytesBilled: "5000" });
  });

  it("スキャン量を読めなくても結果を返し、見積もりの値で代える", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    createQueryJobMock.mockResolvedValueOnce(estimateJob("1000")).mockResolvedValueOnce([
      {
        getQueryResults: async () => [[{ id: 1 }]],
        getMetadata: async () => {
          throw new Error("通信エラー");
        },
      },
    ]);

    expect(await runSearchQuery(query)).toEqual({ rows: [{ id: 1 }], totalBytesProcessed: 1000 });
  });

  it("見積もりが上限を超えるとき、実行しない", async () => {
    createQueryJobMock.mockResolvedValueOnce(estimateJob("5001"));

    await expect(runSearchQuery(query)).rejects.toThrow(BigQueryCostLimitError);
    expect(createQueryJobMock).toHaveBeenCalledTimes(1);
  });

  it("応答が返らないとき、時間切れで失敗する", async () => {
    vi.useFakeTimers();
    try {
      createQueryJobMock.mockReturnValue(new Promise(() => {}));

      const result = expect(runSearchQuery(query)).rejects.toThrow(BigQueryTimeoutError);
      await vi.advanceTimersByTimeAsync(60_000);
      await result;
    } finally {
      vi.useRealTimers();
    }
  });

  it("時間切れの後に見積もりが返っても、課金対象の検索を始めない", async () => {
    vi.useFakeTimers();
    try {
      createQueryJobMock.mockReturnValueOnce(
        new Promise((resolve) => setTimeout(() => resolve(estimateJob("1000")), 61_000)),
      );

      const result = expect(runSearchQuery(query)).rejects.toThrow(BigQueryTimeoutError);
      await vi.advanceTimersByTimeAsync(62_000);
      await result;
      expect(createQueryJobMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("スキャン量の取得だけが時間切れのとき、結果を捨てずに返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      createQueryJobMock.mockResolvedValueOnce(estimateJob("1000")).mockResolvedValueOnce([
        {
          getQueryResults: () =>
            new Promise((resolve) => setTimeout(() => resolve([[{ id: 1 }]]), 59_000)),
          getMetadata: () => new Promise(() => {}),
        },
      ]);

      const result = runSearchQuery(query);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await result).toEqual({ rows: [{ id: 1 }], totalBytesProcessed: 1000 });
    } finally {
      vi.useRealTimers();
    }
  });
});
