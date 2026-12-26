import assert from "node:assert/strict";

const study = "/studies/2026-12-20/retry-or-switch";
const pair = "/compare/gpt-6-3-astra-vs-gemini-4-carbon";
const missing = "/compare/gemini-4-hydrogen-vs-gemini-3-5-flash-lite";
const scope = "/benchmarks/terminal-bench";
const shared = "/?release=gpt-6-2-astra&bench=argo-bench&lab=openai&axis=tokens&effort=medium&view=releases&ctx=live";
const reversed = "?first=gemini-4-carbon&other=gpt-6-3-astra&mode=miss&tries=2&verified=no";

export async function checkDecisions(browser, url, pick) {
  for (const width of [320, 1280]) {
    for (const javaScriptEnabled of [true, false]) {
      const context = await browser.newContext({
        javaScriptEnabled, viewport: {width, height: 850},
        colorScheme: width === 320 ? "dark" : "light", reducedMotion: "reduce", serviceWorkers: "block",
      });
      const errors = [];
      try {
        await context.route("**/*", (route) => new URL(route.request().url()).origin === url
          ? route.continue() : route.abort());
        await context.addInitScript(() => {
          Object.defineProperty(navigator, "clipboard", { value: {
            writeText: async (value) => {
              if (window.rejectCopy) throw new Error("Clipboard blocked");
              window.copied = value;
            },
          } });
        });
        const page = await context.newPage();
        page.setDefaultTimeout(8500);
        page.on("pageerror", (error) => errors.push(error.message));
        const button = (name) => page.getByRole("button", {name, exact:true});
        const fits = async () => assert.equal(await page.evaluate(() =>
          document.documentElement.scrollWidth <= innerWidth), true, `${page.url()} at ${width} px`);
        async function go(path) {
          const response = await page.goto(url + path);
          assert.equal(response.status(), 200, path);
          await fits();
        }
        await go(shared);
        assert.match(await page.locator(".release-head").innerText(), /GPT-6.2 Astra/);
        assert.match(await page.locator(".release-head").innerText(), /Superseded/i);
        assert.match(await page.locator(".pareto-svg").getAttribute("aria-label"), /output tokens/i);
        if (javaScriptEnabled) {
          await page.getByRole("tab", { name: "Anthropic", exact: true }).click();
          await page.waitForURL(({searchParams}) => searchParams.get("lab") === "anthropic");
          await page.reload();
          await page.getByRole("tab", { name: "Anthropic", selected: true }).waitFor();
          await page.goBack();
          await page.getByRole("tab", { name: "OpenAI", selected: true }).waitFor();
          assert.match(await page.locator(".release-head").innerText(), /GPT-6.2 Astra/);
        }
        await go("/?release=unpublished&lab=openai");
        assert.match(await page.locator(".selection-notice").innerText(), /release unavailable/);
        await go("/effort");
        const initialEffortTitle = await page.locator(".step-result h2").innerText();
        assert.match(await page.locator(".step-result").innerText(), /On CursorBench, the score changed by/);
        if (javaScriptEnabled) {
          await pick(page, "Model", "GPT-6.3 Astra", "gpt-6-3-astra");
          await page.reload();
          assert.match(await page.locator(".step-result h2").innerText(), /GPT-6\.3 Astra/);
          await page.goBack();
          await page.locator(".step-result h2").filter({ hasText: initialEffortTitle }).waitFor();
        }
        await go("/effort?bench=argo-bench");
        assert.match(await page.locator(".step-result").innerText(), /\+3\.62 points.*\+\$3\.65/);
        await go("/effort?bench=ironbee&step=missing");
        assert.match(await page.locator("[role=status]").first().innerText(), /unavailable/);
        await go(scope);
        assert.ok(await page.locator(".board-table tbody tr").count() > 20);
        await page.locator(".board-table summary").first().click();
        await fits();
        await page.getByRole("link", {name:/All measured setups/}).click();
        await page.waitForURL(({searchParams}) => searchParams.get("scope") === "all");
        await page.locator(".board-table tbody tr").nth(73).waitFor({state:"attached"});
        assert.match(await page.locator(".board-table").innerText(), /DeepSeek/);
        await page.getByRole("link", {name:/USD \/ attempt/}).click();
        await page.waitForURL(({searchParams}) => searchParams.get("order") === "cost");
        await fits();
        await go("/models/gpt-6-astra");
        const alternatives = page.getByRole("link", { name: /5 GPT-6 Astra setups/ });
        await alternatives.click();
        await page.waitForURL(({searchParams, hash}) => searchParams.get("scope") === "all" && hash.startsWith("#entry-"));
        assert.match(await page.locator("tr:target").innerText(), /GPT-6 Astra/);
        await go(missing);
        assert.match(await page.locator(".pair-answer").innerText(), /GPQA Diamond/);
        assert.equal(await page.locator(".retry,.editor-turn").count(), 0);
        await go(pair);
        assert.equal(await page.locator(".pair-answer .run-cards .run-card").count(), 2);
        assert.match(await page.locator(".paired-counts").innerText(), /50\/420.*211\/525/);
        const turn = page.locator("#editor-turn");
        assert.match(await turn.innerText(), /90,000 cached.*10,000 fresh.*1,000 output/s);
        assert.deepEqual(await turn.locator(".run-card strong").allTextContents(), ["GPT-6.3 Astra", "Gemini 4 Carbon"]);
        const prices = (await (await page.request.get(url + "/api/releases")).json()).releases;
        const turnPrices = slugs => slugs.map(slug => {
          const p = prices.find(r => r.slug === slug).pricing;
          return "$" + ((90 * p.cachedInputPer1M + 10 * p.inputPer1M + p.outputPer1M) / 1000).toFixed(5);
        });
        assert.deepEqual(await turn.locator(".turn-price").allTextContents(), turnPrices(["gpt-6-3-astra", "gemini-4-carbon"]));
        assert.equal(await page.locator('a[href^="https://vapor.town/"]').count(), 0);
        if (javaScriptEnabled) {
          await button("⇄ Swap setups").click();
          await page.locator(".retry h3").filter({hasText:"Gemini 4 Carbon"}).waitFor();
          await page.goBack();
          await page.locator(".retry h3").filter({hasText:"GPT-6.3 Astra"}).waitFor();
          await page.getByRole("checkbox", { name:"I can verify a pass" }).uncheck();
          await page.getByText("Single-attempt pass rates", {exact:true}).waitFor();
          await page.reload();
          assert.equal(await page.getByRole("checkbox", { name:"I can verify a pass" }).isChecked(), false);
          await button("Yes").click();
          await page.getByText("Thanks for the feedback.").waitFor();
        }
        for(const path of [pair,study]) {
          await go(path + reversed);
          assert.match(await page.locator(".plans .plan").first().innerText(), /Carbon.*1/);
          assert.match(await page.locator(".caution").innerText(), /Without a reliable check/);
          assert.match(await page.locator(".plans").innerText(), /68.18%/);
        }
        await page.getByRole("link", {name: /Compare current cached turn costs/}).click();
        await page.waitForURL(url + pair + "#editor-turn");
        await page.locator("#editor-turn:target").waitFor();
        await fits();
        await go("/calculator");
        await page.getByRole("link", {name: /See the calculation/}).click();
        await page.waitForURL(url + "/compare/gemini-4-hydrogen-vs-gpt-6-luna#editor-turn");
        await page.locator("#editor-turn:target").waitFor();
        assert.deepEqual(await turn.locator(".run-card strong").allTextContents(), ["Gemini 4 Hydrogen", "GPT-6 Luna"]);
        assert.deepEqual(await turn.locator(".turn-price").allTextContents(), turnPrices(["gemini-4-hydrogen", "gpt-6-luna"]));
        await fits();
        await go(study);
        assert.match(await page.locator(".study .page-head").innerText(), /47 of 65.*123 of 252/s);
        await page.locator('.study .page-head a[href="#sample"]').click();
        await page.locator("#sample:target").waitFor();
        const wider = await page.locator("#sample").innerText();
        assert.match(wider, /17 of 55/);
        assert.match(wider, /59 of 132/);
        assert.match(wider, /12 of 123/);
        assert.equal(await page.locator('#sample a[href$="/pairs.csv"]').count(), 1);
        await fits();
        await page.locator(".shared-tasks summary").click();
        assert.equal(await page.locator(".count-grid tbody tr").count(), 66);
        if (javaScriptEnabled) {
          const task = page.locator(".task-squares button").first();
          await task.click();
          await task.press("ArrowRight");
          assert.match(await page.locator(".task-map output").innerText(), /Task 2 ·/);
          await button("From the start").click();
          await pick(page, "Attempts on first setup", "5", "5");
          await page.locator(".cost-controls summary").click();
          const cost = page.getByLabel("USD per check");
          await cost.fill("-1");
          await page.locator(".cost-controls [role=alert]").waitFor();
          await cost.fill("7.9312");
          await page.getByLabel("Budget in USD").fill("95.135");
          await page.getByText("Within budget").first().waitFor();
          await button("Copy citation").click();
          await page.getByText("Citation copied.").waitFor();
          const text = await page.evaluate(() => window.copied);
          assert.match(text, /tries=5/);
          assert.match(text, /No live recovery/);
          await page.evaluate(() => { window.rejectCopy = true; });
          await button("Embed chart").click();
          const manual = await page.getByRole("textbox", { name:"Text to copy" }).inputValue();
          assert.match(manual, /chart\.svg/);
          const links = await page.locator(".retry a").evaluateAll(nodes=>nodes.map(a=>a.href));
          assert.doesNotMatch(JSON.stringify([page.url(), text, manual, links]), /7\.9312|95\.135/);
          await fits();
          await go(study + "?first=gemini-4-neon&other=claude-sonnet-5-5&mode=miss");
          await page.locator(".cost-controls summary").click();
          await page.getByLabel("Budget in USD").fill("5.82");
          const neon = page.locator(".plan-money").first();
          await neon.filter({ hasText: /Over budget/ }).waitFor();
          assert.match(await neon.innerText(), /\$5\.82497/);
          await page.getByLabel("Budget in USD").fill("5.83");
          await neon.filter({ hasText: /Within budget/ }).waitFor();
          await fits();
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
  }
  const csv = await fetch(url + "/api/terminal-bench/2026-12-20/counts.csv");
  assert.equal(csv.headers.get("access-control-allow-origin"), "*");
  assert.equal((await csv.text()).trim().split("\n").length, 67);
  const pairs = await fetch(url + "/api/terminal-bench/2026-12-20/pairs.csv");
  assert.equal(pairs.headers.get("access-control-allow-origin"), "*");
  assert.equal((await pairs.text()).trim().split("\n").length, 253);
  const svg = await fetch(url + study + "/chart.svg" + reversed);
  assert.match(await svg.text(), /Gemini 4 Carbon × 1 64.55%/);
  assert.equal((await fetch(url + study + "/chart.svg?first=missing")).status, 400);
  const preview = await fetch(url + "/api/share/retry-or-switch" + reversed);
  assert.equal(preview.headers.get("content-type"), "image/png");
  assert.ok((await preview.arrayBuffer()).byteLength > 10000);
  console.log("Verified shared settings, task counts, prices, privacy, mobile layout, and script-free results.");
}
