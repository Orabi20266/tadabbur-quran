#!/usr/bin/env node
/**
 * إضافة كتاب فتاوى إلى خدمة تدبر.
 *
 * الاستخدام:
 *   node scripts/add-book.mjs path/to/book.json
 *   node scripts/add-book.mjs path/to/book.json --prefix=vol1
 *   node scripts/add-book.mjs path/to/book.json --scope-roots="دع,امر,معروف"
 *   node scripts/add-book.mjs path/to/book.json --scholar=ibn-uthaymeen
 *   node scripts/add-book.mjs path/to/book.json --replace-book
 *   node scripts/add-book.mjs path/to/book.json --dry-run
 *
 * يقبل الملف أحد الأشكال:
 *   1) تصدير fatwa-rag:  { "source_metadata": {...}, "records": [...] }
 *   2) مصفوفة سجلات:      [ { "question": "...", "answer": "...", ... } ]
 *   3) تصدير فصول البحوث:  { "book": "...", "chapter": "...", "fatwas": [...] }
 *                        وقد يحمل السجل `answer_summary` بدل `answer`.
 *
 * الحقول المطلوبة في كل سجل: سؤال أو عنوان، ونصّ جواب (`answer` أو
 * `answer_summary`)؛ و`type` اختياري يُفترض «فتوى». حقل `source` يأتي من
 * `source_metadata` أو من عنوان `book` أو من السجل نفسه، ويُستخدم للتوثيق
 * ولتحديد الكتاب في الواجهة. يُشتقّ العالم من اسم الكتاب إن لم يُمرّر
 * `--scholar`، ويُضاف صراحةً إلى كل سجل، وتُرتّب البيانات عند كل كتابة
 * بحسب العالم ثم الكتاب ثم المجلد ثم رقم السؤال.
 *
 * السكربت لا يحذف شيئاً افتراضياً: يضيف الجديد ويحدّث السجل نفسه بالمعرّف
 * نفسه، ويفشل إن تعارض معرّف مع كتاب آخر حتى لا تختلط المصادر.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_FILE = path.join(ROOT, "data", "fatwas.json");
const BOOKS_FILE = path.join(ROOT, "data", "books.json");

const args = process.argv.slice(2);
const inputArg = args.find((arg) => !arg.startsWith("--"));
const flags = new Map(
  args
    .filter((arg) => arg.startsWith("--"))
    .map((arg) => {
      const [key, ...rest] = arg.replace(/^--/, "").split("=");
      return [key, rest.join("=") || true];
    })
);

if (!inputArg) {
  console.error("الاستخدام: node scripts/add-book.mjs path/to/book.json [خيارات]");
  process.exit(1);
}

const inputPath = path.resolve(process.cwd(), inputArg);
const input = JSON.parse(fs.readFileSync(inputPath, "utf8"));
const existing = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
const books = JSON.parse(fs.readFileSync(BOOKS_FILE, "utf8"));

const incomingRaw = Array.isArray(input)
  ? input
  : Array.isArray(input?.records)
    ? input.records
    : Array.isArray(input?.fatwas)
      ? input.fatwas
      : null;

if (!incomingRaw) {
  console.error(
    "تعذّر قراءة الملف: توقّعت { source_metadata, records } أو { book, fatwas } أو مصفوفة سجلات."
  );
  process.exit(1);
}

function parseNumber(value) {
  const text = String(value ?? "").replace(/[٠-٩]/g, (digit) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))
  );
  const number = Number.parseInt(text, 10);
  return Number.isNaN(number) ? null : number;
}

function parsePages(value) {
  if (Array.isArray(value)) {
    return value.map(parseNumber).filter((page) => page !== null);
  }
  return String(value ?? "")
    .split(/[–—-]/)
    .map(parseNumber)
    .filter((page) => page !== null);
}

/** بناء بيانات المصدر من ملفات تكتب اسم الكتاب ورقم المجلد في العنوان. */
function sourceFromBook(book, chapter) {
  const title = String(book || "").trim();
  if (!title) return null;
  const match = title.match(/المجلد\s+([٠-٩0-9]+|الأول|الثاني|الثالث|الرابع)/u);
  const named = { الأول: 1, الثاني: 2, الثالث: 3, الرابع: 4 };
  const volume = match ? (named[match[1]] ?? parseNumber(match[1])) : null;
  const bookTitle = title
    .replace(/\s*[-–—]?\s*المجلد\s+[^()]*\([^)]*\)\s*$/u, "")
    .replace(/\s*\(المجلد\s+[^)]*\)\s*/u, "")
    .replace(/\s*[-–—]?\s*المجلد\s+[^()]*$/u, "")
    .trim();
  let author = null;
  if (/العثيمين/u.test(title)) author = "الشيخ محمد بن صالح العثيمين";
  else if (/تيمية/u.test(title)) author = "تقي الدين أحمد بن تيمية";
  else if (/زاد المستقنع/u.test(title)) {
    author = "شرف الدين أبو النجا موسى بن أحمد الحجاوي";
  }
  return { book_title: bookTitle || title, author, volume, volume_title: chapter || null };
}

