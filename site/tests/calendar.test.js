const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const TEST_NOW = "2026-05-20T12:00:00.000-05:00";
test("calendar descriptions link web addresses while retaining escaped plain text", () => {
  const api = loadApi();
  const html = api.descriptionHtml('Details: https://eauclairesangha.org/book-club/.\n<img src=x onerror=alert(1)> javascript:alert(1)');
  const dom = new JSDOM(html);
  assert.equal(dom.window.document.querySelector('a').href, 'https://eauclairesangha.org/book-club/');
  assert.equal(dom.window.document.querySelectorAll('a').length, 1);
  assert.equal(dom.window.document.querySelector('img'), null);
  assert.match(dom.window.document.body.textContent, /<img src=x onerror=alert\(1\)>/);
  dom.window.close();
});
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [TEST_NOW]));
  }
  static now() {
    return new RealDate(TEST_NOW).getTime();
  }
}

function loadApi() {
  const storage = new Map();
  const context = {
    URL,
    URLSearchParams,
    Date: FixedDate,
    Math,
    console,
    window: {
      location: {
        href: "http://127.0.0.1:1313/ec-buddhist-sangha/admin/calendar/",
        origin: "http://127.0.0.1:1313",
        hostname: "127.0.0.1"
      },
      crypto: {
        randomUUID: () => "test-" + Math.random().toString(16).slice(2)
      },
      localStorage: {
        getItem: (key) => storage.has(key) ? storage.get(key) : null,
        setItem: (key, value) => storage.set(key, String(value))
      }
    },
    document: {
      addEventListener: () => {},
      getElementById: (id) => id === "calendar-app" ? { getAttribute: (name) => name === "data-calendar-local-dev" ? "true" : null } : null
    },
    navigator: {}
  };
  context.window.window = context.window;
  vm.createContext(context);
  const scriptPath = path.join(__dirname, "..", "static", "js", "calendar.js");
  vm.runInContext(fs.readFileSync(scriptPath, "utf8"), context, { filename: scriptPath });
  const api = context.window.ECBSCalendarTest;
  api.__storage = storage;
  return api;
}

function loadDomApi(options = {}) {
  const url = options.url || "http://127.0.0.1:1313/ec-buddhist-sangha/admin/calendar/?month=2026-06";
  const localDev = options.localDev !== false;
  const dom = new JSDOM(
    `<!doctype html><html><body><div id="calendar-app" data-calendar-view="admin" data-calendar-base="http://127.0.0.1:1313/ec-buddhist-sangha/" data-calendar-local-dev="${localDev ? "true" : "false"}"></div></body></html>`,
    {
      runScripts: "outside-only",
      url
    }
  );
  dom.window.console = console;
  dom.window.Date = FixedDate;
  dom.window.scrollTo = () => {};
  const scriptPath = path.join(__dirname, "..", "static", "js", "calendar.js");
  dom.window.eval(fs.readFileSync(scriptPath, "utf8"));
  const api = dom.window.ECBSCalendarTest;
  api.__window = dom.window;
  api.__document = dom.window.document;
  api.__root = dom.window.document.getElementById("calendar-app");
  api.__setStore = (store) => dom.window.localStorage.setItem("ecbs-calendar-v1", JSON.stringify(api.normalizeStore(store)));
  api.__getStore = () => JSON.parse(dom.window.localStorage.getItem("ecbs-calendar-v1"));
  return api;
}

function dateKey(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

test("signedUpPeople dedupes speaker and backup by email", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "slot-a",
    date: "2026-06-02",
    speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
    backups: [
      api.makeVolunteer("Avery M", "", "", "2026-01-02T00:00:00.000Z", "avery@example.com"),
      api.makeVolunteer("Jordan Lee", "", "", "2026-01-03T00:00:00.000Z", "jordan@example.com")
    ]
  });

  const people = api.signedUpPeople(slot);

  assert.equal(people.length, 2);
  assert.deepEqual(Array.from(people.map((person) => person.email)), ["avery@example.com", "jordan@example.com"]);
});

test("attendance count includes speaker backups and attendees without duplicates", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "slot-a",
    date: "2026-06-02",
    speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
    backups: [
      api.makeVolunteer("Jordan Lee", "", "", "2026-01-02T00:00:00.000Z", "jordan@example.com")
    ],
    attendees: [
      api.makeVolunteer("Avery M", "", "", "2026-01-03T00:00:00.000Z", "avery@example.com"),
      api.makeVolunteer("Maya Chen", "", "", "2026-01-04T00:00:00.000Z", "maya@example.com")
    ]
  });

  assert.equal(api.attendanceCount(slot), 3);
});

test("public attendee panel shows count without attendee names", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "slot-a",
    itemType: "meeting",
    date: "2026-06-02",
    attendees: [
      api.makeVolunteer("Maya Chen", "", "", "2026-01-04T00:00:00.000Z", "maya@example.com")
    ]
  });

  const html = api.renderAttendeeListPanel(slot);

  assert.match(html, /1 person attending/);
  assert.doesNotMatch(html, /Maya/);
  assert.doesNotMatch(html, /maya@example.com/);
});

test("calendar admin opens directly during local development", () => {
  const api = loadDomApi();

  assert.equal(api.hasCalendarAdminAccess(), true);
});

test("calendar admin local bypass is disabled outside Hugo local development", () => {
  const api = loadDomApi({
    localDev: false,
    url: "https://eauclairesangha.org/admin/calendar/"
  });

  assert.equal(api.hasCalendarAdminAccess(), false);
});

test("calendar admin local bypass requires the Hugo server marker even on localhost", () => {
  const api = loadDomApi({
    localDev: false,
    url: "http://127.0.0.1:1313/ec-buddhist-sangha/admin/calendar/"
  });

  assert.equal(api.hasCalendarAdminAccess(), false);
});

test("calendar admin ignores guessed cms query outside local development", () => {
  const api = loadDomApi({
    localDev: false,
    url: "https://eauclairesangha.org/admin/calendar/?cms=1"
  });

  assert.equal(api.hasCalendarAdminAccess(), false);
});

test("calendar admin rejects obsolete Decap session handoff outside local development", () => {
  const api = loadDomApi({
    localDev: false,
    url: "https://eauclairesangha.org/admin/calendar/"
  });
  api.__window.sessionStorage.setItem("ecbs-calendar-admin-access", String(Date.now()));

  assert.equal(api.hasCalendarAdminAccess(), false);
});

test("hidden attendance setting removes public meeting attendance controls", () => {
  const api = loadDomApi();
  api.__window.localStorage.setItem("ecbs-calendar-current-user-name", "Current Member");
  api.__window.localStorage.setItem("ecbs-calendar-current-user-email", "current@example.com");
  api.__setStore({
    slots: [
      {
        id: "meeting-open",
        itemType: "meeting",
        date: "2026-06-03",
        title: "Regular meeting",
        attendees: []
      }
    ]
  });

  api.renderCalendar(api.__root, { year: 2026, month: 5 });

  const detailLink = api.__root.querySelector('a[href="/ec-buddhist-sangha/calendar-item/?slot=meeting-open"]');
  const attendLink = api.__root.querySelector('a[href*="slot=meeting-open"][href*="attend=1"]');
  assert.ok(detailLink);
  assert.equal(attendLink, null);
  assert.doesNotMatch(api.__root.textContent, /person attending|people attending/i);

  api.__window.history.replaceState({}, "", "/ec-buddhist-sangha/calendar-item/?slot=meeting-open&attend=1");
  api.renderSchedule(api.__root);

  const slot = api.__getStore().slots.find((item) => item.id === "meeting-open");
  assert.equal(slot.attendees.length, 0);
  assert.doesNotMatch(api.__root.textContent, /You Are Attending|Click To Attend|Attending/i);
});

test("book club calendar details use the shared reading schedule and Central meeting date", () => {
  const api = loadDomApi({ url: "http://127.0.0.1:1313/ec-buddhist-sangha/calendar-item/?slot=book-club" });
  const club = require("../data/book_club.json");
  const data = api.__document.createElement("script");
  data.id = "calendar-book-club-data";
  data.type = "application/json";
  data.textContent = JSON.stringify(club);
  api.__document.body.appendChild(data);
  const render = (overrides = {}) => {
    api.__setStore({ recurrences: [], slots: [{
      id: "book-club", itemType: "meeting", title: "Book club: Mission Majjhima",
      recurrenceId: club.calendar_recurrence_id, date: "2026-11-12", ...overrides
    }] });
    api.renderSchedule(api.__root);
    return api.__root.querySelector('[aria-label="Book club reading"]');
  };
  let reading = render();
  assert.equal(reading.querySelector('h3').textContent, "November 12: All the Fermentations (MN 2)");
  assert.equal(reading.querySelector('a').href, club.history["2026-11-12"].reading);
  assert.equal(reading.querySelectorAll('a')[1].href, club.history["2026-11-12"].video);
  for (const day of [17, 24]) {
    reading = render({ title: "Book club", date: "2026-12-" + day });
    assert.equal(reading.querySelector('h3').textContent, "December " + day + ": Born to Flourish");
    assert.equal(reading.querySelector('a').href, club.books[0].url);
    assert.match(reading.textContent, /Richard J\. Davidson and Cortland Dahl/);
    const ics = api.__root.querySelector('a[download]').href;
    assert.match(decodeURIComponent(ics), /SUMMARY:Book club: Born to Flourish/);
  }
  assert.equal(render({ date: "2026-12-31", title: "Book club" }), null);
  assert.doesNotMatch(decodeURIComponent(api.__root.querySelector('a[download]').href), /Born to Flourish/);
  assert.equal(render({ date: "2026-12-24", canceled: true }), null);
  assert.equal(render({ recurrenceId: "another-club" }), null);
  assert.equal(render({ date: "2030-01-01" }), null);
  assert.equal(render({ canceled: true }), null);
  api.__window.close();
});

test("book club email places Zoom link beside the title and links the selected book only on its dates", () => {
  const api = loadDomApi();
  const club = require("../data/book_club.json");
  const data = api.__document.createElement("script");
  data.id = "calendar-book-club-data";
  data.type = "application/json";
  data.textContent = JSON.stringify(club);
  api.__document.body.appendChild(data);
  const store = api.normalizeStore({ recurrences: [], settings: { zoomLink: club.zoom_url }, slots: [
    { id: "book-club", itemType: "meeting", title: "Book club", recurrenceId: club.calendar_recurrence_id, date: "2026-12-17", useZoom: true, signupsOpen: true },
    { id: "other", itemType: "meeting", title: "Another meeting", date: "2026-12-18", signupsOpen: true }
  ] });
  const preview = api.__document.createElement("div");
  preview.innerHTML = api.upcomingCalendarEmailHtml(store);
  const row = Array.from(preview.querySelectorAll('p')).find(p => p.textContent.startsWith('Dec 17:'));
  const links = row.querySelectorAll('a');
  assert.equal(row.textContent, "Dec 17: Book club (Zoom link): Born to Flourish by Richard J. Davidson and Cortland Dahl");
  assert.equal(links[0].href, "http://127.0.0.1:1313/ec-buddhist-sangha/book-club/");
  assert.equal(links[1].textContent, "Zoom link");
  assert.equal(links[1].href, club.zoom_url);
  assert.equal(links[2].href, club.books[0].url);
  const text = api.upcomingCalendarEmailText(store);
  assert.ok(text.includes(club.books[0].url));
  assert.equal(text.split(club.zoom_url).length - 1, 1);
  assert.match(text, /Dec 18: Another meeting .*: meeting details/);
  store.slots[0].useZoom = false;
  assert.doesNotMatch(api.upcomingCalendarEmailHtml(store), /Zoom link/);
  store.slots[0].date = "2026-12-31";
  assert.doesNotMatch(api.upcomingCalendarEmailText(store), /Sutta: MN|Born to Flourish/);
  api.__window.close();
});

