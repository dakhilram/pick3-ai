"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const published = require("../web/data/predictions.json");
const {allNumbersText, combination, copyText, freshness, nextScheduled, numbers, valid, monthlyMatches, centralMonth} = require("../web/app.js");

test("the dashboard keeps the published rank and canonical three-digit strings", () => {
  valid(published);
  for (const item of Object.values(published.sessions)) {
    assert.deepEqual(numbers(item), item.predictions.map(pick => pick.group));
    assert.equal(numbers(item).length, 10);
  }
  assert.equal(combination("907"), "079");
  assert.equal(combination("700"), "007");
  assert.deepEqual(numbers({predictions: [{group: "007", representative: "700"}]}), ["007"]);
});

test("single and all copy contain only numbers and retain leading zeros", async () => {
  const item = {predictions: ["007", "049", "123", "456", "018", "222", "345", "567", "789", "009"]
    .map(group => ({group}))};
  const written = [];
  const clipboard = {writeText: async value => written.push(value)};
  assert.equal(allNumbersText(item), "007, 049, 123, 456, 018, 222, 345, 567, 789, 009");
  assert.equal(await copyText(item.predictions[0].group, clipboard), true);
  assert.equal(await copyText(allNumbersText(item), clipboard), true);
  assert.deepEqual(written, ["007", "007, 049, 123, 456, 018, 222, 345, 567, 789, 009"]);
});

test("clipboard fallback supports mobile-style selection and reports failure", async () => {
  let copied = null;
  let removed = false;
  let restored = false;
  const field = {
    style: {}, focus() {}, select() {}, setSelectionRange(start, end) {
      assert.equal(start, 0);
      assert.equal(end, 3);
    }, remove() { removed = true; }
  };
  const doc = {
    body: {append(node) { assert.equal(node, field); }},
    activeElement: {focus() { restored = true; }},
    createElement(tag) { assert.equal(tag, "textarea"); return field; },
    execCommand(command) { assert.equal(command, "copy"); copied = field.value; return true; }
  };
  assert.equal(await copyText("049", {writeText: async () => { throw Error("denied"); }}, doc), true);
  assert.equal(copied, "049");
  assert.equal(removed, true);
  assert.equal(restored, true);
  assert.equal(await copyText("007", null, {
    body: {append() {}}, createElement: () => field, execCommand: () => false
  }), false);
});

test("freshness follows the actual target timestamp and official draw state", () => {
  const item = {target_draw: "2026-10-23T10:00:00-05:00", last_draw: "2026-10-22"};
  assert.equal(freshness(item, new Date("2026-10-23T14:59:59Z")), "Current");
  assert.equal(freshness(item, new Date("2026-10-23T15:06:00Z")), "Awaiting Official Result");
  assert.equal(freshness(item, new Date("2026-10-23T17:01:00Z")), "Update Delayed");
  assert.equal(freshness({...item, last_draw: "2026-10-23"}, new Date("2026-10-23T15:06:00Z")), "Update Delayed");
  assert.equal(freshness({target_draw: null}, new Date()), "Update Delayed");
  const future = {target_draw: "2026-10-23T12:27:00-05:00", last_draw: "2026-10-22"};
  assert.equal(freshness(future, new Date("2026-10-23T15:30:00Z"), {morning: item, day: future}),
    "Awaiting Official Result");
});

test("next scheduled session handles Sundays and both DST offsets", () => {
  assert.deepEqual(nextScheduled(new Date("2026-07-18T23:30:00Z")).session, "night");
  assert.deepEqual(nextScheduled(new Date("2026-10-25T16:00:00Z")), {
    session: "morning", date: "2026-10-26", label: "Monday, October 26", time: "10:00 AM"
  });
  assert.equal(nextScheduled(new Date("2026-11-01T16:00:00Z")).date, "2026-11-02");
});