/** إسناد السجل إلى عالمه من اسم الكتاب أو المؤلف، لا من اسم المجلد. */
function inferScholar(source) {
  const text = `${source?.book_title || ""} ${source?.author || ""}`;
  if (/العثيمين/u.test(text)) return "ibn-uthaymeen";
  if (/تيمية/u.test(text)) return "ibn-taymiyyah";
  if (/الألباني|أبي ناصر/u.test(text)) return "albani";
  if (/ابن باز|عبد العزيز بن باز/u.test(text)) return "ibn-baz";
  if (/زاد المستقنع/u.test(text)) return "zad";
  return null;
}

/** توحيد أشكال السجلات القادمة من ملفات الفصول والملفات القديمة. */
function normalizeRaw(raw, input, firstSource) {
  const out = { ...raw };
  if (!out.answer && out.answer_summary) {
    out.answer = out.answer_summary;
    out.metadata = { ...(out.metadata || {}) };
    if (!out.metadata.note) out.metadata.note = "ملخص من المصدر";
  }
  if (!out.type) out.type = "فتوى";
  if (out.number !== undefined && out.question_number === undefined) {
    out.question_number = out.number;
  }
  const metadata = { ...(out.metadata || {}) };
  if (!metadata.section && (out.chapter || input?.chapter)) {
    metadata.section = out.chapter || input.chapter;
  }
  if (!metadata.subsection && (out.part || input?.part)) {
    metadata.subsection = out.part || input.part;
  }
  if (!metadata.book_pages) {
    const pages = parsePages(out.pages ?? input?.pages);
    if (pages.length) metadata.book_pages = pages;
  }
  if (out.title && !metadata.title) metadata.title = out.title;
  if (Object.keys(metadata).length) out.metadata = metadata;
  if (!out.source) out.source = firstSource;
  return out;
}

const topMetadata = input && !Array.isArray(input)
  ? input.source_metadata || sourceFromBook(input.book, input.chapter)
  : null;

const scopeRoots = flags.has("scope-roots")
  ? String(flags.get("scope-roots"))
      .split(",")
      .map((root) => root.trim())
      .filter(Boolean)
  : Array.isArray(input?.scope_roots)
    ? input.scope_roots
    : null;

function hash(text) {
  return crypto.createHash("sha1").update(String(text)).digest("hex").slice(0, 6);
}

function slug(text) {
  return String(text)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
}

function bookKey(source) {
  return `${source?.book_title || ""}||${source?.volume ?? ""}`;
}

function normalizeSource(source) {
  if (!source || !source.book_title) return null;
  return {
    book_title: source.book_title,
    author: source.author ?? null,
    volume: source.volume ?? null,
    volume_title: source.volume_title ?? null
  };
}

/**
 * بعض ملفات الكتب (متون الفقه، ومجاميع الفتاوى القديمة) لا تحمل سؤالاً
 * مستقلاً: المقطع عنوان باب أو فصل داخل الجواب. لا نخترع سؤالاً؛ نأخذ
 * عنواناً موجوداً فعلاً في الملف، بالترتيب:
 *   1) السؤال الأصلي (raw.question) إن وُجد
 *   2) عنوان داخل metadata (title/question)
 *   3) اسم الباب/الفصل (metadata.section)
 *   4) أول سطر من الجواب
 *   5) نوع المقطع
 * وهذا العنوان يُستخدم للعرض ولترجيح البحث، وليس نصّ سؤال منسوب للمؤلف.
 */
