export interface MeterReading {
  readonly start: number;
  readonly end: number;
  readonly apiUsd: number;
  readonly feeUsd: number;
}

export function thirtyDays(weeklyUsd: number) {
  return (weeklyUsd * 30) / 7;
}

export function weeklyProjection({ start, end, apiUsd, feeUsd }: MeterReading) {
  const points = (Math.round(end * 100) - Math.round(start * 100)) / 100;
  if (
    ![start, end, apiUsd, feeUsd].every(Number.isFinite) ||
    start < 0 ||
    end > 100 ||
    points <= 0 ||
    feeUsd <= 0 ||
    apiUsd < 0
  ) {
    throw new RangeError("Use one increasing meter, a priced amount, and a positive fee.");
  }
  const factor = 100 / points;
  const fullUsd = apiUsd * factor;
  const monthUsd = thirtyDays(fullUsd);
  return { points, factor, perPoint: apiUsd / points, fullUsd, monthUsd, multiple: monthUsd / feeUsd };
}

export type MeterFields = Record<keyof MeterReading, string>;

export function meterFields({ start, end, apiUsd, feeUsd }: MeterReading): MeterFields {
  return { start: start.toFixed(2), end: end.toFixed(2), apiUsd: String(apiUsd), feeUsd: String(feeUsd) };
}

export function readMeter(fields: MeterFields, interrupted: boolean) {
  if (interrupted) {
    return { error: "Choose two readings in the same weekly window, for one subscription and one quota group." } as const;
  }
  const start = Number(fields.start);
  const end = Number(fields.end);
  for (const key of ["start", "end"] as const) {
    const value = fields[key].trim();
    if (!/^(?:\d+|\d*\.\d{1,2})$/.test(value) || Number(value) > 100) {
      return { field: key, error: "Enter percentages from 0 to 100 with up to two decimal places." } as const;
    }
  }
  if (end <= start) {
    return {
      field: "end",
      error: "The ending percentage used must exceed the start. Check for a reset or a reading of quota left.",
    } as const;
  }
  const apiUsd = Number(fields.apiUsd);
  const feeUsd = Number(fields.feeUsd);
  if (!/^(?:\d+|\d*\.\d{1,8})$/.test(fields.apiUsd.trim()) || !Number.isSafeInteger(Math.trunc(apiUsd))) {
    return {
      field: "apiUsd",
      error: "Enter the priced total in dollars, with up to eight decimal places. Leave missing prices out of the estimate.",
    } as const;
  }
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(fields.feeUsd.trim()) || !Number.isSafeInteger(Math.trunc(feeUsd)) || feeUsd <= 0) {
    return { field: "feeUsd", error: "Enter a monthly fee greater than zero in dollars and cents." } as const;
  }
  const sample = { start, end, apiUsd, feeUsd };
  const result = weeklyProjection(sample);
  if (!Number.isSafeInteger(Math.round(result.monthUsd * 100))) {
    return { field: "apiUsd", error: "The estimate is too large to show in cents. Check the cost and meter readings." } as const;
  }
  return { sample, result } as const;
}

export function usd(value: number, digits = 0): string {
  if (value > 0 && value < 0.01) return "<$0.01";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
