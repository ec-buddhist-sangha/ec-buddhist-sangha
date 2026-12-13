const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { JSDOM } = require("jsdom");
const club = require("../data/book_club.json");

test("each book club date has a single reading and the covers exist", () => {
  const dates = new Set(Object.keys(club.history));
  for (const book of club.books) {
    assert.ok(fs.existsSync(path.join(__dirname, "../static", book.cover)));
    assert.equal(new URL(book.url).protocol, "https:");
    for (const date of book.dates) {
      assert.equal(new Date(date).getUTCDay(), 4);
      assert.ok(!dates.has(date));
      dates.add(date);
    }
  }
});

test("hide finished Thursdays and retire the cover after the final meeting", () => {
  const dom = new JSDOM('<section data-book-club-selection>' +
    '<time data-book-club-end="2026-12-17T19:30:00-06:00">December 17</time>' +
    '<time data-book-club-end="2026-12-24T19:30:00-06:00">December 24</time></section>', { runScripts: "outside-only" });
  const { window } = dom;
  const section = window.document.querySelector("section");
  let refresh;
  window.setInterval = fn => { refresh = fn; };
  window.Date.now = () => Date.parse("2026-12-18T01:29:00Z");
  window.eval(fs.readFileSync(path.join(__dirname, "../static/js/book-club.js"), "utf8"));
  assert.equal(section.querySelectorAll("time:not([hidden])").length, 2);
  window.Date.now = () => Date.parse("2026-12-18T01:30:00Z");
  refresh();
  assert.equal(section.querySelector("time:not([hidden])").textContent, "December 24");
  assert.equal(section.hidden, false);
  window.Date.now = () => Date.parse("2026-12-25T01:30:00Z");
  refresh();
  assert.equal(section.hidden, true);
  window.close();
});