function deriveQuestion(raw) {
  const candidates = [
    // السؤال الأصلي إن كان الملف يحمله؛ لا يُستبدل بعنوان الباب.
    raw.question,
    raw.metadata?.title,
    raw.metadata?.question,
    raw.metadata?.section,
    typeof raw.answer === "string"
      ? raw.answer.split("\n").map((line) => line.trim()).find(Boolean)
      : null,
    raw.type
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const text = candidate.replace(/\s+/g, " ").trim();
    if (!text) continue;
    return text.length > 200 ? `${text.slice(0, 199).trim()}…` : text;
  }
  return "";
}

const firstSource =
  normalizeSource(topMetadata) ||
  normalizeSource(incomingRaw.find((record) => record.source)?.source);
if (!firstSource) {
  console.error("لا يوجد مصدر: أضف source_metadata أو source في السجلات.");
  process.exit(1);
}

/** توحيد كل سجل مرة واحدة، ثم استخدامه في الإضافة والترتيب. */
const incoming = incomingRaw.map((raw) => normalizeRaw(raw, input, firstSource));

const prefix = flags.has("prefix")
  ? String(flags.get("prefix"))
  : firstSource.volume
    ? `vol${firstSource.volume}`
    : `book${hash(firstSource.book_title)}`;

const replaceBook = Boolean(flags.get("replace-book"));
const dryRun = Boolean(flags.get("dry-run"));
/** العالم صاحب الكتاب: يُستخدم لتصفية الإجابات في واجهة المحادثة. */
const explicitScholar = flags.has("scholar") ? String(flags.get("scholar")).trim() : null;

// ملفات قديمة قد تنقصها بيانات المؤلف أو العالم؛ نكملها من الكتاب المسجّل نفسه.
const knownBook = books.find((book) => bookKey(book) === bookKey(firstSource));
if (!firstSource.author && knownBook?.author) firstSource.author = knownBook.author;
const resolvedScholar =
  explicitScholar || inferScholar(firstSource) || knownBook?.scholar || null;
if (!resolvedScholar) {
  console.warn("تنبيه: لم يُحدَّد العالم؛ مرّر --scholar=<key> لتصفية الإجابات به.");
}

const byId = new Map(existing.map((record) => [record.id, record]));
const sourceOf = (record) => bookKey(record.source);

if (replaceBook) {
  const key = bookKey(firstSource);
  for (let index = existing.length - 1; index >= 0; index -= 1) {
    if (sourceOf(existing[index]) === key) existing.splice(index, 1);
  }
  byId.clear();
  for (const record of existing) byId.set(record.id, record);
}

let added = 0;
let updated = 0;

incoming.forEach((raw, index) => {
  if (!raw || typeof raw !== "object") return;
  if (!raw.answer || !raw.type) {
    throw new Error(`السجل رقم ${index + 1} ناقص: answer و type مطلوبان.`);
  }
  const question = deriveQuestion(raw);
  if (!question) {
    throw new Error(`السجل رقم ${index + 1} بلا عنوان ولا جواب يصلح للسؤال.`);
  }
  const source = normalizeSource(raw.source) || firstSource;
  // الملفات الفصلية تستخدم `number` بدل `id`؛ نعتمده حتى لا تتصادم
  // معرّفات الفصول المختلفة داخل المجلد نفسه.
  const naturalId = raw.id ?? raw.question_number ?? raw.number;
  let id =
    naturalId !== undefined && naturalId !== null && String(naturalId).trim()
      ? String(naturalId)
      : `${prefix}_q${String(index + 1).padStart(2, "0")}`;
  const previousWithId = byId.get(id);
  const sameBookUpdate =
    previousWithId && sourceOf(previousWithId) === bookKey(source);
  if (naturalId !== undefined && naturalId !== null && !sameBookUpdate && !id.startsWith(`${prefix}_`)) {
    id = `${prefix}_${id}`;
  }

  const record = {
    id,
    question_number: parseNumber(raw.question_number) ?? raw.question_number ?? null,
    type: raw.type,
    question,
    answer: raw.answer,
    footnotes: Array.isArray(raw.footnotes) ? raw.footnotes : [],
    metadata: raw.metadata ?? {},
    source,
    scholar: inferScholar(source) || resolvedScholar
  };

  const previous = byId.get(id);
  if (previous && sourceOf(previous) !== bookKey(source)) {
    throw new Error(
      `المعرّف «${id}» مستخدم لكتاب آخر. مرّر --prefix مختلفاً أو صحّح المعرّفات.`
    );
  }
  if (previous) {
    updated += 1;
    existing[existing.indexOf(previous)] = record;
  } else {
    added += 1;
    existing.push(record);
  }
  byId.set(id, record);
});

