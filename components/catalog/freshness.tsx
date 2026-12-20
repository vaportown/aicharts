"use client";
import { useEffect, useState } from "react";
import { stale } from "@/lib/evidence";
import { formatFullDate } from "@/lib/format";

export function Freshness({ checked, changed }: { checked: string; changed?: string }) {
  const [old, setOld] = useState(false);
  useEffect(() => {
    const refresh = () => setOld(stale(checked));
    refresh();
    window.addEventListener("pageshow", refresh);
    return () => window.removeEventListener("pageshow", refresh);
  }, [checked]);
  return <span className="freshness">
    Last check <time dateTime={checked}>{formatFullDate(checked.slice(0, 10))}</time>
    {changed && <> · Data changed <time dateTime={changed}>{formatFullDate(changed.slice(0, 10))}</time></>}
    {old && <strong> · Check is at least a week old</strong>}
  </span>;
}
