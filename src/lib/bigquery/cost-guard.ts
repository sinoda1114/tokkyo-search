const BYTES_PER_GIB = 1024 ** 3;

export class BigQueryCostLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BigQueryCostLimitError";
  }
}

function toGib(bytes: number): string {
  return (bytes / BYTES_PER_GIB).toFixed(2);
}

export function assertWithinBudget(estimatedBytes: number, maxBytesBilled: number): void {
  if (estimatedBytes > maxBytesBilled) {
    throw new BigQueryCostLimitError(
      `見積もりスキャン量 ${toGib(estimatedBytes)}GB が上限 ${toGib(maxBytesBilled)}GB を超えています`,
    );
  }
}
