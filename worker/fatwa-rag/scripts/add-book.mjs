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
 * يقبل الملف أحد شكلين:
 *   1) تصدير fatwa-rag:  { "source_metadata": {...}, "records": [...] }
 *   2) مصفوفة سجلات:      [ { "question": "...", "answer": "...", ... } ]
 *
 * الحقول المطلوبة في كل سجل: question و answer و type.
 * حقل source يأتي من source_metadata أو من السجل نفسه، ويُستخدم للتوثيق
 * ولتحديد الكتاب في الواجهة.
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

const topMetadata = input && !Array.isArray(input) ? input.source_metadata : null;
const incoming = Array.isArray(input)
  ? input
  : Array.isArray(input.records)
    ? input.records
    : Array.isArray(input.fatwas)
      ? input.fatwas
      : null;

if (!incoming) {
  console.error("تعذّر قراءة الملف: توقّعت { source_metadata, records } أو مصفوفة سجلات.");
  process.exit(1);
}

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
  normalizeSource(incoming.find((record) => record.source)?.source);
if (!firstSource) {
  console.error("لا يوجد مصدر: أضف source_metadata أو source في السجلات.");
  process.exit(1);
}

const prefix = flags.has("prefix")
  ? String(flags.get("prefix"))
  : firstSource.volume
    ? `vol${firstSource.volume}`
    : `book${hash(firstSource.book_title)}`;

const replaceBook = Boolean(flags.get("replace-book"));
const dryRun = Boolean(flags.get("dry-run"));
/** العالم صاحب الكتاب: يُستخدم لتصفية الإجابات في واجهة المحادثة. */
const scholar = flags.has("scholar") ? String(flags.get("scholar")).trim() : null;

// ملفات قديمة قد تنقصها بيانات المؤلف؛ نكملها من الكتاب المسجّل نفسه.
const knownAuthor = books.find(
  (book) => bookKey(book) === bookKey(firstSource)
)?.author;
if (!firstSource.author && knownAuthor) firstSource.author = knownAuthor;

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
  let id = raw.id ? String(raw.id) : `${prefix}_q${String(index + 1).padStart(2, "0")}`;
  const previousWithId = byId.get(id);
  const sameBookUpdate =
    previousWithId && sourceOf(previousWithId) === bookKey(source);
  if (raw.id && !sameBookUpdate && !id.startsWith(`${prefix}_`)) {
    id = `${prefix}_${id}`;
  }

  const record = {
    id,
    question_number: raw.question_number ?? null,
    type: raw.type,
    question,
    answer: raw.answer,
    footnotes: Array.isArray(raw.footnotes) ? raw.footnotes : [],
    metadata: raw.metadata ?? {},
    source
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
  scholar: scholar ?? existingBook?.scholar ?? null
};
if (existingBook) Object.assign(existingBook, bookEntry);
else books.push(bookEntry);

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
