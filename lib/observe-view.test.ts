import { expect, test } from "bun:test";
import { observeView, type ViewResult } from "./observe-view";

function fixture() {
  let deliver: ((entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) | undefined;
  let timer: (() => void) | undefined;
  const win = Object.assign(new EventTarget(), {
    IntersectionObserver: class {
      constructor(callback: typeof deliver) { deliver = callback; }
      observe() {}
      disconnect() { deliver = undefined; }
    },
    setTimeout(fn: () => void) { timer = fn; return 1; },
    clearTimeout() { timer = undefined; },
  });
  const doc = Object.assign(new EventTarget(), { defaultView: win, visibilityState: "visible", readyState: "complete" });
  const el = Object.assign(new EventTarget(), { ownerDocument: doc, isConnected: true });
  let state: ViewResult = "pending";
  const attempts: ViewResult[] = [];
  const stop = observeView(el as unknown as HTMLElement, 0.5, () => {
    attempts.push(state);
    return state;
  });
  return {
    stop, doc, win, el, attempts,
    policy(value: ViewResult) { state = value; },
    intersection(...ratios: number[]) {
      deliver?.(ratios.map(r => ({ isIntersecting: r > 0, intersectionRatio: r })));
    },
    tick() { const fn = timer; timer = undefined; fn?.(); },
    pending: () => Boolean(timer),
    choice() { doc.dispatchEvent(new Event("click")); },
  };
}

test("an initial impression waits for the policy and counts once while visible", () => {
  const f = fixture();
  f.doc.readyState = "loading";
  f.intersection(0.75);
  expect(f.pending()).toBe(false);
  f.doc.readyState = "complete";
  f.win.dispatchEvent(new Event("load"));
  expect(f.pending()).toBe(true);
  f.policy("sent");
  f.tick();
  f.intersection(0, 1);
  f.choice();
  f.tick();
  expect(f.attempts).toEqual(["pending", "pending", "sent"]);
  expect(f.pending()).toBe(false);
});

test("the first click can see a ready policy before a pending retry", () => {
  const f = fixture();
  f.intersection(1);
  f.policy("sent");
  f.el.dispatchEvent(new Event("click"));
  expect(f.attempts).toEqual(["pending", "sent"]);
  expect(f.pending()).toBe(false);
});

test("clicks during the final delay cannot consume the pending policy check", () => {
  const f = fixture();
  f.intersection(1);
  for (let i = 0; i < 6; i++) f.tick();
  expect(f.pending()).toBe(true);
  for (let i = 0; i < 7; i++) f.el.dispatchEvent(new Event("click"));
  expect(f.pending()).toBe(true);
  f.policy("sent");
  f.tick();
  expect(f.attempts.at(-1)).toBe("sent");
  expect(f.pending()).toBe(false);
});

test("a later choice can count a current view, never one that left the screen", () => {
  const f = fixture();
  f.policy("choice");
  f.intersection(0.5);
  expect(f.pending()).toBe(false);
  f.choice();
  f.policy("sent");
  f.intersection(1, 0.49);
  f.tick();
  expect(f.attempts).toEqual(["choice"]);
  f.intersection(0.5);
  expect(f.attempts).toEqual(["choice", "sent"]);
  const g = fixture();
  g.policy("choice");
  g.intersection(1);
  g.choice();
  g.policy("sent");
  g.tick();
  expect(g.attempts).toEqual(["choice", "sent"]);
});

test("hidden tabs wait for visibility and unmount cancels an outstanding view", () => {
  const f = fixture();
  f.doc.visibilityState = "hidden";
  f.intersection(0.7);
  expect(f.attempts).toEqual([]);
  f.doc.visibilityState = "visible";
  f.doc.dispatchEvent(new Event("visibilitychange"));
  expect(f.pending()).toBe(true);
  f.stop();
  f.policy("sent");
  f.tick();
  f.choice();
  f.win.dispatchEvent(new Event("load"));
  f.el.dispatchEvent(new Event("click"));
  f.doc.dispatchEvent(new Event("visibilitychange"));
  expect(f.attempts).toEqual(["pending"]);
  expect(f.pending()).toBe(false);
});

test("a blocked view stops and a missing policy cannot poll forever", () => {
  const f = fixture();
  f.policy("blocked");
  f.intersection(1);
  f.choice();
  f.tick();
  f.intersection(0, 1);
  expect(f.attempts).toEqual(["blocked"]);
  const g = fixture();
  g.intersection(1);
  for (let i = 0; i < 30; i++) g.tick();
  expect(g.pending()).toBe(false);
  expect(g.attempts.length).toBeLessThan(12);
  g.stop();
});
