/**
 * SIGEL Web Audit order form backend + CRM export endpoint.
 *
 * What this does:
 * - doPost(e): receives orders from the website form and writes them into Google Sheets.
 * - sends internal notification e-mail to NOTIFY_EMAIL.
 * - doGet(e): 
 *    - without action: health check
 *    - with ?action=orders&token=... : exports orders as JSON for SIGEL CRM / invoicing lab.
 *
 * Deployment:
 * 1. Deploy as Web app.
 * 2. Execute as: Me
 * 3. Who has access: Anyone
 * 4. Copy /exec URL into website FORM_ENDPOINT for doPost.
 * 5. For CRM import use:
 *    https://script.google.com/macros/s/DEPLOYMENT_ID/exec?action=orders
 *    and set the same token in CRM settings.
 */

function myFunction() {}

/* =========================
   BASIC SETTINGS
========================= */

const SHEET_ID = "1fQcEAnoB4OCjLCuJ1CCJkquQpjiQLvT51Z_h5hBQN9I";
const SHEET_NAME = "SIGEL Web Audit Orders";
const NOTIFY_EMAIL = "sigelsro@gmail.com";

/**
 * CRM export token is read from Script Properties (Project Settings -> Script Properties -> EXPORT_TOKEN),
 * so it is not stored in the code / public repository. Put the same token into CRM import settings.
 * Without the property the export is disabled.
 */
const EXPORT_TOKEN = PropertiesService.getScriptProperties().getProperty("EXPORT_TOKEN") || "";

/**
 * Discount coupons live in Script Properties (COUPONS), never in the public repo or the website code.
 * Format: CODE=PERCENT separated by semicolons, optionally with a last valid day (Prague time):
 *   KOD1=20;KOD2=10@2026-12-31
 * After that day the code is treated as invalid. The server alone decides the discount:
 * the website only shows a preview.
 */
const LIST_PRICES = { CZK: 4980, EUR: 199 };

/** One order may cover several websites, each its own Single report (keep in sync with order_max_sites in src/site.yaml). */
const ORDER_MAX_SITES = 5;

/**
 * Websites of an order: the form sends `websites` (array) and `website` (the same list joined by " | ").
 * Duplicates are dropped; the count decides the price, so it is computed here, not taken from the request.
 */
function orderWebsites_(payload) {
  let list = Array.isArray(payload.websites) ? payload.websites : String(payload.website || "").split("|");
  const seen = {};
  const out = [];
  list.forEach(function (raw) {
    const url = String(raw || "").trim();
    if (!url) return;
    const key = url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
    if (seen[key]) return;
    seen[key] = true;
    out.push(url);
  });
  return out.slice(0, ORDER_MAX_SITES);
}

function couponPercent_(rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return 0;
  const table = PropertiesService.getScriptProperties().getProperty("COUPONS") || "";
  const today = Utilities.formatDate(new Date(), "Europe/Prague", "yyyy-MM-dd");
  for (const pair of table.split(";")) {
    const parts = pair.split("=");
    if (parts.length !== 2 || parts[0].trim().toUpperCase() !== code) continue;
    const [percentText, lastDay] = parts[1].trim().split("@");
    const percent = Number(percentText);
    if (!(percent > 0 && percent < 100)) continue;
    if (lastDay && today > lastDay.trim()) continue; // ISO dates compare correctly as text
    return percent;
  }
  return 0;
}

function discounted_(amount, percent) {
  return Math.round(amount * (100 - percent) / 100);
}

/** Same text format the website sends ("4 980 Kč", "199 €"), so sheet rows and the CRM import stay uniform. */
function priceText_(amount, currency) {
  const digits = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return currency === "EUR" ? digits + " €" : digits + " Kč";
}

/** Non-order requests from the website (e.g. Company Intelligence inquiries) go to their own sheet. */
const INQUIRY_SHEET_NAME = "SIGEL Inquiries";

/**
 * Main order columns.
 * Keep these stable because existing website submissions use them.
 */
