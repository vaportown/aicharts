"use client";

import { useState } from "react";
import { measure } from "@/components/article-action";

export function Feedback({ first, other }: { first: string; other: string }) {
  const [done, setDone] = useState(false);
  function answer(yes: boolean) {
    setDone(true);
    measure(yes ? "answer helpful" : "answer unhelpful", "pair", first, other);
  }
  return <div role="group" aria-label="Comparison feedback" className="helpful js-only">
    {done ? <span role="status">Thanks for the feedback.</span> : <>
      Did this help you choose?
      <button type="button" onClick={() => answer(true)}>Yes</button>
      <button type="button" onClick={() => answer(false)}>No</button>
    </>}
  </div>;
}