test("public talk cards omit attendance and backup totals", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [{
      id: "talk-counts-hidden",
      date: "2026-06-02",
      title: "Talk without public totals",
      speaker: null, signupsOpen: true,
      backups: [api.makeVolunteer("Backup Member", "", "", "2026-01-01T00:00:00.000Z", "backup@example.com")],
      attendees: [api.makeVolunteer("Attending Member", "", "", "2026-01-01T00:00:00.000Z", "attending@example.com")]
    }]
  });

  api.renderCalendar(api.__root, { year: 2026, month: 5 });

  assert.match(api.__root.textContent, /Sign up as backup/i);
  assert.doesNotMatch(api.__root.textContent, /person attending|people attending|\d+ backups?/i);
});

test("calendar descriptions preserve newlines in tooltips and item pages", () => {
  const api = loadDomApi();
  const description = "First line\n\n\u25cf Second line\n\u25cf Third line";
  api.__setStore({
    slots: [
      { id: "slot-lines", date: "2026-06-02", title: "Line test", description, speaker: null, signupsOpen: true, backups: [] }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5 });
  const calendarDescription = api.__root.querySelector("[data-admin-slot-id] .line-clamp-2 + .line-clamp-2");
  assert.equal(calendarDescription.getAttribute("title"), description);

  api.__window.history.replaceState({}, "", "/ec-buddhist-sangha/calendar-item/?slot=slot-lines");
  api.renderSchedule(api.__root);
  const backLink = api.__root.querySelector('a[href="/ec-buddhist-sangha/calendar/?month=2026-06"]');
  assert.equal(backLink.textContent.trim(), "Back To Calendar");
  const descriptionBlock = api.__root.querySelector("article p.text-gray-600");
  assert.match(descriptionBlock.getAttribute("style"), /white-space:\s*pre-line/);
  assert.match(descriptionBlock.textContent, /First line\n\n● Second line\n● Third line/);
});

test("admin calendar renders moved markers without blanking the page", () => {
  const api = loadApi();
  const noopControl = { addEventListener: () => {} };
  const root = {
    innerHTML: "",
    querySelector: (selector) => {
      if (selector === '[data-action="prev-month"]') return noopControl;
      if (selector === '[data-action="next-month"]') return noopControl;
      if (selector === '[data-action="today"]') return noopControl;
      return null;
    },
    querySelectorAll: () => []
  };

  api.__storage.set("ecbs-calendar-v1", JSON.stringify(api.normalizeStore({
    slots: [
      {
        id: "moved-marker",
        date: "2026-05-26",
        title: "Moved talk",
        description: "This meeting moved.",
        movedToDate: "2026-06-02",
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  })));

  assert.doesNotThrow(() => api.renderAdmin(root, { year: 2026, month: 4 }));
  assert.match(root.innerHTML, /Moved to 6\/2/);
  assert.match(root.innerHTML, /border-red-200 bg-red-50/);
  assert.match(root.innerHTML, /bg-red-100[^"]*text-red-700/);
});

test("admin cancel meeting buttons open confirmation and mark the item canceled", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [
      {
        id: "slot-cancel",
        date: "2026-06-02",
        title: "Cancel test talk",
        description: "Cancel this item.",
        speaker: null, signupsOpen: true,
        backups: [],
        attendees: []
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-cancel" });
  api.__root.querySelector("[data-cancel-meeting]").click();
  assert.match(api.__root.textContent, /Cancel Meeting/);
  assert.match(api.__root.textContent, /Mark as canceled/);
  assert.match(api.__root.textContent, /Remove from calendar/);
  assert.equal(api.__root.querySelector('[name="cancelMode"]:checked').value, "mark");
  assert.match(api.__root.querySelector('[aria-label="Cancel Meeting"]').parentElement.getAttribute("style"), /z-index:\s*60/);

  api.__root.querySelector("[data-confirm-admin-action]").click();
  const store = api.__getStore();
  const slot = store.slots.find((item) => item.id === "slot-cancel");

  assert.equal(slot.canceled, true);
  assert.match(api.__root.textContent, /Meeting canceled/);
  assert.match(api.__root.textContent, /This Meeting Is Canceled/);
});

test("admin cancel meeting can remove the item from the calendar", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true, skippedDates: [] }
    ],
    slots: [
      {
        id: "slot-remove",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        date: "2026-06-02",
        title: "Remove test talk",
        description: "Remove this item.",
        speaker: null, signupsOpen: true,
        backups: [],
        attendees: []
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-remove" });
  api.__root.querySelector("[data-cancel-meeting]").click();
  api.__root.querySelector('[name="cancelMode"][value="remove"]').checked = true;
  api.__root.querySelector("[data-confirm-admin-action]").click();
  const store = api.__getStore();

  assert.equal(store.slots.some((slot) => slot.id === "slot-remove"), false);
  assert.ok(store.recurrences[0].skippedDates.includes("2026-06-02"));
  assert.match(api.__root.textContent, /Calendar item removed/);
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
});

test("admin editor for a canceled item shows remove from calendar", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true, skippedDates: [] }
    ],
    slots: [
      {
        id: "slot-canceled",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        date: "2026-06-02",
        title: "Canceled talk",
        description: "Already canceled.",
        canceled: true,
        speaker: null, signupsOpen: true,
        backups: [],
        attendees: []
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-canceled" });
  assert.equal(api.__root.querySelector("[data-cancel-meeting]"), null);
  assert.ok(api.__root.querySelector("[data-remove-canceled-meeting]"));

  api.__root.querySelector("[data-remove-canceled-meeting]").click();
  assert.match(api.__root.textContent, /Remove From Calendar/);
  api.__root.querySelector("[data-confirm-admin-action]").click();
  const store = api.__getStore();

  assert.equal(store.slots.some((slot) => slot.id === "slot-canceled"), false);
  assert.ok(store.recurrences[0].skippedDates.includes("2026-06-02"));
});

test("admin push-forward button moves a recurring group with no confirmation when no one is signed up", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true }
    ],
    slots: [
      { id: "slot-a", recurrenceId: "weekly-talks", generatedFromRecurrence: true, date: "2026-06-02", title: "Talk A", speaker: null, signupsOpen: true, backups: [] },
      { id: "slot-b", recurrenceId: "weekly-talks", generatedFromRecurrence: true, date: "2026-06-09", title: "Talk B", speaker: null, signupsOpen: true, backups: [] }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-a" });
  api.__root.querySelector("[data-push-week]").click();
  const store = api.__getStore();

  assert.ok(store.slots.some((slot) => slot.id === "slot-a" && slot.date === "2026-06-09"));
  assert.ok(store.slots.some((slot) => slot.id === "slot-b" && slot.date === "2026-06-16"));
  assert.ok(store.slots.some((slot) => slot.date === "2026-06-02" && slot.movedToDate === "2026-06-09"));
  assert.equal(store.slots.some((slot) => slot.date === "2026-06-09" && slot.movedToDate === "2026-06-16"), false);
  assert.match(api.__root.textContent, /Schedule moved forward one week/);
});

test("series edits keep shifted meetings and restore only selected gaps with their original links", () => {
  const api = loadDomApi();
  const id = "weekly";
  api.__setStore({
    recurrences: [{ id, name: "Club", frequency: "weekly", startDate: "2026-06-02", itemType: "meeting",
      active: true, title: "Club", useZoom: true, skippedDates: ["2026-06-02", "2026-06-09", "2026-06-16", "2026-06-23"] }],
    slots: [{ id: "occ-weekly-2026-06-02", recurrenceId: id, date: "2026-06-09", movedFromDate: "2026-06-02",
      generatedFromRecurrence: true, itemType: "meeting", signupsOpen: false }]
  });
  api.renderAdmin(api.__root, { year: 2026, month: 5, editRecurrenceId: id });
  const form = api.__root.querySelector("#recurrence-form");
  const gaps = [...form.querySelectorAll('[name="restoreShifted"]')];
  assert.deepEqual(gaps.map(input => input.value), ["2026-06-16", "2026-06-23"]);
  assert.ok(gaps.every(input => !input.checked));
  gaps[0].click();
  form.querySelector('[name="title"]').value = "Book club";
  form.dispatchEvent(new api.__window.Event("submit", { bubbles: true, cancelable: true }));
  const store = api.__getStore();
  api.ensureRecurringSlots(store, 2026, 5);
  for (const [date, old] of [["2026-06-09", "2026-06-02"], ["2026-06-16", "2026-06-09"]]) {
    const rows = store.slots.filter(slot => slot.recurrenceId === id && slot.date === date);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "Book club");
    assert.equal(rows[0].id, "occ-weekly-" + old);
    assert.equal(rows[0].movedFromDate, old);
    assert.ok(rows[0].useZoom);
  }
  assert.ok(!store.slots.some(slot => slot.recurrenceId === id && slot.date === "2026-06-23"));
  api.__window.close();
});

test("admin push-forward confirmation moves a recurring group when people are signed up", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true }
    ],
    slots: [
      {
        id: "slot-a",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        date: "2026-06-02",
        title: "Talk A",
        speaker: api.makeVolunteer("Mary Speaker", "", "", "2026-01-01T00:00:00.000Z", "mary@example.com"),
        backups: []
      },
      { id: "slot-b", recurrenceId: "weekly-talks", generatedFromRecurrence: true, date: "2026-06-09", title: "Talk B", speaker: null, signupsOpen: true, backups: [] }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-a" });
  api.__root.querySelector("[data-push-week]").click();
  assert.match(api.__root.textContent, /Cancel And Push Forward/);
  assert.match(api.__root.textContent, /Mary S\./);

  api.__root.querySelector("[data-confirm-admin-action]").click();
  const store = api.__getStore();
  const movedSlot = store.slots.find((slot) => slot.id === "slot-a");

  assert.equal(movedSlot.date, "2026-06-09");
  assert.equal(movedSlot.notifications.length, 0);
  assert.match(api.__root.textContent, /Schedule moved forward one week/);
});

test("regular meetings preserve blank descriptions", () => {
  const api = loadApi();
  const meetingSlot = api.normalizeSlot({
    id: "meeting-a",
    itemType: "meeting",
    signupsOpen: true,
    date: "2026-06-02",
    title: "Regular meeting",
    description: ""
  });
  const meetingRecurrence = api.normalizeRecurrence({
    id: "monthly-meeting",
    itemType: "meeting",
    frequency: "monthly",
    startDate: "2026-06-16",
    title: "Monthly meeting",
    description: ""
  });

  assert.equal(meetingSlot.description, "");
  assert.equal(meetingRecurrence.description, "");
});

test("promoteBackupToSpeaker moves one backup into the speaker slot", () => {
  const api = loadApi();
  const backup = api.makeVolunteer("Jordan Lee", "https://example.com/talk", "Backup notes", "2026-01-03T00:00:00.000Z", "jordan@example.com");
  const slot = api.normalizeSlot({
    id: "slot-a",
    date: "2026-06-02",
    speaker: null, signupsOpen: true,
    backups: [backup, api.makeVolunteer("Maya Chen", "", "", "2026-01-04T00:00:00.000Z", "maya@example.com")],
    attendees: [api.makeVolunteer("Jordan Lee", "", "", "2026-01-02T00:00:00.000Z", "jordan@example.com")]
  });

  api.promoteBackupToSpeaker(slot, backup);

  assert.equal(slot.speaker.name, "Jordan Lee");
  assert.equal(slot.speaker.email, "jordan@example.com");
  assert.deepEqual(Array.from(slot.backups.map((item) => item.name)), ["Maya Chen"]);
  assert.deepEqual(slot.attendees, []);
});

