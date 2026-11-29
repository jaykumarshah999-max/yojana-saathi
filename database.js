/* =====================================================================
   YOJANA SAATHI - DATABASE LOGIC   (file: database.js)
   Put this file and schemes.json in the SAME folder as index.html.

   TWO FILES, TWO JOBS
     schemes.json  = the DATA: version, categories, states, schemes (strict JSON).
     database.js   = the CODE: loads the JSON, builds blank records, checks everything.

   HOW IT IS USED (from index.html)
     <script src="database.js"></script>          <- loads this file
     ysLoadDatabase("schemes.json").then(...)     <- fills YOJANA_DB from the JSON
   After loading you can use:
     YOJANA_DB.version / .categories / .states / .schemes
     ysNewScheme()  ysValidateScheme(s)  ysValidateDatabase()  ysGroupByCategory()

   GOLDEN RULES
   1. Never write a detail from memory. Copy it from an official government page.
   2. Unknown = null. Never write "N/A", "TBD", or a guess.
   3. A scheme or field is "verified" ONLY after you checked it on an official
      government source (a .gov.in or .nic.in page) and saved that page in source_url.
   4. The website must show "Not yet verified" for every field whose
      field_status is not "verified" (even if draft text is stored in it).

   ONE SCHEME = ONE RECORD with these fields (they go inside "schemes" in schemes.json)
   -----------------------------------------------------------------
   scheme_id            Permanent unique ID, e.g. IN-XXX-001 (see ID FORMAT below).
   name                 { en, hi }  Official scheme name. null if unknown.
   government_level     "central" | "state" | "union_territory"
   state                null for central schemes (valid across India).
                        State/UT code from "states" in schemes.json for the others.
   category             An id from "categories" in schemes.json (e.g. "health").
   short_description    { en, hi }  One or two sentences. null if unknown.
   eligibility          { en: [points], hi: [points] }  null inside if unknown.
   benefits             { en: [points], hi: [points] }
   required_documents   { en: [points], hi: [points] }
   application_process  { en: [steps],  hi: [steps]  }  in order.
   official_website     The scheme's own official site (https). null if unknown.
   source_url           The exact official page where you CHECKED the details.
   last_verified        Date you checked it: "YYYY-MM-DD". null if never.
   verification_status  "unverified" | "partially_verified" | "verified" | "needs_recheck"

   EXTRA (optional) fields: field_status, keywords, scheme_status, extra_source_urls, notes
   field_status         Per-field status, so half-checked schemes are labelled honestly:
                        { name, short_description, eligibility, benefits,
                          required_documents, application_process, official_website }
                        each "unverified" or "verified".
   keywords             Extra search words (English + Hindi), e.g. alternate spellings.
   scheme_status        "unknown" | "active" | "closed".
   extra_source_urls    More official pages used (list).
   notes                Internal notes for you. Never shown to visitors.

   ID FORMAT:  <REGION>-<CATEGORY CODE>-<NUMBER>
     REGION = "IN" for central schemes, otherwise the state/UT code.
     Examples of the shape only: IN-XXX-001 (central), XX-XXX-001 (state).
     IDs are permanent: never reuse one, never change one, even if the
     scheme is renamed or moved to another category.

   VERIFICATION_STATUS MEANING
     unverified          Nothing checked yet. All field_status = "unverified".
     partially_verified  Some fields checked, some not.
     verified            ALL 7 field_status = "verified", source_url is an official
                         .gov.in/.nic.in page, and last_verified is filled.
     needs_recheck       Was checked once, but the official page changed or the
                         details may be out of date.

   HOW TO RECORD A CHECK
     1. Open the official page. 2. Copy the details exactly (amounts, ages, dates).
     3. Set field_status to "verified" for each field you checked.
     4. Fill source_url and last_verified. 5. Set verification_status.
     6. Run ysValidateDatabase() - it lists every mistake.
   ===================================================================== */

/* ---------------------------------------------------------------------
   RULES: the allowed values. These are rules (code), not data, so they live
   here and not in schemes.json.
   --------------------------------------------------------------------- */
const YS_RULES = {
  levels: ["central", "state", "union_territory"],
  verificationStatuses: ["unverified", "partially_verified", "verified", "needs_recheck"],
  fieldStatuses: ["unverified", "verified"],
  schemeStatuses: ["unknown", "active", "closed"],

  /* The 7 fields checked one by one. ALL must be "verified" for a scheme to be "verified". */
  verifiableFields: ["name", "short_description", "eligibility", "benefits",
                     "required_documents", "application_process", "official_website"]
};

/* ---------------------------------------------------------------------
   THE DATABASE IN MEMORY. Starts empty; ysLoadDatabase() fills it from schemes.json.
   --------------------------------------------------------------------- */
const YOJANA_DB = { version: null, categories: [], states: [], schemes: [] };

/* ---------------------------------------------------------------------
   LOADER: reads schemes.json, checks its structure, then fills YOJANA_DB.
   Returns a Promise:  ysLoadDatabase("schemes.json").then(db => ...).catch(err => ...)
   NOTE: it needs the page to be opened through a web address (Acode's preview
   or GitHub Pages). Opening index.html directly as a file will not work.
   --------------------------------------------------------------------- */