test("rendered picks, session selection, history, and copy buttons use published groups", async () => {
  const ids = {};
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.style = {}; this.value = ""; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, callback) { this.events[name] = callback; }
    setAttribute() {}
  }
  const doc = {
    getElementById(id) { return ids[id] ||= new Element(id); },
    createElement(tag) { return new Element(tag); },
    querySelector() { return {scrollIntoView() {}}; },
    hidden: false
  };
  const dataset = structuredClone(published);
  dataset.sessions.day.predictions = ["007", "049", "123", "456", "018", "222", "345", "567", "789", "009"]
    .map((group, index) => ({group, representative: [...group].reverse().join(""), model_probability: .01 - index * .0001}));
  dataset.results = [{session: "day", draw_date: "2026-10-23", actual: "700",
    verified_at: "2026-10-23T22:00:00Z", published_at: "2026-10-23T14:00:00Z",
    predictions: dataset.sessions.day.predictions}];
  const written = [];
  const FixedDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : ["2026-10-23T16:00:00Z"])); }
  };
  const context = {
    document: doc, navigator: {clipboard: {writeText: async value => written.push(value)}},
    fetch: async () => ({ok: true, json: async () => dataset}),
    Date: FixedDate, Intl, setInterval() {}, setTimeout() {}, clearTimeout() {}, console
  };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(require.resolve("../web/app.js"), "utf8"), context);
  await new Promise(setImmediate);
  assert.equal(ids.topPicks.children.length, 10);
  assert.equal(ids.topPicks.children[0].children[1].textContent, "007");
  assert.equal(ids.sessions.children.length, 4);
  assert.match(ids.nextTitle.textContent, /^Day ·/);
  assert.match(ids.latestResult.textContent, /Day 700/);
  assert.equal(ids.history.children.at(-1).children[1].textContent, "Matched prediction #1");
  await ids.topPicks.children[0].children[2].events.click();
  await ids.copyAll.events.click();
  assert.deepEqual(written, ["007", dataset.sessions.day.predictions.map(pick => pick.group).join(", ")]);
  assert.equal(ids.copyFeedback.textContent, "Copied all 10 numbers");
  context.navigator.clipboard.writeText = async () => { throw Error("clipboard unavailable"); };
  await ids.copyAll.events.click();
  assert.match(ids.copyFeedback.textContent, /Could not copy/);
  ids.sessionSelect.value = "morning";
  ids.sessionSelect.events.change({target: ids.sessionSelect});
  assert.equal(ids.topPicks.children[0].children[1].textContent, dataset.sessions.morning.predictions[0].group);
  ids.historyDate.value = "2030-01-01";
  ids.historyDate.events.change();
  assert.match(ids.history.children[0].textContent, /No verified official result/);
});

async function bootDashboard(dataset) {
  const ids = {}, requests = [], intervals = [];
  let fetchResponse = async () => ({ok: true, json: async () => dataset});
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.style = {}; this.value = ""; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, callback) { this.events[name] = callback; }
    setAttribute() {}
  }
  const document = {
    getElementById(id) { return ids[id] ||= new Element(id); },
    createElement(tag) { return new Element(tag); },
    querySelector() { return {scrollIntoView() {}}; },
    hidden: false
  };
  const FixedDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : ["2026-11-17T20:00:00Z"])); }
  };
  const context = {
    document, Date: FixedDate, Intl, console,
    fetch: (url, options) => { requests.push({url, options}); return fetchResponse(url, options); },
    setInterval(callback, ms) { intervals.push({callback, ms}); },
    setTimeout() {}, clearTimeout() {}
  };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(require.resolve("../web/app.js"), "utf8"), context);
  await new Promise(setImmediate);
  return {ids, requests, intervals, setFetch(callback) { fetchResponse = callback; }};
}

test("hard refresh bypasses cache, shows loading, updates every section, and keeps selections", async () => {
  const original = structuredClone(published);
  const harness = await bootDashboard(original);
  const {ids, requests} = harness;
  ids.sessionSelect.value = "night";
  ids.sessionSelect.events.change({target: ids.sessionSelect});
  ids.historyDate.value = "2026-11-16";
  ids.historyDate.events.change();
  const before = {picks: ids.topPicks.children, sessions: ids.sessions.children,
    history: ids.history.children, metrics: ids.metrics.children};
  const updated = structuredClone(original);
  updated.generated_at = new Date(Date.parse(original.generated_at) + 60000).toISOString();
  [updated.sessions.night.predictions[0], updated.sessions.night.predictions[1]] =
    [updated.sessions.night.predictions[1], updated.sessions.night.predictions[0]];
  updated.results.push({session: "night", draw_date: "2026-11-17", actual: "007",
    verified_at: updated.generated_at, published_at: original.generated_at,
    predictions: updated.sessions.night.predictions});
  let finishFetch;
  harness.setFetch(() => new Promise(resolve => { finishFetch = resolve; }));
  const first = ids.refreshLatest.events.click();
  assert.equal(ids.refreshLatest.disabled, true);
  assert.match(ids.refreshLatest.className, /is-loading/);
  assert.equal(ids.refreshButtonText.textContent, "Checking latest results...");
  assert.equal(ids.refreshFeedback.textContent, "Checking latest results...");
  const firstUrl = requests.at(-1).url;
  assert.match(firstUrl, /^data\/predictions\.json\?refresh=\d+-\d+$/);
  assert.equal(requests.at(-1).options.cache, "no-store");
  await ids.refreshLatest.events.click();
  assert.equal(requests.at(-1).url, firstUrl);
  finishFetch({ok: true, json: async () => updated});
  await first;
  assert.equal(ids.refreshLatest.disabled, false);
  assert.equal(ids.refreshButtonText.textContent, "Refresh Latest Results");
  assert.equal(ids.refreshFeedback.textContent, "Updated just now");
  assert.match(ids.checkedAt.textContent, /^Last checked /);
  assert.match(ids.latestResult.textContent, /Night 007/);
  assert.equal(ids.sessionSelect.value, "night");
  assert.equal(ids.historyDate.value, "2026-11-16");
  assert.equal(ids.topPicks.children[0].children[1].textContent, updated.sessions.night.predictions[0].group);
  for (const [key, id] of Object.entries({picks: "topPicks", sessions: "sessions", history: "history", metrics: "metrics"})) {
    assert.notEqual(ids[id].children, before[key]);
  }

  harness.setFetch(async () => ({ok: true, json: async () => updated}));
  await ids.refreshLatest.events.click();
  assert.equal(ids.refreshFeedback.textContent, "Already up to date.");
  assert.notEqual(requests.at(-1).url, firstUrl);
  assert.equal(ids.sessionSelect.value, "night");
  assert.equal(ids.historyDate.value, "2026-11-16");
});