test("recurring push forward removes default duplicate slot and queues one consolidated notice per person", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true }
    ],
    slots: [
      {
        id: "slot-a",
        recurrenceId: "weekly-talks",
        date: "2026-06-02",
        title: "Talk A",
        description: "Assigned talk",
        speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
        backups: [],
        notifications: []
      },
      {
        id: "slot-b",
        recurrenceId: "weekly-talks",
        date: "2026-06-09",
        title: "Sangha Meeting",
        description: "Each 90 minute gathering is divided into 30 minute segments:\n\u25cf Group meditation with instruction for newcomers\n\u25cf Recorded Dharma talk from a teacher presented by one of the members\n\u25cf Open discussion about the teachings and meditation practice",
        speaker: null, signupsOpen: true,
        backups: [],
        notifications: []
      }
    ],
    history: []
  });

  const notices = api.queuePushForwardNotifications(store, "2026-06-02", "weekly-talks", "slot-a");

  assert.equal(notices.length, 1);
  assert.equal(notices[0].toEmail, "avery@example.com");
  assert.equal(store.slots.filter((slot) => slot.date === "2026-06-09" && !slot.movedToDate).length, 1);
  assert.ok(store.slots.some((slot) => slot.id === "slot-a" && slot.date === "2026-06-09" && slot.movedFromDate === "2026-06-02"));
  assert.ok(store.slots.some((slot) => slot.date === "2026-06-02" && slot.movedToDate === "2026-06-09" && slot.canceled));
  assert.equal(store.slots.some((slot) => slot.date === "2026-06-09" && slot.movedToDate === "2026-06-16"), false);
});

test("one-time items cannot be pushed forward as a series", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    slots: [
      {
        id: "slot-a",
        date: "2026-06-02",
        title: "One-time talk",
        description: "Assigned talk",
        speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
        backups: [],
        notifications: []
      }
    ],
    history: []
  });

  const notices = api.queuePushForwardNotifications(store, "2026-06-02", "", "slot-a");

  assert.equal(notices.length, 0);
  assert.equal(store.slots[0].date, "2026-06-02");
  assert.equal(store.slots[0].notifications.length, 0);
});

test("push forward can move a recurring group without queuing email notices", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true }
    ],
    slots: [
      {
        id: "slot-a",
        recurrenceId: "weekly-talks",
        date: "2026-06-02",
        title: "Talk A",
        description: "Assigned talk",
        speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
        backups: [],
        notifications: []
      }
    ],
    history: []
  });

  const notices = api.queuePushForwardNotifications(store, "2026-06-02", "weekly-talks", "slot-a", false);

  assert.equal(notices.length, 0);
  assert.ok(store.slots.some((slot) => slot.id === "slot-a" && slot.date === "2026-06-09"));
  assert.ok(store.slots.some((slot) => slot.date === "2026-06-02" && slot.movedToDate === "2026-06-09"));
  assert.equal(store.slots.reduce((count, slot) => count + slot.notifications.length, 0), 0);
});

test("scheduleReminders does not duplicate already scheduled reminder options", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({ id: "slot-a", date: "2026-06-02", reminders: [] });

  const first = api.scheduleReminders(slot, ["one-week", "one-day"]);
  const second = api.scheduleReminders(slot, ["one-week", "morning-of"]);

  assert.equal(first.length, 2);
  assert.equal(second.length, 1);
  assert.deepEqual(Array.from(slot.reminders.map((reminder) => reminder.optionId)), ["one-week", "one-day", "morning-of"]);
});

test("icsForSlot exports a calendar event with time and signup link", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "slot-a",
    date: "2026-06-02",
    startTime: "19:00",
    endTime: "20:30",
    title: "Metta in daily life",
    description: "A short recorded talk."
  });

  const ics = api.icsForSlot(slot);

  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /DTSTART:20260602T190000/);
  assert.match(ics, /DTEND:20260602T203000/);
  assert.match(ics, /SUMMARY:Metta in daily life/);
  assert.match(ics, /LOCATION:Unity of Eau Claire\\n1808 Folsom Street\\nEau Claire\\, WI 54703/);
  assert.match(ics, /calendar-item\/\?slot=slot-a/);
});

test("upcomingCalendarEmailText omits time and backup count", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    slots: [
      {
        id: "slot-open",
        date: "2026-06-02",
        title: "Third Hindrance: Sloth & Torpor",
        description: "Talk slot",
        speaker: null, signupsOpen: true,
        backups: []
      },
      {
        id: "slot-assigned",
        date: "2026-06-09",
        title: "Fourth Hindrance: Restlessness",
        description: "Talk slot",
        speaker: api.makeVolunteer("Chris Morgan", "", "", "2026-01-01T00:00:00.000Z", "chris@example.com"),
        backups: [api.makeVolunteer("Jordan Lee", "", "", "2026-01-02T00:00:00.000Z", "jordan@example.com")]
      }
    ]
  });

  const text = api.upcomingCalendarEmailText(store);

  assert.match(text, /Jun 2: Third Hindrance: Sloth & Torpor \(.*slot=slot-open.*\): volunteer to bring talk \(/);
  assert.match(text, /Jun 9: Fourth Hindrance: Restlessness \(.*slot=slot-assigned.*\): Chris M\./);
  assert.doesNotMatch(text, /volunteer as backup/);
  assert.doesNotMatch(text, /7:00 PM/);
  assert.doesNotMatch(text, /backup[s]? \|/);
});

test("upcomingCalendarEmailHtml styles names orange and links blue", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    slots: [
      {
        id: "slot-open",
        date: "2026-06-02",
        title: "Third Hindrance: Sloth & Torpor",
        description: "Talk slot",
        speaker: null, signupsOpen: true,
        backups: []
      },
      {
        id: "slot-assigned",
        date: "2026-06-09",
        title: "Fourth Hindrance: Restlessness",
        description: "Talk slot",
        speaker: api.makeVolunteer("Chris Morgan", "", "", "2026-01-01T00:00:00.000Z", "chris@example.com"),
        backups: []
      }
    ]
  });

  const html = api.upcomingCalendarEmailHtml(store);

  assert.match(html, /<a href="[^"]*slot=slot-open" style="color:inherit;text-decoration:none;">Third Hindrance: Sloth &amp; Torpor<\/a>/);
  assert.match(html, /<a href="[^"]*slot=slot-assigned" style="color:inherit;text-decoration:none;">Fourth Hindrance: Restlessness<\/a>/);
  assert.match(html, /<a href="[^"]*slot=slot-open" style="color:#2563eb;text-decoration:underline;">volunteer to bring talk<\/a>/);
  assert.doesNotMatch(html, /volunteer as backup/);
  assert.match(html, /<span style="color:#c76a00;font-weight:700;">Chris M\.<\/span>/);
});

test("upcoming calendar email includes next Tuesday details and the editable footer", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    settings: {
      emailFooter: "Visit our website for updates.\nWith appreciation,"
    },
    recurrences: [],
    slots: [{
      id: "tuesday-july-21",
      date: "2026-07-21",
      startTime: "19:00",
      endTime: "20:30",
      title: "Sangha Meeting",
      location: "Unity of Eau Claire\n1808 Folsom Street\nEau Claire, WI 54703",
      usePhysicalLocation: true,
      speaker: null, signupsOpen: true,
      backups: []
    }]
  });

  const text = api.upcomingCalendarEmailText(store);
  const html = api.upcomingCalendarEmailHtml(store);

  assert.match(text, /We will meet at 7PM on Tuesday, July 21, at Unity of Eau Claire, 1808 Folsom Street, Eau Claire, WI 54703\. All are welcome\./);
  assert.match(text, /Visit our website for updates\.\nWith appreciation,$/);
  assert.match(html, /We will meet at 7PM on Tuesday, July 21, at Unity of Eau Claire, 1808 Folsom Street, Eau Claire, WI 54703\. All are welcome\./);
  assert.match(html, /Visit our website for updates\.<br>With appreciation,/);
});

test("calendar settings update future default locations only", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    settings: { defaultLocation: "Old default" },
    recurrences: [
      { id: "default-rule", name: "Default Rule", startDate: "2026-06-02", useDefaultLocation: true, location: "Old default" },
      { id: "custom-rule", name: "Custom Rule", startDate: "2026-06-03", useDefaultLocation: false, location: "Custom place" }
    ],
    slots: [
      { id: "past-default", date: "2026-01-06", useDefaultLocation: true, location: "Old default", speaker: null, signupsOpen: true, backups: [] },
      { id: "future-default", date: "2026-06-02", useDefaultLocation: true, location: "Old default", speaker: null, signupsOpen: true, backups: [] },
      { id: "future-custom", date: "2026-06-09", useDefaultLocation: false, location: "Custom place", speaker: null, signupsOpen: true, backups: [] }
    ]
  });

  api.applyCalendarSettingsUpdate(store, { defaultLocation: "New default", zoomLink: "https://zoom.example/j/123" });

  assert.equal(store.settings.defaultLocation, "New default");
  assert.equal(store.recurrences.find((rule) => rule.id === "default-rule").location, "New default");
  assert.equal(store.recurrences.find((rule) => rule.id === "custom-rule").location, "Custom place");
  assert.equal(store.slots.find((slot) => slot.id === "past-default").location, "Old default");
  assert.equal(store.slots.find((slot) => slot.id === "future-default").location, "New default");
  assert.equal(store.slots.find((slot) => slot.id === "future-custom").location, "Custom place");
});

test("calendar settings drop retired signup windows and items default to closed", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    settings: { defaultLocation: "Old default", signupWindowMonths: 1 },
    slots: []
  });

  assert.equal(store.settings.signupWindowWeeks, undefined);
  assert.equal(store.settings.signupWindowMonths, undefined);
  assert.equal(api.normalizeSlot({ date: "2026-06-02" }).signupsOpen, false);
});

test("closed item disables online signup forms while retaining admin assignment", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const slot = api.normalizeSlot({
    id: "closed-online-signups",
    date: "2099-08-04",
    title: "Future talk",
    speaker: null, signupsOpen: false,
    backups: []
  });

  const html = api.renderPrimaryPanel(slot);
  assert.match(html, /Volunteer Signups Closed/);
  assert.match(html, /calendar administrator can still assign a volunteer directly/i);
  assert.doesNotMatch(html, /id="talk-primary-form"/);

  api.assignPersonToSlot(slot, "speaker", "Direct Assignment", "");
  assert.equal(slot.speaker.name, "Direct Assignment");
});

test("calendar settings hide the attending block by default and can re-enable it", () => {
  const api = loadApi();
  const store = api.normalizeStore({ settings: {}, slots: [] });

  assert.equal(store.settings.hideAttendingBlock, true);

  api.applyCalendarSettingsUpdate(store, { hideAttendingBlock: false });

  assert.equal(store.settings.hideAttendingBlock, false);
});

test("default local calendar starts clean with the weekly Sangha meeting recurrence", () => {
  const api = loadApi();
  const store = api.defaultCalendarStore();

  assert.equal(store.slots.length, 0);
  assert.equal(store.history.length, 0);
  assert.equal(store.recurrences.length, 1);
  assert.equal(store.recurrences[0].itemType, "talk");
  assert.equal(store.recurrences[0].frequency, "weekly");
  assert.equal(store.recurrences[0].startDate, "2026-07-21");
  assert.equal(store.recurrences[0].startTime, "19:00");
  assert.equal(store.recurrences[0].endTime, "20:30");
  assert.equal(store.settings.signupWindowWeeks, undefined);
});

test("calendar supports physical only zoom only and hybrid items", () => {
  const api = loadApi();
  const settings = { zoomLink: "https://zoom.example/j/123" };
  const physicalOnly = api.normalizeSlot({ id: "physical", date: "2026-06-02", usePhysicalLocation: true, useZoom: false, location: "Unity", speaker: null, signupsOpen: true, backups: [] });
  const zoomOnly = api.normalizeSlot({ id: "zoom", date: "2026-06-03", usePhysicalLocation: false, useZoom: true, location: "", speaker: null, signupsOpen: true, backups: [] });
  const hybrid = api.normalizeSlot({ id: "hybrid", date: "2026-06-04", usePhysicalLocation: true, useZoom: true, location: "Unity", speaker: null, signupsOpen: true, backups: [] });

  assert.equal(api.zoomLinkForSlot(physicalOnly, settings), "");
  assert.equal(api.zoomLinkForSlot(zoomOnly, settings), "https://zoom.example/j/123");
  assert.equal(api.zoomLinkForSlot(hybrid, settings), "https://zoom.example/j/123");
  assert.doesNotMatch(api.icsForSlot(zoomOnly, settings), /LOCATION:/);
  assert.match(api.icsForSlot(hybrid, settings), /LOCATION:Unity/);
});