const HEADERS = [
  "id",
  "createdAt",
  "createdAtUtc",
  "createdAtLocal",
  "timezone",
  "language",
  "customerType",
  "status",
  "paymentStatus",
  "deliveryStatus",
  "website",
  "company",
  "ico",
  "dic",
  "billing",
  "contactPerson",
  "email",
  "phone",
  "reportLanguage",
  "currency",
  "price",
  "note",
  "termsConsent",
  "privacyConsent",
  "source",

  // Discount coupon (added later; appended to existing sheets by ensureHeaders_).
  "coupon",
  "discountPercent",
  "priceBeforeDiscount",

  // Several websites in one order (added later; appended by ensureHeaders_).
  "websiteCount",

  // CRM/import helper columns. Existing rows can stay empty.
  "crmImportedAt",
  "crmImportStatus",
  "crmNote"
];

/* =========================
   WEBSITE FORM RECEIVER
========================= */

function doPost(e) {
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");

    // Honeypot field filled by bots: accept silently, store nothing.
    if (payload.website_extra) {
      return json_({ ok: true, id: payload.id || "" });
    }

    if (payload.kind === "inquiry") {
      return handleInquiry_(payload);
    }

    if (payload.kind === "newsletter") {
      return json_(handleNewsletter_(payload));
    }

    const normalized = normalizeIncomingPayload_(payload);

    const sheet = getOrCreateSheet_();
    ensureHeaders_(sheet);

    const headers = getHeaders_(sheet);
    const row = headers.map((key) => normalized[key] ?? "");

    sheet.appendRow(row);

    sendNotification_(normalized);

    return json_({
      ok: true,
      id: normalized.id || "",
      message: "Order received"
    });

  } catch (err) {
    return json_({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}

/* =========================
   NEWSLETTER SIGN-UPS
   The web can only append a sign-up here; nothing in this script reads the list back out.
========================= */

const NEWSLETTER_SHEET_NAME = "SIGEL Newsletter";
const NEWSLETTER_HEADERS = ["receivedAt", "email", "lang", "page", "source", "consentText"];

function handleNewsletter_(payload) {
  const email = String(payload.email || "").trim().toLowerCase().slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { ok: false, error: "invalid_email" };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let sheet = ss.getSheetByName(NEWSLETTER_SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(NEWSLETTER_SHEET_NAME);
      sheet.getRange(1, 1, 1, NEWSLETTER_HEADERS.length).setValues([NEWSLETTER_HEADERS]);
      sheet.setFrozenRows(1);
    }

    const last = sheet.getLastRow();
    if (last > 1) {
      const known = sheet.getRange(2, 2, last - 1, 1).getValues()
        .some((r) => String(r[0] || "").trim().toLowerCase() === email);
      if (known) return { ok: true, already: true };
    }

    const clip = (v, n) => String(v || "").trim().slice(0, n);
    sheet.appendRow([
      Utilities.formatDate(new Date(), "Europe/Prague", "yyyy-MM-dd HH:mm:ss"),
      email,
      clip(payload.lang, 8),
      clip(payload.page, 300),
      clip(payload.source, 20),
      clip(payload.consentText, 600)
    ]);
    return { ok: true, already: false };
  } finally {
    lock.releaseLock();
  }
}

/* =========================
   INQUIRIES (not orders)
========================= */

function handleInquiry_(payload) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(INQUIRY_SHEET_NAME) || ss.insertSheet(INQUIRY_SHEET_NAME);
  const row = Object.assign({ receivedAt: new Date().toISOString() }, payload);
  delete row.website_extra;

  const lastColumn = sheet.getLastColumn();
  const headers = lastColumn ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map((h) => String(h || "").trim()) : [];
  const added = Object.keys(row).filter((k) => headers.indexOf(k) === -1);
  if (added.length) {
    sheet.getRange(1, headers.length + 1, 1, added.length).setValues([added]);
    sheet.setFrozenRows(1);
  }
  const allHeaders = headers.concat(added);
  sheet.appendRow(allHeaders.map((h) => (row[h] === undefined || row[h] === null) ? "" : row[h]));

  if (NOTIFY_EMAIL) {
    const body = Object.keys(row).map((k) => `${k}: ${row[k]}`).join("\n");
    MailApp.sendEmail(NOTIFY_EMAIL, `Nová poptávka SIGEL: ${payload.product || ""} ${payload.ico || ""}`, body);
  }

  return json_({ ok: true, id: payload.id || "", message: "Inquiry received" });
}