const existingBook = books.find((book) => bookKey(book) === bookKey(firstSource));
const bookEntry = {
  book_title: firstSource.book_title,
  author: firstSource.author ?? existingBook?.author ?? null,
  volume: firstSource.volume ?? existingBook?.volume ?? null,
  volume_title: firstSource.volume_title ?? existingBook?.volume_title ?? null,
  scope_roots: scopeRoots ?? existingBook?.scope_roots ?? [],
  scholar: resolvedScholar ?? existingBook?.scholar ?? null
};
if (existingBook) Object.assign(existingBook, bookEntry);
else books.push(bookEntry);

/**
 * ترتيب البيانات وفق أسماء العلماء: مجموعة لكل عالم بترتيب الظهور في
 * واجهة «اسأل»، ثم عنوان الكتاب، ثم المجلد، ثم رقم السؤال. هذا يجعل ملف
 * البيانات مقروءاً وقابلاً للمراجعة، ولا يغيّر نتائج البحث.
 */
const SCHOLAR_ORDER = [
  "ibn-uthaymeen",
  "ibn-taymiyyah",
  "albani",
  "ibn-baz",
  "zad"
];
const scholarRank = (record) => {
  const index = SCHOLAR_ORDER.indexOf(record.scholar || "");
  return index === -1 ? SCHOLAR_ORDER.length : index;
};
for (const record of existing) {
  if (record.scholar) continue;
  const owner =
    books.find((book) => bookKey(book) === bookKey(record.source)) || knownBook;
  record.scholar = owner?.scholar || inferScholar(record.source) || null;
}
existing.sort((a, b) => {
  const byScholar = scholarRank(a) - scholarRank(b);
  if (byScholar) return byScholar;
  const byBook = String(a.source?.book_title || "").localeCompare(
    String(b.source?.book_title || ""),
    "ar"
  );
  if (byBook) return byBook;
  const byVolume =
    (parseNumber(a.source?.volume) ?? 0) - (parseNumber(b.source?.volume) ?? 0);
  if (byVolume) return byVolume;
  const byNumber =
    (parseNumber(a.question_number) ?? Number.MAX_SAFE_INTEGER) -
    (parseNumber(b.question_number) ?? Number.MAX_SAFE_INTEGER);
  if (byNumber) return byNumber;
  return String(a.id).localeCompare(String(b.id), "en");
});

if (dryRun) {
  console.log(
    `[معاينة] إضافة ${added}، تحديث ${updated}، الإجمالي ${existing.length}، الكتب ${books.length}.`
  );
  console.log(`الكتاب: ${bookEntry.book_title} — ${bookEntry.volume_title || "بلا عنوان مجلد"}.`);
  console.log(`بادئة المعرّفات: ${prefix}.`);
  process.exit(0);
}

// ملف الفتاوى يبقى مضغوطاً كما كان لتقليل حجم الحزمة، والبيان مقروء.
fs.writeFileSync(DATA_FILE, JSON.stringify(existing));
fs.writeFileSync(BOOKS_FILE, `${JSON.stringify(books, null, 2)}\n`);

console.log(`تمّت الإضافة: ${added} جديد، ${updated} محدَّث.`);
console.log(`إجمالي الفتاوى: ${existing.length}، الكتب: ${books.length}.`);
console.log(`بادئة المعرّفات: ${prefix}.`);
console.log("أعد نشر العامل: npx wrangler deploy");