test("upcomingCalendarEmailText adds Zoom link when enabled", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    settings: { zoomLink: "https://zoom.example/j/123" },
    slots: [
      {
        id: "slot-open",
        date: "2026-06-02",
        title: "Hybrid talk",
        useZoom: true,
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  });

  const text = api.upcomingCalendarEmailText(store);

  assert.match(text, /\(Zoom link: https:\/\/zoom.example\/j\/123\): volunteer to bring talk/);
});

test("open volunteer panels require a logged in user", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "slot-open",
    date: "2026-06-02",
    title: "Open talk offering",
    speaker: null, signupsOpen: true,
    backups: []
  });

  const html = api.renderPrimaryPanel(slot);

  assert.match(html, /Sign In Required/);
  assert.doesNotMatch(html, /Sign Up To Bring Talk/);
  assert.doesNotMatch(html, /Talk Already Claimed/);
});

test("closed volunteer panels do not promise an automatic opening date", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const slot = api.normalizeSlot({
    id: "slot-future",
    date: "2099-08-04",
    title: "Future talk",
    speaker: null, signupsOpen: false,
    backups: []
  });

  const html = api.renderPrimaryPanel(slot, {  });

  assert.match(html, /Volunteer Signups Closed/);
  assert.doesNotMatch(html, /weeks before|Will Open For Volunteers/);
  assert.doesNotMatch(html, /id="talk-primary-form"/);
  assert.doesNotMatch(html, /Sign Up To Bring Talk/);
});

test("open volunteer panel uses current volunteer wording", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const slot = api.normalizeSlot({
    id: "slot-open",
    date: "2026-06-02",
    title: "Fourth Hindrance: Restlessness & Worry",
    speaker: null, signupsOpen: true,
    backups: []
  });

  const html = api.renderPrimaryPanel(slot, {  });

  assert.match(html, />Volunteer<\/h3>/);
  assert.match(html, /30 minute recorded Dharma talk on <span class="font-bold text-sangha-navy">Fourth Hindrance: Restlessness &amp; Worry<\/span>/);
  assert.match(html, />Volunteer<\/button>/);
  assert.doesNotMatch(html, /Bring The Talk/);
  assert.doesNotMatch(html, /Sign Up To Bring Talk/);
});

test("assigned talk panel uses volunteer info wording", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "slot-assigned",
    date: "2026-06-02",
    title: "Assigned talk",
    speaker: api.makeVolunteer("Mary", "", "", "2026-01-01T00:00:00.000Z", ""),
    backups: []
  });

  const html = api.renderPrimaryPanel(slot, {  });

  assert.match(html, /Volunteer Info/);
  assert.doesNotMatch(html, /Talk Already Claimed/);
});

test("open signup forms do not show reminder preferences before signup", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const talkSlot = api.normalizeSlot({
    id: "slot-open",
    date: "2026-06-02",
    title: "Open talk offering",
    speaker: null, signupsOpen: true,
    backups: []
  });
  const meetingSlot = api.normalizeSlot({
    id: "meeting-open",
    itemType: "meeting",
    signupsOpen: true,
    date: "2026-06-02",
    title: "Regular meeting",
    attendees: []
  });

  assert.doesNotMatch(api.renderPrimaryPanel(talkSlot, {  }), /Email Reminder Preferences/);
  assert.doesNotMatch(api.renderBackupPanel(talkSlot, "", {  }), /Email Reminder Preferences/);
  assert.doesNotMatch(api.renderTalkAttendancePanel(talkSlot, null, {  }), /Email Reminder Preferences/);
  assert.doesNotMatch(api.renderAttendancePanel(meetingSlot, null, {  }), /Email Reminder Preferences/);
});

test("speaker panel lets the current speaker update talk details", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const slot = api.normalizeSlot({
    id: "slot-speaker",
    date: "2026-06-02",
    speaker: api.makeVolunteer("Current Member", "https://example.com/talk", "Existing notes", "2026-01-01T00:00:00.000Z", "current.member@example.com"),
    backups: []
  });

  const html = api.renderPrimaryPanel(slot);

  assert.match(html, /id="talk-speaker-details-form"/);
  assert.match(html, /value="https:\/\/example.com\/talk"/);
  assert.match(html, /Existing notes/);
  assert.match(html, /Update Talk Details/);
});

test("speaker panel shows a confirmation with reminders and calendar export", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const speaker = api.makeVolunteer("Current Member", "https://example.com/talk", "Existing notes", "2026-01-01T00:00:00.000Z", "current.member@example.com");
  speaker.reminders = ["one-week", "morning-of"];
  const slot = api.normalizeSlot({
    id: "slot-speaker-confirmed",
    date: "2026-06-02",
    startTime: "19:00",
    endTime: "20:30",
    speaker,
    backups: []
  });

  const html = api.renderPrimaryPanel(slot);

  assert.match(html, /Confirmed/);
  assert.match(html, /You are signed up to bring this talk/);
  assert.doesNotMatch(html, /One week before, Morning of/);
  assert.doesNotMatch(html, /Email Reminder Preferences/);
  assert.doesNotMatch(html, /Morning of the talk/);
  assert.doesNotMatch(html, /Email me before the meeting/);
  assert.doesNotMatch(html, /Add To Calendar/);
  assert.doesNotMatch(html, /download="calendar-2026-06-02\.ics"/);
});

test("backup panel lets the current backup update backup details", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const slot = api.normalizeSlot({
    id: "slot-backup",
    date: "2026-06-02",
    speaker: null, signupsOpen: true,
    backups: [
      api.makeVolunteer("Current Member", "https://example.com/backup", "Backup notes", "2026-01-01T00:00:00.000Z", "current.member@example.com")
    ]
  });

  const html = api.renderBackupPanel(slot, "");

  assert.match(html, /id="talk-backup-details-form"/);
  assert.match(html, /value="https:\/\/example.com\/backup"/);
  assert.match(html, /Backup notes/);
  assert.match(html, /Update Backup Details/);
  assert.match(html, /Cancel As Backup/);
  assert.doesNotMatch(html, /id="talk-backup-form"/);
});

test("backup panel shows a confirmation with update and cancel controls", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const backup = api.makeVolunteer("Current Member", "", "", "2026-01-01T00:00:00.000Z", "current.member@example.com");
  backup.reminders = ["one-day"];
  const slot = api.normalizeSlot({
    id: "slot-backup-confirmed",
    date: "2026-06-02",
    speaker: null, signupsOpen: true,
    backups: [backup]
  });

  const html = api.renderBackupPanel(slot, "");

  assert.match(html, /You are signed up as a backup/);
  assert.doesNotMatch(html, /One day before/);
  assert.doesNotMatch(html, /Email Reminder Preferences/);
  assert.doesNotMatch(html, /Three days before/);
  assert.match(html, /Update Backup Details/);
  assert.match(html, /Cancel As Backup/);
  assert.doesNotMatch(html, /Add To Calendar/);
});

test("cancelCurrentBackupSignup removes only the logged-in backup", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  const slot = api.normalizeSlot({
    id: "slot-backup",
    date: "2026-06-02",
    speaker: null, signupsOpen: true,
    backups: [
      api.makeVolunteer("Current Member", "", "", "2026-01-01T00:00:00.000Z", "current.member@example.com"),
      api.makeVolunteer("Other Member", "", "", "2026-01-02T00:00:00.000Z", "other@example.com")
    ]
  });

  const canceled = api.cancelCurrentBackupSignup(slot);

  assert.equal(canceled.name, "Current Member");
  assert.deepEqual(Array.from(slot.backups.map((backup) => backup.name)), ["Other Member"]);
});

test("cancelCalendarItem marks the item canceled and queues signed-up notices once", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "meeting-cancel",
    itemType: "meeting",
    date: "2026-06-02",
    attendees: [
      api.makeVolunteer("Current Member", "", "", "2026-01-01T00:00:00.000Z", "current.member@example.com")
    ],
    notifications: []
  });

  assert.equal(api.cancelCalendarItem(slot), true);
  assert.equal(slot.canceled, true);
  assert.equal(slot.notifications.length, 1);
  assert.equal(api.cancelCalendarItem(slot), false);
  assert.equal(slot.notifications.length, 1);
});

test("regular meeting attendance requires a logged in user", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "meeting-a",
    itemType: "meeting",
    date: "2026-06-02",
    title: "Regular meeting",
    signupsOpen: true,
    attendees: []
  });

  const html = api.renderAttendancePanel(slot, null);

  assert.match(html, /Sign In Required/);
  assert.doesNotMatch(html, /I&rsquo;m Attending/);
});

test("closed meeting attendance does not offer a signup form", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const slot = api.normalizeSlot({
    id: "meeting-future",
    itemType: "meeting",
    date: "2099-08-04",
    title: "Future meeting",
    attendees: []
  });

  slot.signupsOpen = false;
  const html = api.renderAttendancePanel(slot, null, {});

  assert.match(html, /Attendance Signups Closed/);
  assert.match(html, /Online signups are closed for this item/);
  assert.doesNotMatch(html, /id="meeting-attendance-form"/);
  assert.doesNotMatch(html, /I&rsquo;m Attending/);
});

test("regular meeting attendance form uses click to attend label", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const slot = api.normalizeSlot({
    id: "meeting-open",
    itemType: "meeting",
    date: "2026-06-03",
    title: "Regular meeting",
    signupsOpen: true,
    attendees: []
  });

  const html = api.renderAttendancePanel(slot, null);

  assert.match(html, /Click To Attend/);
  assert.doesNotMatch(html, /I&rsquo;m Attending/);
});

test("regular meeting attendance panel confirms and allows reminder updates", () => {
  const api = loadApi();
  api.__storage.set("ecbs-calendar-current-user-name", "Current Member");
  api.__storage.set("ecbs-calendar-current-user-email", "current.member@example.com");
  const attendee = api.makeVolunteer("Current Member", "", "", "2026-01-01T00:00:00.000Z", "current.member@example.com");
  attendee.reminders = ["one-day"];
  const slot = api.normalizeSlot({
    id: "meeting-confirmed",
    itemType: "meeting",
    date: "2026-06-03",
    title: "Regular meeting",
    attendees: [attendee]
  });

  const html = api.renderAttendancePanel(slot, attendee);

  assert.match(html, /You are signed up to attend/);
  assert.doesNotMatch(html, /One day before/);
  assert.doesNotMatch(html, /Email Reminder Preferences/);
  assert.doesNotMatch(html, /You are listed as planning to attend this meeting/);
  assert.match(html, /Cancel Attendance/);
});

test("regular meeting detail places reminder preferences beside add to calendar", () => {
  const api = loadDomApi();
  api.__window.localStorage.setItem("ecbs-calendar-current-user-name", "Current Member");
  api.__window.localStorage.setItem("ecbs-calendar-current-user-email", "current.member@example.com");
  const attendee = api.makeVolunteer("Current Member", "", "", "2026-01-01T00:00:00.000Z", "current.member@example.com");
  attendee.reminders = ["one-day"];
  api.__setStore({
    slots: [
      {
        id: "meeting-confirmed",
        itemType: "meeting",
        date: "2026-06-03",
        title: "Regular meeting",
        attendees: [attendee]
      }
    ]
  });
  api.__window.history.replaceState({}, "", "/ec-buddhist-sangha/calendar-item/?slot=meeting-confirmed");

  api.renderSchedule(api.__root);

  assert.ok(api.__root.querySelector("article #personal-reminder-form"));
  assert.match(api.__root.querySelector("article").textContent, /Add To Calendar/);
  assert.match(api.__root.querySelector("article").textContent, /Email Reminder Preferences/);
  assert.doesNotMatch(api.__root.textContent, /You are listed as planning to attend this meeting/);
});

