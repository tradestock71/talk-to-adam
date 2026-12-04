// Pure rules for the visitor chat: which saved thread may reopen, and what is sent to the desk.
// The page keeps one local thread. A new visit must not adopt another house's conversation.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.Session = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function houseTitle(url) {
    try {
      const parsed = new URL(url);
      const parts = parsed.pathname.split("/").filter(Boolean);
      const last = decodeURIComponent(parts[parts.length - 1] || "").replace(/[-_]+/g, " ").trim();
      if (!last || last.length > 42 || /property details|^\d+$/i.test(last)) return "";
      return last;
    } catch (e) {
      return "";
    }
  }

  function normHouse(url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    try {
      const u = new URL(raw);
      u.hash = "";
      let path = u.pathname || "/";
      if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
      return u.origin + path + u.search;
    } catch (e) {
      return raw.replace(/#.*$/, "").replace(/\/+$/, "");
    }
  }

  function normPlace(place) {
    return String(place || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  // House URL wins when both are present so two scans of the same listing match.
  function propertyKey(house, place) {
    const h = normHouse(house);
    if (h) return "h:" + h;
    const p = normPlace(place);
    if (p) return "p:" + p;
    return "";
  }

  function sameProperty(saved, current) {
    const a = propertyKey(saved && saved.house, saved && saved.place);
    const b = propertyKey(current && current.house, current && current.place);
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a === b;
  }

  function makeId(email, name, now) {
    const key = String(email || name || "visitor")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return "live." + (key || String(now == null ? Date.now() : now));
  }

  // Same shape as the desk 409 path: base id plus a base-36 timestamp, so a repeat email is a new chat.
  function freshId(email, name, now) {
    const at = now == null ? Date.now() : now;
    return makeId(email, name, at) + "." + at.toString(36);
  }

  function hasNewFlag(search) {
    return /(?:^|[?&])new=1(?:&|$)/.test(String(search || ""));
  }

  // resume: open the saved thread. choice: form for the new property, with a way back.
  // form: the blank (or prefilled) start form, saved thread stays closed.
  function entryAction(opts) {
    const o = opts || {};
    const saved = o.saved && o.saved.id ? o.saved : null;
    const same = !!(saved && sameProperty(saved, { house: o.house || "", place: o.place || "" }));
    const queryUnchanged = o.queryUnchanged !== false;
    const ignoreNew = !!(o.freshVisit && o.reloaded && queryUnchanged && same);
    if (o.freshVisit && !ignoreNew) {
      if (saved && !same) return "choice";
      return "form";
    }
    if (!saved) return "form";
    if (same) return "resume";
    return "choice";
  }

  function propertyLabel(house, place) {
    const named = String(place || "").trim() || houseTitle(house);
    if (named) return named;
    if (String(house || "").trim()) return "one of Adam's houses";
    return "";
  }

  function savedLabel(saved) {
    const label = propertyLabel(saved && saved.house, saved && saved.place);
    if (label) return label;
    const meta = String((saved && saved.meta) || "").trim();
    if (meta && meta !== "Talk to Adam" && meta !== "House") return meta;
    return "your last visit";
  }

  // House sent to the desk is the one stored when that chat started, never the page URL.
  function deskBody(thread) {
    return {
      id: thread.id,
      name: thread.name,
      phone: thread.phone,
      email: thread.email,
      meta: thread.meta,
      house: thread.house || undefined,
      started: thread.started,
      messages: thread.messages || [],
    };
  }

  function sameThread(thread, incoming) {
    if (!thread || !incoming) return false;
    const id = incoming.id;
    if (!id) return false;
    if (id === thread.id) return true;
    if (thread.altId && id === thread.altId) return true;
    return false;
  }

  // Ignore a desk payload that belongs to another conversation (same email, old id).
  function adoptDeskDoc(thread, doc) {
    if (!thread || !doc || typeof doc !== "object") return { ok: false };
    const incoming = doc.thread;
    if (incoming && incoming.id && !sameThread(thread, incoming)) return { ok: false };
    return {
      ok: true,
      key: incoming && incoming.id && incoming.id !== thread.id ? "" : (doc.key || ""),
      thread: incoming && sameThread(thread, incoming) ? incoming : null,
    };
  }

  return {
    houseTitle: houseTitle,
    normHouse: normHouse,
    normPlace: normPlace,
    propertyKey: propertyKey,
    sameProperty: sameProperty,
    makeId: makeId,
    freshId: freshId,
    hasNewFlag: hasNewFlag,
    entryAction: entryAction,
    propertyLabel: propertyLabel,
    savedLabel: savedLabel,
    deskBody: deskBody,
    sameThread: sameThread,
    adoptDeskDoc: adoptDeskDoc,
  };
});