/* =========================
   ARES LOOKUP (order form autofill)
   Public, read-only proxy for one Czech company ID; results cached for 6 hours.
========================= */

function aresLookup_(rawIco) {
  const ico = String(rawIco || "").replace(/\s+/g, "");
  if (!/^\d{8}$/.test(ico)) {
    return { ok: false, error: "invalid_ico" };
  }

  const cache = CacheService.getScriptCache();
  const cached = cache.get("ares:" + ico);
  if (cached) return JSON.parse(cached);

  const response = UrlFetchApp.fetch(
    "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/" + ico,
    { muteHttpExceptions: true, headers: { Accept: "application/json" } }
  );
  const code = response.getResponseCode();

  let result;
  if (code === 404 || code === 400) {
    result = { ok: true, found: false };
  } else if (code === 200) {
    const data = JSON.parse(response.getContentText());
    const sidlo = data.sidlo || {};
    result = {
      ok: true,
      found: true,
      ico: ico,
      company: data.obchodniJmeno || "",
      dic: data.dic || "",
      address: sidlo.textovaAdresa || ""
    };
  } else {
    return { ok: false, error: "ares_http_" + code };
  }

  cache.put("ares:" + ico, JSON.stringify(result), 6 * 60 * 60);
  return result;
}

const ARES_LOG_SHEET_NAME = "SIGEL ARES Lookups";

/**
 * Permanent record of company IDs typed into the order form, also when no order is sent.
 * Every lookup adds a row, including repeats and IDs that ARES does not know.
 * A failing log must not break the autofill.
 */
function logAresLookup_(rawIco, result) {
  const ico = String(rawIco || "").replace(/\s+/g, "");
  if (!/^\d{8}$/.test(ico)) return;
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let sheet = ss.getSheetByName(ARES_LOG_SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(ARES_LOG_SHEET_NAME);
      sheet.appendRow(["timestamp", "ico", "company"]);
      sheet.setFrozenRows(1);
    }
    const company = result && result.found ? result.company : "(v ARES nenájdené)";
    // the apostrophe keeps leading zeros of the IČO
    sheet.appendRow([new Date(), "'" + ico, company]);
  } catch (err) {
    console.error("ARES log failed: " + err);
  }
}

const MAILTEST_LOG_SHEET_NAME = "SIGEL Mail Tests";
const MAILTEST_STATES = ["ok", "warn", "bad", "unknown"];

/**
 * One row for every domain tested by the free e-mail check on /spf-dkim-dmarc/.
 * Only the domain, the four outcomes and the time; anything else is dropped.
 */
function logMailTest_(params) {
  const domain = String(params.domain || "").toLowerCase();
  if (domain.length > 253 || !/^([a-z0-9_]([a-z0-9_-]*[a-z0-9])?\.)+[a-z][a-z0-9-]+$/.test(domain)) {
    return { ok: false, error: "invalid_domain" };
  }
  const state = function (value) { return MAILTEST_STATES.indexOf(value) >= 0 ? value : ""; };

  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sheet = ss.getSheetByName(MAILTEST_LOG_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(MAILTEST_LOG_SHEET_NAME);
    sheet.appendRow(["timestamp", "domain", "spf", "dmarc", "dkim", "dnssec"]);
    sheet.setFrozenRows(1);
  }
  sheet.appendRow([new Date(), domain, state(params.spf), state(params.dmarc), state(params.dkim), state(params.dnssec)]);
  return { ok: true };
}