test("admin can assign people by name with optional email", () => {
  const api = loadApi();
  const talkSlot = api.normalizeSlot({
    id: "talk-a",
    date: "2026-06-02",
    speaker: null, signupsOpen: true,
    backups: [api.makeVolunteer("Jordan Lee", "", "", "2026-01-01T00:00:00.000Z", "jordan@example.com")]
  });
  const meetingSlot = api.normalizeSlot({
    id: "meeting-a",
    itemType: "meeting",
    date: "2026-06-03",
    attendees: []
  });

  api.assignPersonToSlot(talkSlot, "speaker", "Jordan Lee", "");
  api.assignPersonToSlot(talkSlot, "backup", "Avery Morgan", "avery@example.com");
  api.assignPersonToSlot(talkSlot, "backup", "Bob", "");
  api.assignPersonToSlot(meetingSlot, "attendee", "Chris", "");

  assert.equal(talkSlot.speaker.name, "Jordan Lee");
  assert.equal(talkSlot.speaker.email, "");
  assert.deepEqual(Array.from(talkSlot.backups.map((backup) => backup.name)), ["Avery Morgan", "Bob"]);
  assert.equal(talkSlot.backups[0].email, "avery@example.com");
  assert.equal(talkSlot.backups[1].email, "");
  assert.equal(meetingSlot.attendees[0].name, "Chris");
  assert.equal(meetingSlot.attendees[0].email, "");
});

test("speaker and backup signup remove duplicate direct attendance", () => {
  const api = loadApi();
  const slot = api.normalizeSlot({
    id: "slot-role",
    date: "2026-06-02",
    speaker: null, signupsOpen: true,
    backups: [],
    attendees: [
      api.makeVolunteer("Current Member", "", "", "2026-01-01T00:00:00.000Z", "current.member@example.com"),
      api.makeVolunteer("Other Member", "", "", "2026-01-01T00:00:00.000Z", "other@example.com")
    ]
  });

  api.assignPersonToSlot(slot, "backup", "Current Member", "current.member@example.com");

  assert.deepEqual(Array.from(slot.attendees.map((attendee) => attendee.name)), ["Other Member"]);
  assert.equal(slot.backups[0].name, "Current Member");

  api.assignPersonToSlot(slot, "speaker", "Other Member", "other@example.com");

  assert.deepEqual(Array.from(slot.attendees.map((attendee) => attendee.name)), []);
  assert.equal(slot.speaker.name, "Other Member");
});

test("calendar history keeps only the last 30 days", () => {
  const api = loadApi();
  const recent = new FixedDate();
  const old = new FixedDate();
  old.setDate(old.getDate() - 31);

  const store = api.normalizeStore({
    slots: [],
    recurrences: [],
    history: [
      { id: "old", at: old.toISOString(), action: "Old", summary: "Old history." },
      { id: "recent", at: recent.toISOString(), action: "Recent", summary: "Recent history." }
    ]
  });

  assert.deepEqual(Array.from(store.history.map((entry) => entry.id)), ["recent"]);
});

test("ensureRecurringSlots generates weekly and monthly start-date recurrence items", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    slots: [],
    recurrences: [
      {
        id: "weekly-tuesday",
        name: "Weekly Sangha Meeting",
        itemType: "talk",
        frequency: "weekly",
        startDate: "2026-06-02",
        title: "Tuesday talk",
        description: "Talk",
        active: true
      },
      {
        id: "monthly-sixteenth",
        name: "Monthly Meeting",
        itemType: "meeting",
        frequency: "monthly",
        monthlyMode: "month-day",
        startDate: "2026-06-16",
        title: "Council meeting",
        description: "",
        active: true
      }
    ]
  });

  api.ensureRecurringSlots(store, 2026, 5);

  assert.ok(store.slots.some((slot) => slot.recurrenceId === "weekly-tuesday" && slot.date === "2026-06-02"));
  assert.ok(store.slots.some((slot) => slot.recurrenceId === "monthly-sixteenth" && slot.date === "2026-06-16" && slot.itemType === "meeting"));
});

test("monthly recurrences can repeat by nth weekday or day of month", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    slots: [],
    recurrences: [
      {
        id: "third-tuesday",
        name: "Third Tuesday",
        itemType: "talk",
        frequency: "monthly",
        startDate: "2026-06-16",
        title: "Third Tuesday talk",
        description: "",
        active: true
      },
      {
        id: "sixteenth",
        name: "Sixteenth",
        itemType: "meeting",
        frequency: "monthly",
        monthlyMode: "month-day",
        startDate: "2026-06-16",
        title: "Sixteenth meeting",
        description: "",
        active: true
      }
    ]
  });

  api.ensureRecurringSlots(store, 2026, 6);

  assert.ok(store.slots.some((slot) => slot.recurrenceId === "third-tuesday" && slot.date === "2026-07-21"));
  assert.equal(store.slots.some((slot) => slot.recurrenceId === "third-tuesday" && slot.date === "2026-07-16"), false);
  assert.ok(store.slots.some((slot) => slot.recurrenceId === "sixteenth" && slot.date === "2026-07-16"));
});

test("normalizeRecurrence emits the current start-date rule shape", () => {
  const api = loadApi();
  const recurrence = api.normalizeRecurrence({
    id: "monthly",
    name: "Monthly Practice",
    itemType: "meeting",
    frequency: "monthly",
    startDate: "2026-06-16",
    startTime: "18:00",
    endTime: "19:00",
    title: "Practice meeting",
    description: "",
    active: true,
    skippedDates: []
  });

  assert.equal(recurrence.frequency, "monthly");
  assert.equal(recurrence.startDate, "2026-06-16");
  assert.equal(recurrence.itemType, "meeting");
  assert.deepEqual(Object.keys(recurrence), [
    "id",
    "name",
    "itemType",
    "frequency",
    "monthlyMode",
    "interval",
    "startDate",
    "startTime",
    "endTime",
    "title",
    "description",
    "usePhysicalLocation",
    "useDefaultLocation",
    "location",
    "useZoom",
    "active",
    "skippedDates",
    "createdAt",
    "updatedAt"
  ]);
});

test("individual recurring occurrence edits are tracked as overrides", () => {
  const api = loadApi();
  const recurrence = api.normalizeRecurrence({
    id: "weekly-talks",
    name: "Weekly Talks",
    frequency: "weekly",
    startDate: "2026-06-02",
    itemType: "talk",
    title: "Series title",
    description: "Series description",
    location: "Series location",
    active: true
  });
  const slot = api.normalizeSlot({
    id: "occurrence-a",
    recurrenceId: "weekly-talks",
    generatedFromRecurrence: true,
    date: "2026-06-02",
    title: "Custom title",
    description: "Custom description",
    location: "Series location",
    speaker: null, signupsOpen: true,
    backups: []
  });

  api.updateOccurrenceOverrides(slot, recurrence);

  assert.deepEqual(Array.from(slot.occurrenceOverrides), ["title", "description"]);
});

test("recurrence edits preserve past generated meetings", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-01-06", itemType: "talk", active: true }
    ],
    slots: [
      { id: "past-empty", recurrenceId: "weekly-talks", generatedFromRecurrence: true, date: "2026-01-06", title: "Past generated", speaker: null, signupsOpen: true, backups: [] },
      { id: "future-empty", recurrenceId: "weekly-talks", generatedFromRecurrence: true, date: "2026-06-02", title: "Future generated", speaker: null, signupsOpen: false, backups: [] },
      {
        id: "future-signed",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        date: "2026-06-09",
        title: "Future signed",
        speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
        backups: []
      },
      {
        id: "future-custom",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        occurrenceOverrides: ["title", "description"],
        date: "2026-06-16",
        title: "Custom occurrence title",
        description: "Custom occurrence description.",
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  });
  const editedRecurrence = api.normalizeRecurrence({
    id: "weekly-talks",
    name: "Weekly Talks",
    frequency: "weekly",
    startDate: "2026-06-03",
    itemType: "talk",
    active: true
  });

  api.updateEmptyGeneratedSlotsForRecurrence(store, editedRecurrence);

  assert.ok(store.slots.some((slot) => slot.id === "past-empty"));
  assert.equal(store.slots.some((slot) => slot.id === "future-empty"), false);
  assert.ok(store.slots.some((slot) => slot.id === "future-signed"));
  assert.ok(store.slots.some((slot) => slot.id === "future-custom" && slot.recurrenceId === "weekly-talks"));
});

test("recurrence date edits move future generated occurrences without duplicating the old pattern", () => {
  const api = loadApi();
  const previousRecurrence = api.normalizeRecurrence({
    id: "weekly-talks",
    name: "Weekly Talks",
    frequency: "weekly",
    startDate: "2026-05-26",
    itemType: "talk",
    title: "Open talk offering",
    description: "Old description",
    active: true
  });
  const editedRecurrence = api.normalizeRecurrence({
    id: "weekly-talks",
    name: "Weekly Talks",
    frequency: "weekly",
    startDate: "2026-05-27",
    itemType: "talk",
    title: "Open talk offering",
    description: "Updated description",
    active: true
  });
  const store = api.normalizeStore({
    recurrences: [previousRecurrence],
    slots: [
      { id: "future-empty", recurrenceId: "weekly-talks", generatedFromRecurrence: true, date: "2026-06-02", title: "Open talk offering", description: "Old description", speaker: null, signupsOpen: false, backups: [] },
      {
        id: "future-signed",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        date: "2026-06-09",
        title: "Open talk offering",
        description: "Old description",
        speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
        backups: []
      },
      {
        id: "future-custom",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        occurrenceOverrides: ["title"],
        date: "2026-06-16",
        title: "Custom talk title",
        description: "Old description",
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  });

  api.applyRecurrenceEditToGeneratedSlots(store, previousRecurrence, editedRecurrence);
  store.recurrences[0] = editedRecurrence;
  api.ensureRecurringSlots(store, 2026, 5);

  assert.equal(store.slots.some((slot) => slot.id === "future-empty"), false);
  assert.ok(store.slots.some((slot) => slot.id === "future-signed" && slot.date === "2026-06-10" && slot.speaker && slot.speaker.name === "Avery Morgan"));
  assert.ok(store.slots.some((slot) => slot.id === "future-custom" && slot.date === "2026-06-17" && slot.title === "Custom talk title" && slot.description === "Updated description"));
  assert.equal(store.slots.filter((slot) => slot.recurrenceId === "weekly-talks" && slot.date === "2026-06-09").length, 0);
  assert.equal(store.slots.filter((slot) => slot.recurrenceId === "weekly-talks" && slot.date === "2026-06-10").length, 1);
});

test("deleted recurrences keep historical items as one-time records", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-01-06", itemType: "talk", active: true }
    ],
    slots: [
      { id: "past-empty", recurrenceId: "weekly-talks", generatedFromRecurrence: true, date: "2026-01-06", title: "Past generated", speaker: null, signupsOpen: true, backups: [] },
      {
        id: "future-signed",
        recurrenceId: "weekly-talks",
        generatedFromRecurrence: true,
        date: "2026-06-09",
        title: "Future signed",
        speaker: api.makeVolunteer("Avery Morgan", "", "", "2026-01-01T00:00:00.000Z", "avery@example.com"),
        backups: []
      }
    ]
  });

  api.detachSlotsFromRecurrence(store, "weekly-talks");

  assert.deepEqual(
    store.slots.map((slot) => ({ id: slot.id, recurrenceId: slot.recurrenceId, generatedFromRecurrence: slot.generatedFromRecurrence })),
    [
      { id: "past-empty", recurrenceId: "", generatedFromRecurrence: false },
      { id: "future-signed", recurrenceId: "", generatedFromRecurrence: false }
    ]
  );
  assert.deepEqual(store.slots.map((slot) => Array.from(slot.occurrenceOverrides)), [[], []]);
});

