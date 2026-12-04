const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Session = require("./session.js");

const A = "https://example.com/properties/casa-sol";
const B = "https://example.com/properties/casa-mar";

test("property match is the house url, else the place, else neither", () => {
  assert.equal(Session.sameProperty({ house: A, place: "" }, { house: A + "/", place: "other" }), true);
  assert.equal(Session.sameProperty({ house: A + "#photo", place: "" }, { house: A, place: "" }), true);
  assert.equal(Session.sameProperty({ house: "", place: "Casa Sol" }, { house: "", place: "casa   sol" }), true);
  assert.equal(Session.sameProperty({ house: "", place: "" }, { house: "", place: "" }), true);
  assert.equal(Session.sameProperty({}, {}), true);
  assert.equal(Session.sameProperty({ house: A }, { house: B }), false);
  assert.equal(Session.sameProperty({ house: A }, { house: "", place: "" }), false);
  assert.equal(Session.sameProperty({ house: "", place: "" }, { house: B }), false);
  assert.equal(Session.sameProperty({ place: "Casa Sol" }, { place: "Casa Mar" }), false);
  assert.equal(Session.sameProperty({ house: A, place: "Casa Sol" }, { place: "Casa Sol" }), false);
});

test("entry action resumes only the same property", () => {
  const savedA = { id: "live.ada-example.k7abc", house: A, place: "" };
  assert.equal(Session.entryAction({ saved: savedA, house: A, place: "" }), "resume");
  assert.equal(Session.entryAction({ saved: savedA, house: B, place: "" }), "choice");
  assert.equal(Session.entryAction({ saved: { id: "live.x" }, house: "", place: "" }), "resume");
  assert.equal(Session.entryAction({ saved: null, house: B, place: "" }), "form");
  assert.equal(Session.entryAction({ saved: { house: A }, house: A, place: "" }), "form");
});

test("?new=1 is ignored only for a reload of the same property", () => {
  const savedA = { id: "live.ada-example.k7abc", house: A, place: "" };
  assert.equal(Session.entryAction({
    saved: savedA, house: A, place: "", freshVisit: true, reloaded: true, queryUnchanged: true,
  }), "resume");
  assert.equal(Session.entryAction({
    saved: savedA, house: B, place: "", freshVisit: true, reloaded: true, queryUnchanged: true,
  }), "choice");
  assert.equal(Session.entryAction({
    saved: savedA, house: A, place: "", freshVisit: true, reloaded: false, queryUnchanged: true,
  }), "form");
  assert.equal(Session.entryAction({
    saved: savedA, house: A, place: "", freshVisit: true, reloaded: true, queryUnchanged: false,
  }), "form");
  assert.equal(Session.entryAction({
    saved: savedA, house: B, place: "", freshVisit: false, reloaded: true, queryUnchanged: false,
  }), "choice");
  assert.equal(Session.hasNewFlag("?house=abc&new=1"), true);
  assert.equal(Session.hasNewFlag("?new=1"), true);
  assert.equal(Session.hasNewFlag("?new=12"), false);
  assert.equal(Session.hasNewFlag("?newest=1"), false);
  assert.equal(Session.hasNewFlag(""), false);
});

test("fresh ids are unique and never the bare email id", () => {
  const now = 1710000000000;
  const base = Session.makeId("Ada@Example.com", "Ada");
  const id = Session.freshId("Ada@Example.com", "Ada", now);
  assert.equal(base, "live.ada-example-com");
  assert.equal(id, base + "." + now.toString(36));
  assert.notEqual(Session.freshId("Ada@Example.com", "Ada", now + 1), id);
});

test("desk body uses the thread house and messages stay on that id", () => {
  const thread = {
    id: "live.ada-example.k7abc",
    name: "Ada",
    phone: "600",
    email: "ada@example.com",
    meta: "casa sol",
    house: A,
    started: 10,
    messages: [{ who: "them", text: "MARKER_OLD_POOL" }],
  };
  const body = Session.deskBody(thread);
  assert.equal(body.house, A);
  assert.equal(body.id, thread.id);
  assert.equal(body.messages[0].text, "MARKER_OLD_POOL");
  assert.equal(Session.deskBody.length, 1);
  assert.doesNotMatch(Session.deskBody.toString(), /houseUrl|location/);
  const blank = Session.deskBody({ id: "live.a.1", house: "", messages: [] });
  assert.equal(blank.house, undefined);
});

test("a same email with a different id is not the same thread", () => {
  const current = { id: "live.ada-example.k7new", altId: "", email: "ada@example.com", name: "Ada" };
  const old = { id: "live.ada-example", email: "ada@example.com", name: "Ada", messages: [{ text: "old" }] };
  assert.equal(Session.sameThread(current, old), false);
  assert.equal(Session.sameThread(current, { id: current.id, email: "other@example.com" }), true);
  assert.equal(Session.sameThread(current, { email: "ada@example.com" }), false);
  const adopted = Session.adoptDeskDoc(current, { key: "old-key", thread: old });
  assert.equal(adopted.ok, false);
  const own = Session.adoptDeskDoc(current, { key: "new-key", thread: { id: current.id, messages: [{ text: "hi" }] } });
  assert.equal(own.ok, true);
  assert.equal(own.key, "new-key");
  assert.equal(own.thread.messages[0].text, "hi");
});

test("labels name the previous chat and the new one", () => {
  assert.equal(Session.propertyLabel(B, ""), "casa mar");
  assert.equal(Session.savedLabel({ house: A, place: "", meta: "Talk to Adam" }), "casa sol");
  assert.equal(Session.savedLabel({ meta: "Villa Rosa" }), "Villa Rosa");
  assert.equal(Session.savedLabel({ meta: "Talk to Adam" }), "your last visit");
  assert.equal(Session.houseTitle("https://example.com/property-details"), "");
});

test("the page wires property resume, fresh ids, and the new-chat control", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /src="session\.js"/);
  assert.match(html, /Session\.entryAction/);
  assert.match(html, /Session\.freshId/);
  assert.match(html, /Session\.deskBody/);
  assert.match(html, /Session\.sameThread/);
  assert.match(html, /Session\.adoptDeskDoc/);
  assert.match(html, /id="new-chat"/);
  assert.match(html, /id="continue-chat"/);
  assert.match(html, />Start new chat</);
  assert.match(html, /pageshow/);
  assert.match(html, /visibilitychange/);
  assert.doesNotMatch(html, /thread\.id = makeId/);
  assert.doesNotMatch(html, /thread\.id = Session\.makeId/);
  assert.doesNotMatch(html, /house:\s*houseUrl/);
  assert.doesNotMatch(html, /localStorage\.removeItem\(KEY\)/);
});