/* =========================
   CRM EXPORT ENDPOINT
========================= */

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || "").trim();

    if (action === "ares") {
      const found = aresLookup_(params.ico);
      logAresLookup_(params.ico, found);
      return json_(found);
    }

    if (action === "mailtest") {
      return json_(logMailTest_(params));
    }

    if (action === "coupon") {
      const percent = couponPercent_(params.code);
      return json_({ ok: true, valid: percent > 0, code: String(params.code || "").trim().toUpperCase(), percent: percent });
    }

    if (action === "orders") {
      if (!EXPORT_TOKEN || params.token !== EXPORT_TOKEN) {
        return json_({
          ok: false,
          error: "unauthorized"
        });
      }

      const orders = readOrdersForCrm_();

      return json_({
        ok: true,
        count: orders.length,
        orders: orders
      });
    }

    return json_({
      ok: true,
      service: "SIGEL Web Audit Orders",
      message: "Web app is alive",
      time: new Date().toISOString()
    });

  } catch (err) {
    return json_({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}

/* =========================
   SHEET HELPERS
========================= */

function getOrCreateSheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }

  return sheet;
}

function ensureHeaders_(sheet) {
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    return;
  }

  // Read only the columns the sheet really has; reading HEADERS.length columns would count
  // not-yet-existing columns as empty headers and leave a gap before the appended ones.
  const existing = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map((h) => String(h || "").trim());

  if (!existing.some(Boolean)) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    return;
  }

  const missing = HEADERS.filter((h) => existing.indexOf(h) === -1);

  if (missing.length > 0) {
    let lastNamed = existing.length;
    while (lastNamed > 0 && !existing[lastNamed - 1]) lastNamed--;
    sheet.getRange(1, lastNamed + 1, 1, missing.length).setValues([missing]);
  }

  sheet.setFrozenRows(1);
}

function getHeaders_(sheet) {
  // One entry per real column, empty ones included, so a row built from it lines up with the columns.
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map((h) => String(h || "").trim());
}

/* =========================
   NORMALIZATION
========================= */

function normalizeIncomingPayload_(payload) {
  const now = new Date();

  const normalized = Object.assign({}, payload);

  if (!normalized.id) {
    normalized.id = "SIGEL-" + Utilities.formatDate(now, "Europe/Prague", "yyyyMMdd-HHmmss") + "-" + Math.floor(Math.random() * 10000);
  }

  if (!normalized.createdAt) {
    normalized.createdAt = now.toISOString();
  }

  if (!normalized.createdAtUtc) {
    normalized.createdAtUtc = now.toISOString();
  }

  if (!normalized.createdAtLocal) {
    normalized.createdAtLocal = Utilities.formatDate(now, "Europe/Prague", "yyyy-MM-dd HH:mm:ss");
  }

  if (!normalized.timezone) {
    normalized.timezone = "Europe/Prague";
  }

  if (!normalized.status) {
    normalized.status = "new_order";
  }

  if (!normalized.paymentStatus) {
    normalized.paymentStatus = "invoice_pending";
  }

  if (!normalized.deliveryStatus) {
    normalized.deliveryStatus = "waiting_for_payment";
  }

  if (!normalized.source) {
    normalized.source = "sigel-web-order-form";
  }

  if (!normalized.currency) {
    normalized.currency = detectCurrency_(normalized);
  }

  if (!normalized.language) {
    normalized.language = normalized.currency === "EUR" ? "en" : "cs";
  }

  // Price is set here from the list price and the number of websites, so a tampered request cannot change it.
  const websites = orderWebsites_(normalized);
  normalized.website = websites.join(" | ");
  normalized.websiteCount = Math.max(1, websites.length);
  delete normalized.websites;
  delete normalized.priceCalc;
  const listAmount = (LIST_PRICES[normalized.currency] || LIST_PRICES.CZK) * normalized.websiteCount;
  const couponCode = String(normalized.coupon || "").trim().toUpperCase();
  const percent = couponPercent_(couponCode);
  normalized.coupon = couponCode ? (percent ? couponCode : couponCode + " (neplatný)") : "";
  normalized.discountPercent = percent || "";
  normalized.priceBeforeDiscount = percent ? priceText_(listAmount, normalized.currency) : "";
  normalized.price = priceText_(percent ? discounted_(listAmount, percent) : listAmount, normalized.currency);

  if (!normalized.reportLanguage) {
    normalized.reportLanguage = normalized.language === "en" ? "EN" : "CZ/SK";
  }

  return normalized;
}

function detectCurrency_(payload) {
  const currency = String(payload.currency || "").trim().toUpperCase();

  if (currency === "EUR" || currency === "CZK") {
    return currency;
  }

  const price = String(payload.price || "").toUpperCase();

  if (price.indexOf("EUR") !== -1 || price.indexOf("€") !== -1) {
    return "EUR";
  }

  return "CZK";
}

