import assert from "node:assert/strict";

export async function checkModels(browser, url, noSideScroll, pickCompact) {
  const api = await fetch(url + "/api/models");
  assert.equal(api.headers.get("access-control-allow-origin"), "*");
  const { models, vapor, feed } = await api.json();
  assert.equal(vapor.local, "https://aicharts.io/models/local");
  const listing = models.find(m => m.kind === "listing" && m.localBuilds.length);
  const rss = await (await fetch(url + new URL(feed).pathname)).text();
  const map = await (await fetch(url + "/sitemap.xml")).text();
  const llms = await (await fetch(url + "/llms.txt")).text();
  assert.match(llms, /sourceUrl links to Cursor directly/);
  const docs = await (await fetch(url + "/api")).text();
  assert.match(docs, /Epoch AI license applies only to archived results/);
  for (const slug of ["local", listing?.slug].filter(Boolean)) {
    const image = await fetch(url + "/api/share/" + slug);
    assert.equal(image.headers.get("content-type"), "image/png");
    const png = Buffer.from(await image.arrayBuffer());
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  }
  for (const m of models) {
    assert.ok(rss.includes("<link>" + m.url + "</link>"));
    assert.equal(map.includes("<loc>" + m.url + "</loc>"), m.status !== "unconfirmed");
    if (m.status === "listed") assert.ok(llms.includes(m.url));
  }
  for (const width of [320, 1280]) for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({
      viewport: { width, height: 910 }, javaScriptEnabled, colorScheme: width === 320 ? "dark" : "light",
      reducedMotion: "reduce", serviceWorkers: "block",
    });
    try {
      await context.route("**/*", r => new URL(r.request().url()).origin === url ? r.continue() : r.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(5500);
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      const visit = async (href, name) => {
        const path = new URL(href, url).pathname;
        assert.equal((await page.goto(url + path)).status(), 200);
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://aicharts.io" + path);
        assert.equal(await noSideScroll(page), true, path + " scrolls sideways");
        if (process.env.RA_WALK_DIR && javaScriptEnabled) {
          await page.screenshot({ path: `${process.env.RA_WALK_DIR}/${name}-${width}.png` });
        }
      };
      await visit("/models", "models");
      assert.equal(await page.locator('link[type="application/rss+xml"]').getAttribute("href"), feed);
      await page.locator("#opencode summary").click();
      assert.equal(await page.locator("#opencode li a").count(), models.filter(m => m.openCode).length);
      assert.ok(await noSideScroll(page));
      assert.ok(await page.locator('main a[href="/models/local"]').first().isVisible());
      if (listing) {
        assert.ok(await page.locator(`main a[href="/models/${listing.slug}"]`).first().isVisible());
        await visit(listing.url, "listing");
        assert.equal(await page.locator("main h1").innerText(), listing.name);
        assert.equal(await page.locator(".lead").innerText(), listing.summary);
        for (const source of Object.values(listing.sources)) assert.ok(await page.locator(`main a[href="${source}"]`).first().isVisible());
        if (!listing.terminalBench) assert.match(await page.locator("main").innerText(), /no reviewed Terminal-Bench run/);
      }
      const grok = models.find(m => m.slug === "grok-5-beta");
      assert.ok(grok && grok.settings.cursor.length >= 4);
      await visit(grok.url, "grok");
      assert.equal(await page.locator("main h1").innerText(), grok.name);
      const coding = page.getByRole("region", { name: "Grok 5 Beta on CursorBench" });
      for (const row of grok.settings.cursor) {
        const cells = await coding.getByRole("row", { name: new RegExp("^" + row.effort + " ") }).innerText();
        for (const value of [row.score, row.cost, row.tokens, row.steps]) assert.ok(cells.includes(value));
        if (row.sourceUrl) assert.ok(await page.locator('main a[href="' + row.sourceUrl + '"]').first().isVisible());
      }
      if (grok.pricing?.promotional) {
        assert.match(await page.locator("main").innerText(), /promotional beta rate/);
        assert.match(await page.locator("main").textContent(), /256k input threshold/);
      }
      if (javaScriptEnabled) {
        await page.goto(url + "/?release=" + grok.slug);
        await page.locator('.pareto-card a[href="/models/' + grok.slug + '"]').first().waitFor();
        const note = await page.locator('.pareto-card .benchmark-note:has(a[href="https://cursor.com/cursorbench"])').innerText();
        assert.equal(note.includes("Direct results from Cursor"), grok.settings.cursor.some(r => r.sourceUrl));
        assert.equal(note.includes("CC BY 4.0"), grok.settings.cursor.some(r => !r.sourceUrl));
        assert.equal(await noSideScroll(page), true);
      }
      if (grok.status === "current") assert.ok(llms.includes(grok.url));
      await visit(vapor.local, "local");
      assert.equal(await page.locator(".local-builds li").count(), vapor.builds.length);
      assert.ok(await page.locator(`a[href="${vapor.setup}"]`).last().isVisible());
      assert.equal(await page.locator(".local-options").isVisible(), javaScriptEnabled);
      if (javaScriptEnabled) {
        const outcome = page.locator(".local-outcome");
        const expectStatus = async text => outcome.getByText(text, { exact: true }).waitFor();
        await expectStatus("2 matches");
        const edit = page.getByRole("button", { name: "Edit and test" });
        await edit.press("Enter");
        await expectStatus("No matches");
        assert.equal(await edit.getAttribute("aria-pressed"), "true");
        await pickCompact(page, "Memory", "32 GB", "32");
        await expectStatus("1 match");
        await pickCompact(page, "Free disk", "16 GiB", "16");
        await expectStatus("No matches");
        await pickCompact(page, "Free disk", "24 GiB", "24");
        await expectStatus("1 match");
        await page.locator(".local-command summary").click();
        const command = await page.locator(".local-command").innerText();
        assert.ok(command.includes("vapor opencode --local " + vapor.builds.find(b => b.editWithReview).id));
        assert.ok(await noSideScroll(page));
        await page.getByRole("button", { name: "Read code" }).press("Space");
        await pickCompact(page, "Memory", "8 GB", "8");
        await expectStatus("1 match");
        assert.equal(await page.locator(".local-builds li").first().getAttribute("id"), "qwen3.5:4b");
      } else {
        assert.ok(await page.locator(".local-caveat").isVisible());
        assert.equal(await page.locator(".local-fit").first().isVisible(), false);
        assert.equal(await page.locator(".local-results tbody tr").count(), 4);
      }
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
  console.log("Verified the model pages, feeds, and local setup filters at 320 and 1280 px with scripts on and off.");
}
