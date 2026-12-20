export type ViewResult = "pending" | "choice" | "blocked" | "sent";

// The analytics client starts at idle after load. Observe the current view
// until it can be counted, without saving any activity from before consent.
export function observeView(target: HTMLElement, threshold: number, report: () => ViewResult) {
  const doc = target.ownerDocument;
  const win = doc.defaultView;
  if (!win?.IntersectionObserver) return () => {};
  let visible = false;
  let stopped = false;
  let delay = 50;
  let timer: number | undefined;
  const observer = new win.IntersectionObserver((entries) => {
    const last = entries.at(-1);
    visible = !!last?.isIntersecting && last.intersectionRatio >= threshold;
    check();
  }, { threshold });

  const stop = () => {
    stopped = true;
    observer.disconnect();
    win.clearTimeout(timer);
    win.removeEventListener("load", check);
    doc.removeEventListener("visibilitychange", check);
    doc.removeEventListener("click", afterChoice);
    target.removeEventListener("click", check, true);
  };
  const afterChoice = () => {
    // Let the consent handler finish switching clients first.
    win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      timer = undefined;
      check();
    }, 0);
  };
  const check = () => {
    if (stopped || !visible || !target.isConnected || doc.visibilityState !== "visible") return;
    const result = report();
    if (result === "pending") {
      // Only a fired timer advances the backoff. Clicks during the client's
      // four-second idle timeout must leave the pending check in place.
      if (timer === undefined && doc.readyState === "complete" && delay <= 3200) {
        timer = win.setTimeout(() => {
          timer = undefined;
          delay *= 2;
          check();
        }, delay);
      }
    } else if (result === "choice") {
      win.clearTimeout(timer);
      timer = undefined;
      doc.addEventListener("click", afterChoice);
    } else {
      stop();
    }
  };
  observer.observe(target);
  win.addEventListener("load", check);
  doc.addEventListener("visibilitychange", check);
  target.addEventListener("click", check, true);
  return stop;
}