/* =========================
   CRM EXPORT NORMALIZATION
========================= */

function readOrdersForCrm_() {
  const sheet = getOrCreateSheet_();
  ensureHeaders_(sheet);

  const values = sheet.getDataRange().getValues();

  if (!values || values.length < 2) {
    return [];
  }

  const headers = values[0].map((h) => String(h || "").trim());
  const orders = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const raw = {};
    let hasValue = false;

    headers.forEach((header, i) => {
      if (!header) return;

      const value = normalizeCell_(row[i]);

      if (value !== "" && value !== null && value !== undefined) {
        hasValue = true;
      }

      raw[header] = value;
    });

    if (!hasValue) continue;

    orders.push(normalizeOrderForCrm_(raw, r + 1));
  }

  return orders;
}

function normalizeOrderForCrm_(raw, sheetRowNumber) {
  const currency = detectCurrency_(raw);
  const language = normalizeLanguage_(raw.language, currency);
  const reportLanguage = String(raw.reportLanguage || (language === "en" ? "EN" : "CZ/SK")).trim();

  const priceAmount = parsePriceAmount_(raw.price, currency);

  return {
    // Primary identity
    orderId: raw.id || ("SHEET-ROW-" + sheetRowNumber),
    id: raw.id || ("SHEET-ROW-" + sheetRowNumber),
    source: raw.source || "google_sheets",
    sheetRow: sheetRowNumber,

    // Time
    createdAt: raw.createdAt || "",
    createdAtUtc: raw.createdAtUtc || "",
    createdAtLocal: raw.createdAtLocal || "",
    timezone: raw.timezone || "",

    // Language / currency
    language: language,
    documentLanguage: language === "en" ? "EN" : "CZ",
    reportLanguage: reportLanguage,
    currency: currency,

    // Customer
    customerType: raw.customerType || "company",
    company: raw.company || "",
    name: raw.company || "",
    contactPerson: raw.contactPerson || "",
    email: raw.email || "",
    phone: raw.phone || "",

    // Audit target
    website: raw.website || "",
    url: raw.website || "",
    websites: String(raw.website || "").split("|").map(function (u) { return u.trim(); }).filter(String),
    websiteCount: Number(raw.websiteCount) || 1,

    // Billing
    ico: raw.ico || "",
    dic: raw.dic || "",
    billing: raw.billing || "",

    // Pricing
    price: raw.price || (currency === "EUR" ? "199" : "4980"),
    priceAmount: priceAmount,
    priceLabel: formatPriceLabel_(priceAmount, currency),
    coupon: raw.coupon || "",
    discountPercent: raw.discountPercent || "",
    priceBeforeDiscount: raw.priceBeforeDiscount || "",

    // Notes and consent
    note: raw.note || "",
    termsConsent: raw.termsConsent || "",
    privacyConsent: raw.privacyConsent || "",

    // Statuses
    status: raw.status || "new_order",
    paymentStatus: raw.paymentStatus || "invoice_pending",
    deliveryStatus: raw.deliveryStatus || "waiting_for_payment",

    // CRM state, if later used
    crmImportedAt: raw.crmImportedAt || "",
    crmImportStatus: raw.crmImportStatus || "",
    crmNote: raw.crmNote || "",

    // Original row data for debugging/mapping
    raw: raw
  };
}

function normalizeLanguage_(value, currency) {
  const lang = String(value || "").trim().toLowerCase();

  if (lang === "en" || lang === "eng" || lang === "english") {
    return "en";
  }

  if (lang === "cs" || lang === "cz" || lang === "sk" || lang === "cz/sk") {
    return "cs";
  }

  return currency === "EUR" ? "en" : "cs";
}

function normalizeCell_(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value === null || value === undefined) {
    return "";
  }

  return value;
}