function ysLoadDatabase(url) {
  const file = url || "schemes.json";
  if (typeof fetch !== "function") return Promise.reject(new Error("This browser cannot load " + file));
  return fetch(file)
    .then((response) => {
      if (!response.ok) throw new Error("Could not load " + file + " (error " + response.status + ")");
      return response.json();
    })
    .then((data) => {
      const problems = ysCheckData(data);
      if (problems.length) throw new Error(file + " has problems: " + problems.join("; "));
      YOJANA_DB.version = data.version;
      YOJANA_DB.categories = data.categories;
      YOJANA_DB.states = data.states;
      YOJANA_DB.schemes = data.schemes;
      return YOJANA_DB;
    });
}

/* ---------------------------------------------------------------------
   BLANK RECORD: every call gives a fresh, fully "unverified" scheme.
   Usage:  const s = ysNewScheme();  s.scheme_id = "...";  ...fill...
   Then add it to "schemes" in schemes.json (as JSON).
   --------------------------------------------------------------------- */
function ysNewScheme() {
  const blank = () => ({ en: null, hi: null });
  const status = {};
  YS_RULES.verifiableFields.forEach((f) => (status[f] = "unverified"));
  return {
    scheme_id: null,
    name: blank(),
    government_level: null,
    state: null,
    category: null,
    short_description: blank(),
    eligibility: blank(),
    benefits: blank(),
    required_documents: blank(),
    application_process: blank(),
    official_website: null,
    source_url: null,
    last_verified: null,
    verification_status: "unverified",
    // optional extras
    field_status: status,
    keywords: [],
    scheme_status: "unknown",
    extra_source_urls: [],
    notes: null
  };
}

/* ---------------------------------------------------------------------
   STRUCTURE CHECK: makes sure schemes.json has the right shape
   (version, categories, states, schemes). Returns a list of problems.
   --------------------------------------------------------------------- */
function ysCheckData(data) {
  const problems = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return ["data must be an object with version, categories, states and schemes"];
  }
  const isText = (v) => typeof v === "string" && v.trim() !== "";
  if (!isText(data.version)) problems.push("version must be text, e.g. \"1.0\"");
  ["categories", "states", "schemes"].forEach((k) => {
    if (!Array.isArray(data[k])) problems.push(k + " must be a list");
  });

  const seenIds = {}, seenCodes = {};
  if (Array.isArray(data.categories)) {
    data.categories.forEach((c, i) => {
      const where = "categories[" + i + "]";
      if (!c || typeof c !== "object") return problems.push(where + " must be an object");
      if (!/^[a-z]+$/.test(c.id || "")) problems.push(where + ": id must be lowercase letters, e.g. health");
      if (!/^[A-Z]{3}$/.test(c.code || "")) problems.push(where + ": code must be 3 capital letters, e.g. HLT");
      if (!isText(c.icon) || !isText(c.en) || !isText(c.hi)) problems.push(where + ": icon, en and hi are required");
      if (seenIds[c.id]) problems.push(where + ": duplicate id " + c.id);
      if (seenCodes[c.code]) problems.push(where + ": duplicate code " + c.code);
      seenIds[c.id] = true;
      seenCodes[c.code] = true;
    });
  }

  const seenStates = {};
  if (Array.isArray(data.states)) {
    data.states.forEach((s, i) => {
      const where = "states[" + i + "]";
      if (!s || typeof s !== "object") return problems.push(where + " must be an object");
      if (!/^[A-Z]{2}$/.test(s.code || "")) problems.push(where + ": code must be 2 capital letters");
      if (s.code === "IN") problems.push(where + ": code IN is reserved for central schemes");
      if (s.type !== "state" && s.type !== "union_territory") problems.push(where + ": type must be 'state' or 'union_territory'");
      if (!isText(s.en) || !isText(s.hi)) problems.push(where + ": en and hi are required");
      if (seenStates[s.code]) problems.push(where + ": duplicate code " + s.code);
      seenStates[s.code] = true;
    });
  }
  return problems;
}

/* ---------------------------------------------------------------------
   SCHEME CHECK: returns a list of problems (empty list = all good).
   It refuses to accept "verified" without an official source, a date,
   and every field checked.
   --------------------------------------------------------------------- */