test("failed and older refresh responses preserve the latest loaded forecast", async () => {
  const original = structuredClone(published);
  const harness = await bootDashboard(original);
  const {ids, requests, intervals} = harness;
  const updated = structuredClone(original);
  updated.generated_at = new Date(Date.parse(original.generated_at) + 60000).toISOString();
  updated.sessions.morning.predictions.reverse();
  harness.setFetch(async () => ({ok: true, json: async () => updated}));
  await ids.refreshLatest.events.click();
  const latestNumber = updated.sessions.morning.predictions[0].group;
  ids.sessionSelect.value = "morning";
  ids.sessionSelect.events.change({target: ids.sessionSelect});
  assert.equal(ids.topPicks.children[0].children[1].textContent, latestNumber);

  harness.setFetch(async () => { throw Error("offline"); });
  await ids.refreshLatest.events.click();
  assert.match(ids.refreshFeedback.textContent, /Refresh failed: offline/);
  assert.match(ids.refreshFeedback.className, /error/);
  assert.equal(ids.refreshLatest.disabled, false);
  assert.equal(ids.topPicks.children[0].children[1].textContent, latestNumber);

  const malformed = structuredClone(updated);
  malformed.generated_at = new Date(Date.parse(updated.generated_at) + 120000).toISOString();
  malformed.results = [{session: "morning", draw_date: ids.historyDate.value,
    actual: null, predictions: [{group: "007"}]}];
  harness.setFetch(async () => ({ok: true, json: async () => malformed}));
  await ids.refreshLatest.events.click();
  assert.match(ids.refreshFeedback.textContent, /Refresh failed/);
  assert.equal(ids.topPicks.children[0].children[1].textContent, latestNumber);

  harness.setFetch(async () => ({ok: true, json: async () => original}));
  await ids.refreshLatest.events.click();
  assert.match(ids.refreshFeedback.textContent, /No newer data available/);
  assert.equal(ids.topPicks.children[0].children[1].textContent, latestNumber);
  assert.equal(requests.at(-1).options.cache, "no-store");

  const later = structuredClone(updated);
  later.generated_at = new Date(Date.parse(updated.generated_at) + 60000).toISOString();
  harness.setFetch(async () => ({ok: true, json: async () => later}));
  intervals.find(timer => timer.ms === 120000).callback();
  await new Promise(setImmediate);
  assert.equal(ids.generatedAt.textContent, new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short"
  }).format(new Date(later.generated_at)) + " Central");
  assert.equal(requests.at(-1).url, "data/predictions.json");
});


test("monthly matches count each scored draw once, keep leading zeros, and exclude other months and missing forecasts", () => {
  const picks = ["007", "049", "123", "456", "018", "222", "345", "567", "789", "009"].map(group => ({group}));
  const row = (date, session, actual, predictions = picks) => ({
    draw_date: date, session, actual, predictions, published_at: "2026-11-01T00:00:00Z"
  });
  const morning = row("2026-12-01", "morning", "700");
  const results = [morning, morning, row("2026-12-01", "night", "940"),
    row("2026-12-02", "day", "988"), row("2026-12-03", "day", "007", null),
    row("2026-11-30", "night", "007"), row("2027-12-01", "night", "007"),
    row("2026-12-04", "day", null), row("2026-12-04", "night", 700)];
  assert.deepEqual(monthlyMatches(results, "2026-12"), {
    scored: 3, matches: [
      {date: "2026-12-01", session: "night", actual: "940", group: "049", rank: 2},
      {date: "2026-12-01", session: "morning", actual: "700", group: "007", rank: 1}
    ]
  });
  assert.deepEqual(monthlyMatches(results, "2026-10"), {scored: 0, matches: []});
  assert.equal(centralMonth(new Date("2027-01-01T05:59:59Z")), "2026-12");
  assert.equal(centralMonth(new Date("2027-01-01T06:00:00Z")), "2027-01");
});