test("push forward only affects the selected recurring group", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    recurrences: [
      { id: "tuesday-talks", name: "Tuesday Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true },
      { id: "saturday-event", name: "Saturday Event", frequency: "weekly", startDate: "2026-06-06", itemType: "meeting", title: "Saturday sit", active: true }
    ],
    slots: [
      { id: "tue-1", recurrenceId: "tuesday-talks", generatedFromRecurrence: true, date: "2026-06-02", title: "Tuesday talk", description: "Talk", speaker: null, signupsOpen: true, backups: [] },
      { id: "tue-2", recurrenceId: "tuesday-talks", generatedFromRecurrence: true, date: "2026-06-09", title: "Tuesday talk", description: "Talk", speaker: null, signupsOpen: true, backups: [] },
      { id: "sat-1", recurrenceId: "saturday-event", generatedFromRecurrence: true, itemType: "meeting", date: "2026-06-06", title: "Saturday sit", description: "", attendees: [] }
    ]
  });

  api.queuePushForwardNotifications(store, "2026-06-02", "tuesday-talks", "tue-1");

  assert.ok(store.slots.some((slot) => slot.id === "tue-1" && slot.date === "2026-06-09"));
  assert.ok(store.slots.some((slot) => slot.id === "tue-2" && slot.date === "2026-06-16"));
  assert.ok(store.slots.some((slot) => slot.date === "2026-06-02" && slot.movedToDate === "2026-06-09"));
  assert.equal(store.slots.some((slot) => slot.date === "2026-06-09" && slot.movedToDate === "2026-06-16"), false);
  assert.ok(store.slots.some((slot) => slot.id === "sat-1" && slot.date === "2026-06-06"));
  const rule = store.recurrences.find((item) => item.id === "tuesday-talks");
  assert.ok(rule.skippedDates.includes("2026-06-02"));
  assert.ok(rule.skippedDates.includes("2026-06-09"));
});

test("talk admin modal collapses backup and attending sections by default", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [
      {
        id: "slot-admin",
        date: "2026-06-02",
        title: "Open talk",
        description: "Description",
        speaker: api.makeVolunteer("Current Member", "", "", "2026-01-01T00:00:00.000Z", "current.member@example.com"),
        backups: [api.makeVolunteer("Backup Member", "", "", "2026-01-01T00:00:00.000Z", "backup@example.com")],
        attendees: [api.makeVolunteer("Attendee Member", "", "", "2026-01-01T00:00:00.000Z", "attendee@example.com")]
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-admin" });

  const backupSection = api.__root.querySelector('details[data-admin-section="backups"]');
  const attendingSection = api.__root.querySelector('details[data-admin-section="attending"]');
  assert.ok(backupSection);
  assert.ok(attendingSection);
  assert.equal(backupSection.open, false);
  assert.equal(attendingSection.open, false);
  assert.match(api.__root.textContent, /Who Is Bringing The Talk/);
});

test("admin item editor collapses location and saves from the bottom", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [
      { id: "slot-admin", date: "2026-06-02", title: "Open talk", description: "Description", speaker: null, signupsOpen: true, backups: [] }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-admin" });

  const locationSection = api.__root.querySelector('details[data-admin-section="item-location"]');
  const dateTimeRow = api.__root.querySelector('[data-calendar-modal] [data-admin-date-time-row]');
  const form = api.__root.querySelector("#talk-slot-form");
  const saveButton = api.__root.querySelector('button[form="talk-slot-form"]');
  assert.ok(dateTimeRow);
  assert.equal(dateTimeRow.querySelectorAll('input[name="date"], input[name="startTime"], input[name="endTime"]').length, 3);
  assert.ok(locationSection);
  assert.equal(locationSection.open, false);
  assert.equal(form.querySelector('button[type="submit"]'), null);
  assert.equal(saveButton.textContent, "Save And Close");

  form.querySelector('[name="title"]').value = "Saved from bottom";
  saveButton.click();

  assert.equal(api.__getStore().slots.find((slot) => slot.id === "slot-admin").title, "Saved from bottom");
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
});

test("admin utility sections are collapsed by default", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "weekly-talks", name: "Weekly Talks", frequency: "weekly", startDate: "2026-06-02", itemType: "talk", active: true }
    ],
    history: [
      { id: "history-a", at: new Date().toISOString(), action: "Speaker signed up", summary: "Mary signed up for this talk." }
    ],
    slots: [
      {
        id: "slot-notice",
        date: "2026-06-02",
        title: "Notice talk",
        speaker: null, signupsOpen: true,
        backups: [],
        notifications: [
          { id: "notice-a", toName: "Backup Member", toEmail: "backup@example.com", subject: "Talk backup notice", link: "http://example.com/talk" }
        ]
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5 });

  const emailSection = api.__root.querySelector('details[data-admin-section="email-notices"]');
  const templatesSection = api.__root.querySelector('details[data-admin-section="email-templates"]');
  const historySection = api.__root.querySelector('details[data-admin-section="calendar-history"]');
  const allNodes = Array.from(api.__root.querySelectorAll("*"));
  assert.equal(emailSection, null);
  assert.ok(historySection);
  assert.ok(templatesSection);
  assert.equal(templatesSection.open, false);
  assert.match(templatesSection.textContent, /Talk Signup Confirmation/);
  assert.match(templatesSection.textContent, /Meeting Moved/);
  assert.equal(api.__root.querySelector('#calendar-settings-form [name="signupWindowWeeks"]'), null);
  assert.match(api.__root.querySelector('#calendar-settings-form').textContent, /Open \/ Closed button/);
  assert.equal(api.__root.querySelector('#calendar-settings-form [name="hideAttendingBlock"]').checked, true);
  assert.equal(api.__root.querySelector('details[data-admin-section="zoom-settings"]').open, false);
  assert.equal(api.__root.querySelector('details[data-admin-section="recurrence-form"]').open, false);
  assert.equal(historySection.open, false);

  api.renderAdmin(api.__root, { year: 2026, month: 5, editRecurrenceId: "weekly-talks" });

  assert.equal(api.__root.querySelector('details[data-admin-section="recurrence-form"]').open, true);
});

test("admin can save a common upcoming-email footer", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [],
    recurrences: [],
    history: [],
    settings: { emailFooter: "Old footer" }
  });

  api.renderAdmin(api.__root, { year: 2026, month: 6 });
  const form = api.__root.querySelector("[data-upcoming-email-footer-form]");
  assert.ok(form);
  assert.equal(form.querySelector('[name="emailFooter"]').value, "Old footer");

  form.querySelector('[name="emailFooter"]').value = "Shared closing text";
  form.dispatchEvent(new api.__window.Event("submit", { bubbles: true, cancelable: true }));

  assert.equal(api.__getStore().settings.emailFooter, "Shared closing text");
  assert.match(api.__root.textContent, /Calendar email footer updated/);
});

test("common header is editable above footer and retains the dynamic meeting line", () => {
  const api = loadDomApi();
  api.__setStore({ recurrences: [], slots: [{ id: "header-item", date: "2026-06-02", title: "Open talk", signupsOpen: true }] });
  api.renderAdmin(api.__root, { year: 2026, month: 5 });
  const headerForm = api.__root.querySelector("[data-upcoming-email-header-form]");
  const footerForm = api.__root.querySelector("[data-upcoming-email-footer-form]");
  assert.ok(headerForm.compareDocumentPosition(footerForm) & api.__window.Node.DOCUMENT_POSITION_FOLLOWING);
  const field = headerForm.querySelector("textarea");
  assert.equal(field.value, "We will meet at [next time] on [next date], at [next location]. All are welcome.");
  field.value = "Welcome everyone!\n" + field.value;
  field.dispatchEvent(new api.__window.Event("input", { bubbles: true }));
  assert.match(api.__root.querySelector("[data-upcoming-talks-html]").textContent, /^Welcome everyone!/);
  assert.equal(api.__getStore().settings.emailHeader, "We will meet at [next time] on [next date], at [next location]. All are welcome.");
  headerForm.dispatchEvent(new api.__window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(api.__getStore().settings.emailHeader, "Welcome everyone!\nWe will meet at [next time] on [next date], at [next location]. All are welcome.");
  const saved = api.__getStore();
  saved.slots[0].date = "2026-06-09";
  assert.match(api.upcomingCalendarEmailText(saved), /^Welcome everyone!\nWe will meet at 7PM on Tuesday, June 9/);
});

test("custom header wording survives saves while shortcode date time and location follow the next meeting", () => {
  const api = loadDomApi();
  api.__setStore({ slots: [{ id: "shortcodes", date: "2026-06-02", startTime: "19:00", location: "Original Hall", useDefaultLocation: false, signupsOpen: true }] });
  api.renderAdmin(api.__root, { year: 2026, month: 5 });
  const form = api.__root.querySelector("[data-upcoming-email-header-form]");
  const template = "Please join us on [next date] at [next time]. We gather at [next location]. Everyone is welcome!";
  form.querySelector("textarea").value = template;
  form.dispatchEvent(new api.__window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(api.__getStore().settings.emailHeader, template);
  assert.equal(api.__root.querySelector('[name="emailHeader"]').value, template);
  const store = api.__getStore();
  store.slots[0].date = "2026-06-09";
  store.slots[0].startTime = "18:30";
  store.slots[0].location = "New Hall\n42 Main Street";
  assert.match(api.upcomingCalendarEmailText(store), /^Please join us on Tuesday, June 9 at 6:30PM\. We gather at New Hall, 42 Main Street\. Everyone is welcome!/);
  assert.doesNotMatch(api.upcomingCalendarEmailHtml(store), /\[next (date|time|location)\]/);
});

test("legacy automatic headers convert to visible shortcodes and empty calendars keep static greetings", () => {
  const api = loadApi();
  const store = api.normalizeStore({ settings: { emailHeader: "Welcome!\n{meeting_details}" }, slots: [], recurrences: [] });
  assert.match(store.settings.emailHeader, /\[next date\]/);
  assert.match(api.upcomingCalendarEmailText(store), /^Welcome!\n\nNo upcoming/);
  assert.doesNotMatch(api.upcomingCalendarEmailText(store), /We will meet at|\[next date\]/);
});

test("draft item edits refresh the preview and both copy sources without saving", () => {
  const api = loadDomApi();
  api.__setStore({ slots: [{ id: "preview-item", date: "2026-06-02", title: "Original title", signupsOpen: true }] });
  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedSlotId: "preview-item" });
  const form = api.__root.querySelector("#talk-slot-form");
  form.querySelector('[name="title"]').value = "New title";
  form.dispatchEvent(new api.__window.Event("input", { bubbles: true }));
  const name = api.__root.querySelector('#admin-speaker-form [name="name"]');
  name.value = "Bob";
  name.dispatchEvent(new api.__window.Event("input", { bubbles: true }));
  const time = form.querySelector('[name="startTime"]');
  time.value = "18:30";
  time.dispatchEvent(new api.__window.Event("change", { bubbles: true }));
  assert.match(api.__root.querySelector("[data-upcoming-talks-html]").innerHTML, /New title/);
  assert.match(api.__root.querySelector("[data-upcoming-talks-html-source]").value, /Bob/);
  assert.match(api.__root.querySelector("[data-upcoming-talks-text]").value, /We will meet at 6:30PM/);
  assert.equal(api.__getStore().slots[0].title, "Original title");
  assert.equal(api.__getStore().slots[0].speaker, null);
  api.__window.confirm = () => false;
  api.__root.querySelector("[data-close-admin-modal]").click();
  assert.doesNotMatch(api.__root.querySelector("[data-upcoming-talks-text]").value, /New title|Bob|6:30PM/);
});