const YS_GOV_URL = /^https:\/\/([a-z0-9-]+\.)*(gov|nic)\.in(\/|\?|#|$)/i;
const YS_ANY_HTTPS = /^https:\/\/[^\s/]+\.[^\s/]+/i;

function ysHasValue(s, field) {
  const v = s[field];
  if (field === "official_website") return typeof v === "string" && v.trim() !== "";
  if (!v) return false;
  return ["en", "hi"].some((l) =>
    Array.isArray(v[l]) ? v[l].length > 0 : typeof v[l] === "string" && v[l].trim() !== ""
  );
}

function ysValidateScheme(s) {
  const D = YOJANA_DB;
  const R = YS_RULES;
  const problems = [];
  const id = s.scheme_id || "(no scheme_id)";
  const add = (msg) => problems.push(id + ": " + msg);

  // ID, level, state
  if (!/^[A-Z]{2}-[A-Z]{3}-\d{3}$/.test(s.scheme_id || "")) add("scheme_id must look like XX-XXX-001");
  if (!ysHasValue(s, "name")) add("name is required (English or Hindi)");
  if (R.levels.indexOf(s.government_level) < 0) {
    add("government_level must be one of: " + R.levels.join(", "));
  } else if (s.government_level === "central") {
    if (s.state !== null) add("central schemes must have state = null");
    if (s.scheme_id && s.scheme_id.split("-")[0] !== "IN") add("central scheme_id must start with IN-");
  } else {
    const region = D.states.find((x) => x.code === s.state);
    if (!region) add("state / union_territory schemes need a valid state code");
    else {
      if (region.type !== s.government_level) add("government_level does not match " + region.en + " (" + region.type + ")");
      if (s.scheme_id && s.scheme_id.split("-")[0] !== s.state) add("scheme_id must start with " + s.state + "-");
    }
  }
  if (!D.categories.some((c) => c.id === s.category)) add("category must be one of the ids in categories (schemes.json)");

  // Text fields: must be null or {en, hi}; list fields hold arrays of non-empty strings
  ["short_description", "eligibility", "benefits", "required_documents", "application_process"].forEach((f) => {
    const v = s[f];
    if (!v || typeof v !== "object") return add(f + " must be { en: ..., hi: ... }");
    ["en", "hi"].forEach((l) => {
      if (v[l] === null) return;
      const isList = f !== "short_description";
      if (isList && !(Array.isArray(v[l]) && v[l].every((x) => typeof x === "string" && x.trim() !== ""))) add(f + "." + l + " must be null or a list of text points");
      if (!isList && typeof v[l] !== "string") add(f + "." + l + " must be null or text");
    });
  });

  // Links and date
  if (s.official_website !== null && !YS_ANY_HTTPS.test(s.official_website || "")) add("official_website must be null or an https link");
  if (s.source_url !== null && !YS_ANY_HTTPS.test(s.source_url || "")) add("source_url must be null or an https link");
  if (s.last_verified !== null) {
    const d = new Date(s.last_verified + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.last_verified) || isNaN(d) || d.toISOString().slice(0, 10) !== s.last_verified) add("last_verified must be a real date like 2026-01-31");
    else if (d > new Date()) add("last_verified cannot be in the future");
  }

  // Verification honesty
  const fs = s.field_status || {};
  let verifiedCount = 0;
  R.verifiableFields.forEach((f) => {
    if (R.fieldStatuses.indexOf(fs[f]) < 0) return add("field_status." + f + " must be 'unverified' or 'verified'");
    if (fs[f] === "verified") {
      verifiedCount++;
      if (!ysHasValue(s, f)) add(f + " is marked verified but is empty");
    }
  });
  const st = s.verification_status;
  if (R.verificationStatuses.indexOf(st) < 0) add("verification_status must be one of: " + R.verificationStatuses.join(", "));
  if (verifiedCount > 0) {
    if (!YS_GOV_URL.test(s.source_url || "")) add("verified fields need source_url on an official .gov.in or .nic.in page");
    if (s.last_verified === null) add("verified fields need last_verified");
  }
  if (st === "verified" && verifiedCount !== R.verifiableFields.length) add("status is 'verified' but not all " + R.verifiableFields.length + " fields are verified");
  if (st === "unverified" && (verifiedCount > 0 || s.last_verified !== null)) add("status is 'unverified' but a field or date says otherwise");
  if (st === "partially_verified" && (verifiedCount === 0 || verifiedCount === R.verifiableFields.length)) add("'partially_verified' needs some, but not all, fields verified");
  if (R.schemeStatuses.indexOf(s.scheme_status) < 0) add("scheme_status must be one of: " + R.schemeStatuses.join(", "));
  return problems;
}

/* ---------------------------------------------------------------------
   WHOLE-DATABASE CHECK: structure of schemes.json data + every scheme
   + duplicate IDs. Returns a list of problems (empty list = all good).
   --------------------------------------------------------------------- */
function ysValidateDatabase() {
  const problems = ysCheckData(YOJANA_DB);
  if (YOJANA_DB.version === null) problems.push("database is not loaded yet - call ysLoadDatabase() first");
  const seen = {};
  YOJANA_DB.schemes.forEach((s, i) => {
    if (!s || typeof s !== "object") return problems.push("schemes[" + i + "] must be an object");
    if (seen[s.scheme_id]) problems.push(s.scheme_id + ": duplicate scheme_id");
    seen[s.scheme_id] = true;
    ysValidateScheme(s).forEach((p) => problems.push(p));
  });
  return problems;
}

/* ---------------------------------------------------------------------
   GROUPING: schemes by category id:  { farmers: [...], health: [...], ... }
   --------------------------------------------------------------------- */
function ysGroupByCategory(list) {
  const groups = {};
  YOJANA_DB.categories.forEach((c) => (groups[c.id] = []));
  (list || YOJANA_DB.schemes).forEach((s) => { if (groups[s.category]) groups[s.category].push(s); });
  return groups;
}