function parsePriceAmount_(price, currency) {
  if (typeof price === "number") return price;

  const text = String(price || "").trim();

  if (!text) {
    return currency === "EUR" ? 199 : 4980;
  }

  const normalized = text
    .replace(/\s/g, "")
    .replace("Kč", "")
    .replace("CZK", "")
    .replace("€", "")
    .replace("EUR", "")
    .replace(",", ".");

  const parsed = Number(normalized);

  if (isNaN(parsed)) {
    return currency === "EUR" ? 199 : 4980;
  }

  return parsed;
}

function formatPriceLabel_(amount, currency) {
  if (currency === "EUR") {
    return amount.toFixed(2) + " EUR";
  }

  return amount.toFixed(2) + " CZK";
}

/* =========================
   NOTIFICATION E-MAIL
========================= */

function sendNotification_(payload) {
  if (!NOTIFY_EMAIL || NOTIFY_EMAIL.includes("PASTE_")) return;

  const subject = `Nová objednávka SIGEL Web Audit: ${payload.company || payload.email || payload.website || ""}`;

  const body = [
    "Nová objednávka SIGEL Web Audit",
    "",
    `ID: ${payload.id || ""}`,
    `Čas: ${payload.createdAtLocal || payload.createdAt || ""}`,
    `Jazyk webu/formuláře: ${payload.language || ""}`,
    `Typ objednatele: ${payload.customerType || ""}`,
    `Web${Number(payload.websiteCount) > 1 ? "y (" + payload.websiteCount + ")" : ""}: ${payload.website || ""}`,
    `Firma / jméno: ${payload.company || ""}`,
    `IČO: ${payload.ico || ""}`,
    `DIČ: ${payload.dic || ""}`,
    `Fakturační adresa: ${payload.billing || ""}`,
    `Kontaktní osoba: ${payload.contactPerson || ""}`,
    `E-mail: ${payload.email || ""}`,
    `Telefon: ${payload.phone || ""}`,
    `Jazyk reportu: ${payload.reportLanguage || ""}`,
    `Cena: ${payload.price || ""} ${payload.currency || ""}`,
    `Slevový kód: ${payload.coupon ? payload.coupon + (payload.discountPercent ? " (−" + payload.discountPercent + " %, původně " + payload.priceBeforeDiscount + ")" : "") : "—"}`,
    "",
    "Poznámka:",
    payload.note || "—",
    "",
    `Status: ${payload.status || "new_order"}`,
    `Platba: ${payload.paymentStatus || "invoice_pending"}`,
    `Dodání: ${payload.deliveryStatus || "waiting_for_payment"}`
  ].join("\n");

  MailApp.sendEmail(NOTIFY_EMAIL, subject, body);
}

/* =========================
   JSON RESPONSE
========================= */

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* =========================
   MANUAL TEST
========================= */

function testWrite() {
  const now = new Date();

  const payload = {
    id: "TEST-" + now.getTime(),
    createdAt: now.toISOString(),
    createdAtUtc: now.toISOString(),
    createdAtLocal: Utilities.formatDate(now, "Europe/Prague", "yyyy-MM-dd HH:mm:ss"),
    timezone: "Europe/Prague",
    language: "cs",
    customerType: "company",
    status: "new_order",
    paymentStatus: "invoice_pending",
    deliveryStatus: "waiting_for_payment",
    website: "https://sigel-industries.com",
    company: "Test objednávka",
    ico: "",
    dic: "",
    billing: "Testovací fakturační adresa",
    contactPerson: "Daniel Hajduk",
    email: "test@example.com",
    phone: "",
    reportLanguage: "CZ/SK",
    currency: "CZK",
    price: "4 980 Kč",
    note: "Ruční test z Apps Scriptu",
    termsConsent: true,
    privacyConsent: true,
    source: "manual-test"
  };

  const normalized = normalizeIncomingPayload_(payload);
  const sheet = getOrCreateSheet_();
  ensureHeaders_(sheet);

  const headers = getHeaders_(sheet);
  const row = headers.map((key) => normalized[key] ?? "");

  sheet.appendRow(row);
  sendNotification_(normalized);
}

/**
 * Manual test of the ARES lookup. Run it once from the editor: it also triggers the
 * authorization prompt for UrlFetchApp ("Connect to an external service").
 */
function testAres() {
  Logger.log(JSON.stringify(aresLookup_("17428432")));
}