test("header and footer typing immediately refreshes both clipboard formats", () => {
  const api = loadDomApi();
  api.__setStore({ slots: [{ id: "copy-item", date: "2026-06-02", title: "Talk", signupsOpen: true }] });
  api.renderAdmin(api.__root, { year: 2026, month: 5 });
  const header = api.__root.querySelector('[name="emailHeader"]');
  header.value = "Custom welcome";
  header.dispatchEvent(new api.__window.Event("input", { bubbles: true }));
  const footer = api.__root.querySelector('[name="emailFooter"]');
  footer.value = "PayPal Dana Donation\nThank you";
  footer.dispatchEvent(new api.__window.Event("input", { bubbles: true }));
  assert.match(api.__root.querySelector("[data-upcoming-talks-text]").value, /^Custom welcome/);
  assert.match(api.__root.querySelector("[data-upcoming-talks-html-source]").value, /<strong>PayPal Dana Donation<\/strong>/);
  assert.match(api.__root.querySelector("[data-upcoming-talks-text]").value, /Thank you$/);
  assert.equal(api.__getStore().settings.emailFooter, "");
});

test("saving a calendar item closes without opening item-level reminder prompts", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [
      { id: "slot-admin", date: "2026-06-02", title: "Open talk", description: "Description", speaker: null, signupsOpen: true, backups: [] }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-admin" });
  const form = api.__root.querySelector("#talk-slot-form");
  form.querySelector('[name="title"]').value = "Updated talk";
  form.dispatchEvent(new api.__window.Event("submit", { bubbles: true, cancelable: true }));

  assert.equal(api.__root.querySelector("#talk-reminder-form"), null);
  assert.equal(api.__getStore().slots.find((slot) => slot.id === "slot-admin").title, "Updated talk");
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
});

test("Save And Close applies pending speaker and backup assignments together with item edits", () => {
  const api = loadDomApi();
  api.__setStore({ slots: [{ id: "assignment-save", date: "2026-06-02", title: "Original", signupsOpen: false }] });
  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedSlotId: "assignment-save" });
  const form = api.__root.querySelector("#talk-slot-form");
  form.querySelector('[name="title"]').value = "Updated title";
  api.__root.querySelector('#admin-speaker-form [name="name"]').value = "Bob";
  api.__root.querySelector('#admin-backup-form [name="name"]').value = "Mary";
  form.dispatchEvent(new api.__window.Event("submit", { bubbles: true, cancelable: true }));
  const saved = api.__getStore().slots.find((slot) => slot.id === "assignment-save");
  assert.equal(saved.title, "Updated title");
  assert.equal(saved.speaker.name, "Bob");
  assert.equal(saved.speaker.email, "");
  assert.equal(saved.backups[0].name, "Mary");
  assert.equal(saved.signupsOpen, false);
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
  assert.ok(api.__getStore().history.some((entry) => entry.action === "Assigned speaker"));
});

test("closing with only a pending speaker assignment offers to save", () => {
  const api = loadDomApi();
  api.__setStore({ slots: [{ id: "assignment-close", date: "2026-06-02", title: "Talk" }] });
  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedSlotId: "assignment-close" });
  let prompted = false;
  api.__window.confirm = () => { prompted = true; return true; };
  api.__root.querySelector('#admin-speaker-form [name="name"]').value = "Mary";
  api.__root.querySelector("[data-close-admin-modal]").click();
  assert.equal(prompted, true);
  assert.equal(api.__getStore().slots.find((slot) => slot.id === "assignment-close").speaker.name, "Mary");
});

test("admin grid toggles one recurring occurrence without opening its neighbors or an editor", () => {
  const api = loadDomApi();
  api.__setStore({ slots: [], recurrences: [{ id: "toggle-series", name: "Weekly", frequency: "weekly", startDate: "2026-06-02" }] });
  api.renderAdmin(api.__root, { year: 2026, month: 5 });
  const selector = '[data-toggle-signups="occ-toggle-series-2026-06-02"]';
  assert.equal(api.__root.querySelector(selector).getAttribute("aria-pressed"), "false");
  api.__root.querySelector(selector).click();
  assert.equal(api.__root.querySelector(selector).getAttribute("aria-pressed"), "true");
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
  assert.equal(api.__getStore().slots.find((slot) => slot.id === "occ-toggle-series-2026-06-09").signupsOpen, false);
  api.__root.querySelector(selector).click();
  assert.equal(api.__getStore().slots.find((slot) => slot.id === "occ-toggle-series-2026-06-02").signupsOpen, false);
});

test("email copy starts with a bold meeting sentence and lists only scheduled or open items", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    settings: { emailFooter: "PayPal Dana Donation\nThank you <friends>" },
    slots: [
      { id: "closed", date: "2026-06-02", title: "Closed unassigned talk", signupsOpen: false },
      { id: "open", date: "2026-06-09", title: "Open offering", signupsOpen: true },
      { id: "assigned", date: "2026-06-16", title: "Assigned offering", speaker: { name: "Mary" } },
      { id: "canceled", date: "2026-06-23", title: "Canceled offering", canceled: true, signupsOpen: true },
      { id: "draft", date: "2026-06-30", title: "Draft offering", isDraft: true, signupsOpen: true },
      { id: "regular", date: "2026-07-07", title: "Regular gathering", itemType: "meeting" }
    ]
  });
  const html = api.upcomingCalendarEmailHtml(store);
  const text = api.upcomingCalendarEmailText(store);
  assert.match(html, /^<p[^>]*><strong>We will meet/);
  assert.match(text, /^We will meet/);
  assert.match(html, /<strong>PayPal Dana Donation<\/strong>/);
  assert.match(html, /Thank you &lt;friends&gt;/);
  assert.match(text, /Open offering/);
  assert.match(text, /Assigned offering/);
  assert.match(text, /Regular gathering/);
  assert.doesNotMatch(text, /Closed unassigned talk|Canceled offering|Draft offering/);
});

test("closing a dirty admin modal can save before closing", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [
      { id: "slot-admin", date: "2026-06-02", title: "Open talk", description: "Description", speaker: null, signupsOpen: true, backups: [] }
    ]
  });
  api.__window.confirm = () => true;

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-admin" });
  api.__root.querySelector("#talk-slot-form").querySelector('[name="title"]').value = "Saved on close";
  api.__root.querySelector("[data-close-admin-modal]").click();

  assert.equal(api.__getStore().slots.find((slot) => slot.id === "slot-admin").title, "Saved on close");
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
});

test("closing a dirty admin modal can discard changes", () => {
  const api = loadDomApi();
  api.__setStore({
    slots: [
      { id: "slot-admin", date: "2026-06-02", title: "Open talk", description: "Description", speaker: null, signupsOpen: true, backups: [] }
    ]
  });
  api.__window.confirm = () => false;

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-02", selectedSlotId: "slot-admin" });
  api.__root.querySelector("#talk-slot-form").querySelector('[name="title"]').value = "Discarded on close";
  api.__root.querySelector("[data-close-admin-modal]").click();

  assert.equal(api.__getStore().slots.find((slot) => slot.id === "slot-admin").title, "Open talk");
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
});

test("later open talks are not highlighted when the next meeting already has a speaker", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "inactive", name: "Inactive", frequency: "weekly", startDate: "2099-01-01", active: false }
    ],
    slots: [
      {
        id: "slot-next-assigned",
        date: "2026-06-02",
        title: "Assigned next gathering",
        speaker: api.makeVolunteer("Chris Walker", "", "", "2026-05-01T00:00:00.000Z", "chris@example.com"),
        backups: []
      },
      {
        id: "slot-later-open",
        date: "2026-06-09",
        title: "Later open gathering",
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5 });

  const nextAssigned = api.__root.querySelector('[data-admin-slot-id="slot-next-assigned"]');
  const laterOpen = api.__root.querySelector('[data-admin-slot-id="slot-later-open"]');
  assert.match(nextAssigned.outerHTML, /border-2 border-sangha-gold/);
  assert.doesNotMatch(laterOpen.outerHTML, /bg-green-600|border-green-600|bg-green-50/);
});

test("future month browsing does not move next-meeting highlight to the first visible item", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "inactive", name: "Inactive", frequency: "weekly", startDate: "2099-01-01", active: false }
    ],
    slots: [
      {
        id: "slot-actual-next",
        date: "2026-06-02",
        title: "Actual next gathering",
        speaker: api.makeVolunteer("Chris Walker", "", "", "2026-05-01T00:00:00.000Z", "chris@example.com"),
        backups: []
      },
      {
        id: "slot-future-open",
        date: "2026-08-04",
        title: "Future visible open gathering",
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 7 });

  const futureOpen = api.__root.querySelector('[data-admin-slot-id="slot-future-open"]');
  assert.ok(futureOpen);
  assert.doesNotMatch(futureOpen.outerHTML, /border-2 border-sangha-gold/);
  assert.doesNotMatch(futureOpen.outerHTML, /bg-green-600/);
});

test("public calendar hides signup buttons for closed items even in future months", () => {
  const api = loadDomApi();
  api.__setStore({
    settings: {  },
    recurrences: [
      { id: "inactive", name: "Inactive", frequency: "weekly", startDate: "2099-01-01", active: false }
    ],
    slots: [
      {
        id: "slot-far-future-open",
        date: "2099-08-04",
        title: "Far future open gathering",
        speaker: null, signupsOpen: false,
        backups: []
      }
    ]
  });

  api.renderCalendar(api.__root, { year: 2099, month: 7 });

  assert.match(api.__root.textContent, /Online signups closed/);
  assert.doesNotMatch(api.__root.textContent, /Open for volunteer/);
  assert.doesNotMatch(api.__root.textContent, /Sign up as backup/);
});

test("public calendar local development login sets and clears the mock user without storing password", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "inactive", name: "Inactive", frequency: "weekly", startDate: "2099-01-01", active: false }
    ],
    slots: []
  });

  api.renderCalendar(api.__root, {});

  const form = api.__root.querySelector("#local-dev-login-form");
  assert.ok(form);
  form.querySelector('[name="username"]').value = "Bob";
  form.querySelector('[name="password"]').value = "anything-local";
  form.dispatchEvent(new api.__window.Event("submit", { bubbles: true, cancelable: true }));

  assert.equal(api.__window.localStorage.getItem("ecbs-calendar-current-user-name"), "Bob");
  assert.equal(api.__window.localStorage.getItem("ecbs-calendar-current-user-email"), "bob@example.com");
  assert.equal(api.__window.localStorage.getItem("ecbs-calendar-current-user-password"), null);
  assert.match(api.__root.textContent, /Signed in as Bob/);

  api.__root.querySelector('[data-action="clear-local-dev-login"]').click();
  assert.equal(api.__window.localStorage.getItem("ecbs-calendar-current-user-name"), null);
  assert.match(api.__root.textContent, /Not signed in/);
});