test("monthly counts agree with the stored forward result ranks", () => {
  const months = new Set(published.results.map(row => row.draw_date.slice(0, 7)));
  for (const month of months) {
    const expected = published.results.filter(row => row.draw_date.startsWith(month) && row.hit_rank != null);
    const {matches} = monthlyMatches(published.results, month);
    assert.deepEqual(new Set(matches.map(row => `${row.date}/${row.session}/${row.rank}`)),
      new Set(expected.map(row => `${row.draw_date}/${row.session}/${row.hit_rank}`)));
  }
});

test("monthly panel selects Central month, displays details, and retains selected month on refresh", async () => {
  const original = structuredClone(published);
  const picks = ["007", "049", "123", "456", "018", "222", "345", "567", "789", "009"].map(group => ({group}));
  original.results = [
    {session: "day", draw_date: "2026-11-01", actual: "700", published_at: "2026-10-31T20:00:00Z", predictions: picks},
    {session: "night", draw_date: "2026-11-01", actual: "999", published_at: "2026-10-31T20:00:00Z", predictions: picks},
    {session: "evening", draw_date: "2026-10-31", actual: "940", published_at: "2026-10-31T15:00:00Z", predictions: picks}
  ];
  const harness = await bootDashboard(original);
  const {ids} = harness;
  assert.equal(ids.matchMonth.value, "2026-11");
  assert.equal(ids.matchSummary.textContent, "1 matched draw of 2 scored draws");
  assert.equal(ids.matchList.children.length, 1);
  assert.match(ids.matchList.children[0].children[0].textContent, /Nov 1, 2026 · Day/);
  assert.equal(ids.matchList.children[0].children[1].textContent, "12:27 PM Central");
  assert.equal(ids.matchList.children[0].children[2].textContent, "Official 700 · Predicted 007");
  assert.equal(ids.matchList.children[0].children[3].textContent, "Matched prediction #1");
  ids.matchMonth.value = "2026-10";
  ids.matchMonth.events.change();
  assert.equal(ids.matchSummary.textContent, "1 matched draw of 1 scored draw");
  const updated = structuredClone(original);
  updated.generated_at = new Date(Date.parse(original.generated_at) + 60000).toISOString();
  updated.results.push({session: "night", draw_date: "2026-11-02", actual: "940", published_at: "2026-11-01T20:00:00Z", predictions: picks});
  harness.setFetch(async () => ({ok: true, json: async () => updated}));
  await ids.refreshLatest.events.click();
  assert.equal(ids.matchMonth.value, "2026-10");
  ids.matchMonth.value = "2026-11";
  ids.matchMonth.events.change();
  assert.equal(ids.matchSummary.textContent, "2 matched draws of 3 scored draws");
  assert.equal(ids.matchList.children[0].children[1].textContent, "10:12 PM Central");
});

test("HTML contains every required dashboard element and asset link", () => {
  const html = fs.readFileSync(require.resolve("../web/index.html"), "utf8");
  const js = fs.readFileSync(require.resolve("../web/app.js"), "utf8");
  const ids = [...js.matchAll(/\$\("([a-zA-Z]+)"\)/g)].map(match => match[1]);
  for (const id of new Set(ids)) assert.equal([...html.matchAll(new RegExp('id="' + id + '"', 'g'))].length, 1, id);
  assert.match(html, /<script src="app.js" defer><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="styles.css">/);
});


test("manual updater opens the authenticated GitHub workflow without credentials", () => {
  const html = fs.readFileSync(require.resolve("../web/index.html"), "utf8");
  const update = fs.readFileSync(require.resolve("../.github/workflows/update.yml"), "utf8");
  const link = html.match(/<a id="manualCheck"[^>]*>/)?.[0];
  assert.ok(link);
  assert.match(link, /href="https:\/\/github\.com\/dakhilram\/pick3-ai\/actions\/workflows\/update\.yml"/);
  assert.match(link, /target="_blank"/);
  assert.match(link, /rel="noopener noreferrer"/);
  assert.match(html, /id="manualCheckHelp"/);
  assert.match(html, /Refresh Latest Results only reloads published data/);
  assert.match(update, /^  workflow_dispatch:$/m);
});