test("mobile public calendar starts with today even when empty", () => {
  const api = loadDomApi();
  const today = dateKey(new Date());
  api.__setStore({
    recurrences: [
      { id: "inactive", name: "Inactive", frequency: "weekly", startDate: "2099-01-01", active: false }
    ],
    slots: [
      {
        id: "slot-tomorrow",
        date: api.shiftDateByDays(today, 1),
        title: "Tomorrow gathering",
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  });

  api.renderCalendar(api.__root, {});

  const todayBlock = api.__root.querySelector("[data-mobile-calendar-today]");
  const mobileSlots = api.__root.querySelectorAll("[data-mobile-calendar-slot]");
  assert.ok(todayBlock);
  assert.match(todayBlock.textContent, /Today/);
  assert.match(todayBlock.textContent, /No calendar items today/);
  assert.equal(mobileSlots.length, 1);
  assert.match(mobileSlots[0].textContent, /Tomorrow gathering/);
});

test("mobile public calendar paginates upcoming items by five with controls on top and bottom", () => {
  const api = loadDomApi();
  const today = dateKey(new Date());
  const slots = Array.from({ length: 7 }, (_, index) => ({
    id: "mobile-slot-" + index,
    date: api.shiftDateByDays(today, index + 1),
    title: "Mobile item " + index,
    speaker: null, signupsOpen: true,
    backups: []
  }));
  api.__setStore({
    recurrences: [
      { id: "inactive", name: "Inactive", frequency: "weekly", startDate: "2099-01-01", active: false }
    ],
    slots
  });

  api.renderCalendar(api.__root, {});
  assert.equal(api.__root.querySelectorAll("[data-mobile-calendar-slot]").length, 4);
  assert.equal(api.__root.querySelectorAll('[data-action="next-mobile-page"]').length, 2);
  assert.match(api.__root.textContent, /Mobile item 0/);
  assert.doesNotMatch(api.__root.textContent, /Mobile item 4/);

  api.__root.querySelector('[data-action="next-mobile-page"]').click();
  assert.equal(api.__root.querySelector("[data-mobile-calendar-today]"), null);
  assert.equal(api.__root.querySelectorAll("[data-mobile-calendar-slot]").length, 3);
  assert.match(api.__root.textContent, /Mobile item 4/);
  assert.match(api.__root.textContent, /Mobile item 6/);
});

test("the next open talk gets a green action without green card framing", () => {
  const api = loadDomApi();
  api.__setStore({
    recurrences: [
      { id: "inactive", name: "Inactive", frequency: "weekly", startDate: "2099-01-01", active: false }
    ],
    slots: [
      {
        id: "slot-next-open",
        date: "2026-06-02",
        title: "Open next gathering",
        speaker: null, signupsOpen: true,
        backups: []
      }
    ]
  });

  api.renderAdmin(api.__root, { year: 2026, month: 5 });

  const nextOpen = api.__root.querySelector('[data-admin-slot-id="slot-next-open"]');
  assert.match(nextOpen.outerHTML, /border-2 border-sangha-gold/);
  assert.match(nextOpen.outerHTML, /bg-green-600/);
  assert.doesNotMatch(nextOpen.outerHTML, /border-green-600|bg-green-50/);
});

test("diffMemberSignups detects add, remove, role change, and detail edits", () => {
  const api = loadApi();
  const email = "mem@example.com";
  const prev = api.normalizeStore({
    slots: [
      { id: "add", date: "2026-06-09", speaker: null, signupsOpen: true, backups: [], attendees: [] },
      { id: "remove", date: "2026-06-09", speaker: null, signupsOpen: true, backups: [api.makeVolunteer("Mem", "", "", "t", email)], attendees: [] },
      { id: "change", date: "2026-06-09", speaker: null, signupsOpen: true, backups: [api.makeVolunteer("Mem", "", "", "t", email)], attendees: [] },
      { id: "detail", date: "2026-06-09", speaker: api.makeVolunteer("Mem", "old-link", "", "t", email), backups: [], attendees: [] },
      { id: "other", date: "2026-06-09", speaker: api.makeVolunteer("Someone", "", "", "t", "other@example.com"), backups: [], attendees: [] }
    ]
  });
  const next = api.normalizeStore({
    slots: [
      { id: "add", date: "2026-06-09", speaker: null, signupsOpen: true, backups: [], attendees: [api.makeVolunteer("Mem", "", "", "t", email)] },
      { id: "remove", date: "2026-06-09", speaker: null, signupsOpen: true, backups: [], attendees: [] },
      { id: "change", date: "2026-06-09", speaker: api.makeVolunteer("Mem", "", "", "t", email), backups: [], attendees: [] },
      { id: "detail", date: "2026-06-09", speaker: api.makeVolunteer("Mem", "new-link", "", "t", email), backups: [], attendees: [] },
      { id: "other", date: "2026-06-09", speaker: api.makeVolunteer("Someone", "", "", "t", "other@example.com"), backups: [], attendees: [] }
    ]
  });

  const deltas = api.diffMemberSignups(prev, next, email);
  const byId = Object.fromEntries(deltas.map((d) => [d.itemId, d]));

  assert.equal(byId.add.action, "add");
  assert.equal(byId.add.role, "attendee");
  assert.equal(byId.remove.action, "remove");
  assert.equal(byId.change.action, "add");
  assert.equal(byId.change.role, "speaker");
  assert.equal(byId.detail.action, "add");
  assert.equal(byId.detail.link, "new-link");
  assert.equal(byId.other, undefined); // never reports another member's change
});

test("admin saveStore pushes the full store via CalendarApi.putStore", async () => {
  const api = loadDomApi({ localDev: false, url: "https://eauclairesangha.org/admin/calendar/" });
  const calls = [];
  let finishWrite;
  const delayedWrite = new Promise((resolve) => { finishWrite = resolve; });
  api.__window.ECBS = {
    Auth: { getUser: () => ({ email: "a@example.com", role: "admin" }), getToken: () => "t" },
    CalendarApi: {
      enabled: () => true,
      fetchStore: () => Promise.resolve({ store: JSON.parse(api.__window.localStorage.getItem("ecbs-calendar-server-cache-v1:admin:a@example.com")), revision: 1 }),
      putStore: (store, revision) => { calls.push({ store, revision }); return delayedWrite; },
      postSignup: () => Promise.resolve({}),
      deleteSignup: () => Promise.resolve({})
    }
  };
  api.__window.localStorage.setItem("ecbs-calendar-server-cache-v1:admin:a@example.com", JSON.stringify({
    revision: 1,
    slots: [{ id: "s1", date: "2026-06-09", title: "T", speaker: null, signupsOpen: true, backups: [], attendees: [] }],
    recurrences: [],
    history: [],
    settings: {  }
  }));
  await new Promise((resolve) => setImmediate(resolve));

  api.renderAdmin(api.__root, { year: 2026, month: 5, selectedDate: "2026-06-09", selectedSlotId: "s1" });
  api.__root.querySelector("[data-cancel-meeting]").click();
  api.__root.querySelector("[data-confirm-admin-action]").click();
  await new Promise((resolve) => setImmediate(resolve));

  assert.ok(calls.length >= 1, "expected putStore to be called on admin save");
  assert.match(api.__root.textContent, /Saving calendar changes/);
  finishWrite({ store: calls[0].store, revision: calls[0].revision + 1 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.doesNotMatch(api.__root.textContent, /Saving calendar changes/);
});

test("choosing a new item type does not persist a draft before basics are saved", () => {
  const api = loadDomApi();
  api.__setStore({ slots: [], recurrences: [], history: [], settings: {  } });

  api.renderAdmin(api.__root, { year: 2026, month: 6, selectedDate: "2026-07-22", itemTypePrompt: true });
  api.__root.querySelector('[data-select-item-type="talk"]').click();

  assert.ok(api.__root.querySelector("#calendar-basics-form"));
  assert.equal(api.__getStore().slots.length, 0);

  api.__root.querySelector("[data-close-admin-modal]").click();
  assert.equal(api.__getStore().slots.length, 0);
  assert.equal(api.__root.querySelector("[data-calendar-modal]"), null);
});

test("calendar identity prefers ECBS.Auth when present", () => {
  const api = loadDomApi({ localDev: false, url: "https://eauclairesangha.org/admin/calendar/" });
  api.__window.ECBS = {
    Auth: { getUser: () => ({ email: "boss@eauclairesangha.org", name: "Boss", role: "admin" }) }
  };
  assert.equal(api.hasCalendarAdminAccess(), true);

  api.__window.ECBS.Auth.getUser = () => ({ email: "mem@eauclairesangha.org", name: "Mem", role: "member" });
  assert.equal(api.hasCalendarAdminAccess(), false);
});

test("recurring occurrence IDs are deterministic and rendering does not persist them", () => {
  const api = loadApi();
  const store = api.normalizeStore({
    slots: [],
    recurrences: [{ id: "weekly-main", frequency: "weekly", interval: 1, startDate: "2026-07-21", itemType: "talk", active: true }],
    history: [],
    settings: {  }
  });

  api.ensureRecurringSlots(store, 2026, 6);
  const firstIds = Array.from(store.slots.map((slot) => slot.id));
  api.ensureRecurringSlots(store, 2026, 6);

  assert.ok(firstIds.includes("occ-weekly-main-2026-07-21"));
  assert.deepEqual(Array.from(store.slots.map((slot) => slot.id)), firstIds);
  assert.equal(api.__storage.size, 0);
});

test("a deterministic recurring link opens its derived item without persisting on view", () => {
  const api = loadDomApi({
    url: "http://127.0.0.1:1313/ec-buddhist-sangha/calendar-item/?slot=occ-weekly-main-2026-07-21"
  });
  api.__setStore({
    slots: [],
    recurrences: [{
      id: "weekly-main",
      frequency: "weekly",
      interval: 1,
      startDate: "2026-07-21",
      title: "Linked recurring meeting",
      itemType: "talk",
      active: true
    }],
    history: [],
    settings: { hideAttendingBlock: true }
  });

  api.renderSchedule(api.__root);

  assert.match(api.__root.textContent, /Linked recurring meeting/);
  assert.doesNotMatch(api.__root.textContent, /No calendar items yet/);
  assert.equal(api.__getStore().slots.length, 0);
});

test("production ignores mock query and browser identity", () => {
  const api = loadDomApi({
    localDev: false,
    url: "https://eauclairesangha.org/calendar-item/?as=Imposter&email=imposter@example.com"
  });
  api.__window.localStorage.setItem("ecbs-calendar-current-user-name", "Imposter");
  api.__window.localStorage.setItem("ecbs-calendar-current-user-email", "imposter@example.com");
  const slot = api.normalizeSlot({ id: "future", itemType: "talk", date: "2026-06-02", speaker: null, signupsOpen: true, backups: [] });

  assert.match(api.renderPrimaryPanel(slot, {  }), /Sign In Required/);
  assert.doesNotMatch(api.renderPrimaryPanel(slot, {  }), /id="talk-primary-form"/);
});

test("production fetch failure uses the identity-scoped cache read-only", async () => {
  const api = loadDomApi({ localDev: false, url: "https://eauclairesangha.org/calendar/?month=2026-06" });
  api.__root.setAttribute("data-calendar-view", "calendar");
  api.__window.localStorage.setItem("ecbs-calendar-server-cache-v1:public", JSON.stringify({
    revision: 4,
    slots: [{ id: "cached", itemType: "meeting", date: "2026-06-02", title: "Cached gathering", attendees: [] }],
    recurrences: [], history: [], settings: {  }
  }));
  api.__window.ECBS = {
    Auth: { getUser: () => null },
    CalendarApi: { enabled: () => true, fetchStore: () => Promise.reject(new Error("offline")) }
  };

  await api.hydrateFromServer(api.__root, "calendar");

  assert.match(api.__root.textContent, /temporarily unavailable/i);
  assert.match(api.__root.textContent, /Cached gathering/);
});

test("revision conflict adopts the authoritative server state", async () => {
  const api = loadDomApi({ localDev: false, url: "https://eauclairesangha.org/admin/calendar/" });
  const initial = {
    revision: 2,
    slots: [{ id: "s1", itemType: "talk", date: "2026-06-02", title: "Initial", speaker: null, signupsOpen: true, backups: [], attendees: [] }],
    recurrences: [], history: [], settings: {  }
  };
  const authoritative = JSON.parse(JSON.stringify(initial));
  authoritative.revision = 3;
  authoritative.slots[0].title = "Saved elsewhere";
  api.__window.ECBS = {
    Auth: { getUser: () => ({ email: "admin@example.com", role: "admin", name: "Admin" }) },
    CalendarApi: {
      enabled: () => true,
      putStore: () => Promise.reject({ conflict: { store: authoritative, revision: 3 } })
    }
  };
  api.__window.localStorage.setItem("ecbs-calendar-server-cache-v1:admin:admin@example.com", JSON.stringify(initial));
  const edited = api.loadStore();
  edited.slots[0].title = "My stale edit";

  await api.saveStore(edited);

  assert.equal(api.loadStore().revision, 3);
  assert.equal(api.loadStore().slots[0].title, "Saved elsewhere");
});
