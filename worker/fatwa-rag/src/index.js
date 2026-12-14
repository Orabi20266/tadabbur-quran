/**
 * خدمة fatwa-rag على Cloudflare Workers.
 *
 * نسخة خفيفة من مستودع fatwa-rag: تحمل الفتاوى داخل الحزمة (مجلد العثيمين ٢٧
 * ومجلد ابن تيمية ١ وزاد المستقنع)، فلا تحتاج اتصالاً بقاعدة البيانات وقت
 * التشغيل. الاسترجاع بالكلمات المفتاحية بعد تطبيع العربية، والإجابة:
 *   - إن وُجد متغيّر GEMINI_API_KEY: تُصاغ إجابة من أقرب الفتاوى (RAG).
 *   - وإلا: يُعاد نصّ أقرب فتوى كما هو مع بقية المصادر (يعمل دون أي مفتاح).
 *
 * العقد متوافق مع عميل التطبيق:
 *   GET  /health
 *   GET  /api/fatwas?page=&limit=&type=&section=
 *   GET  /api/fatwas/:id
 *   GET  /api/search?q=&limit=&scholar=
 *   POST /api/ask   {question, limit, scholar}
 *
 * `scholar` اختياري: `general` (أو غيابه) يبحث في كل الكتب، وأي مفتاح عالم
 * (`ibn-uthaymeen`, `ibn-taymiyyah`, `albani`, `ibn-baz`) يحصر البحث في كتبه.
 */

import FATWAS from "../data/fatwas.json";
import BOOKS from "../data/books.json";

const MAX_QUERY_LENGTH = 1000;
const DEFAULT_CHAT_MODEL = "gemini-3.5-flash";

const SYSTEM_INSTRUCTION = [
  "أنت باحث ومساعد فقهي أمين ومتخصص في عرض الفتاوى الشرعية المسترجعة.",
  "مهمتك صياغة إجابة واضحة باللغة العربية الفصحى بالاعتماد الحصري على النصوص المرجعية المقدمة.",
  "التزم بالمعنى المنقول دون زيادة أو استنباط أو إفتاء من عندك، ووثّق كل إجابة بذكر المرجع والمجلد ورقم السؤال وأرقام الصفحات.",
  "النصوص قد تكون متوناً فقهية أو أبواباً كاملة، والجواب قد يكون داخل نص الباب لا في عنوانه؛ فاقرأ النص كاملاً واستخرج منه ما يجيب عن السؤال ولو اختلفت صياغة السؤال عن عنوان الباب.",
  "إذا كان في النصوص ذكر للمسألة أو لبعض أحكامها فأجب منها، ولا تكتب لا أدري إلا إذا لم يكن في النصوص أي ذكر للمسألة.",
  "اكتب نصاً عربياً متصلاً بلا رموز تنسيق: لا تستخدم ** ولا # ولا --- ولا شرطات القوائم، ويمكنك الترقيم (١، ٢، ٣) عند الحاجة فقط.",
  "إذا لم تجد في النصوص ما يجيب عن السؤال، فاكتب فقط: لا أدري. ولا تذكر مصادر ولا تضيف شرحاً."
].join("\n");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400"
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS }
  });

// ---------------------------------------------------------------------------
// تطبيع العربية والاسترجاع بالكلمات المفتاحية
// ---------------------------------------------------------------------------

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

function normalize(text) {
  return String(text || "")
    .replace(DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const STOPWORDS = new Set([
  "من", "في", "على", "علي", "الى", "الي", "عن", "ان", "هل", "ما", "ماذا", "كيف", "متى",
  "اين", "لماذا", "هذا", "هذه", "ذلك", "التي", "الذي", "الذين", "هو", "هي",
  "هم", "انا", "نحن", "كان", "يكون", "قد", "لا", "لم", "لن", "او", "ثم", "بل",
  "مع", "بين", "كل", "بعض", "اي", "ايضا", "هناك", "عند", "عندما", "حتى", "اذا",
  "افعل", "يقول", "قال", "شي", "الله", "تعالى", "عز", "وجل",
  "فضيله", "الشيخ", "العثيمين", "فتوى", "فتاوي",
  // كلمات عناوين الكتب لا تميّز موضوعاً، فلا تُشترط في المطابقة. أما «حكم»
  // فليست محذوفة: هي كلمة بنيوية (انظر STRUCTURAL) تدل على طلب الحكم العام،
  // ووجودها يرشّح افتتاح الكتاب صاحب الموضوع.
  "كتاب", "باب", "فصل", "مجلد", "جزء", "صفحه"
]);

/** جذع خفيف: إزالة «ال» التعريف وبعض اللواحق الشائعة. */
function stem(word) {
  let value = word;
  // واو/فاء العطف قبل «ال»: «والشفاعة» تصبح «الشفاعة» ثم «شفاعة».
  if (value.length > 3 && (value.startsWith("وال") || value.startsWith("فال"))) {
    value = value.slice(1);
  }
  // «الحج» و«الدم» أربعة أحرف، فلا بدّ من قبول الطول ٤ أيضاً.
  if (value.length > 3 && value.startsWith("ال")) value = value.slice(2);
  for (const suffix of ["ات", "ون", "ين", "ان", "يه", "ها", "هم", "نا", "كم", "ي", "ه", "ك"]) {
    if (value.length > 4 && value.endsWith(suffix)) {
      value = value.slice(0, -suffix.length);
      break;
    }
  }
  return value;
}

/**
 * جذر تقريبي للكلمات العربية: يوحّد صيغ الفعل والاسم والمصدر التي تشترك في
 * أصل واحد، مثل «شرط/شروط/يشترط/اشتراط» و«بيع/يبيع/مبيع/بيوع».
 *
 * هذا ليس جذراً نحوياً دقيقاً، بل مفتاح استرجاع إضافي بوزن أقل من المطابقة
 * الحرفية، حتى يجد السؤال بصياغة مختلفة النصَّ الذي يحمل المعنى نفسه.
 */
function fold(word) {
  let value = word;
  // أدوات العطف والجرّ والتعريف.
  if (
    value.length > 4 &&
    (value.startsWith("وال") ||
      value.startsWith("فال") ||
      value.startsWith("بال") ||
      value.startsWith("كال"))
  ) {
    value = value.slice(1);
  }
  if (value.length > 3 && (value.startsWith("لل") || value.startsWith("ال"))) {
    value = value.slice(2);
  } else if (value.length > 4 && (value.startsWith("و") || value.startsWith("ف"))) {
    value = value.slice(1);
  }
  if (value.length > 4 && /^[بكل]/.test(value)) value = value.slice(1);

  // حروف المضارعة والأمر.
  let verb = false;
  if (value.length >= 4 && /^[يتأا]/.test(value)) {
    value = value.slice(1);
    verb = true;
  }
  // وزن افتعل: حذف التاء بعد أوّل حرف أصل («يشترط» → «شرط»).
  if (verb && value.length >= 3 && value[1] === "ت") {
    value = value.slice(0, 1) + value.slice(2);
  }
  // وزن استفعل.
  if (verb && value.length >= 4 && value.startsWith("ست")) {
    value = "س" + value.slice(2);
  }
  // أوزان اسمية شائعة: مفعول/تفعيل.
  if (!verb && value.length >= 4 && /^[مت]/.test(value)) value = value.slice(1);

  if (value.length > 3) value = value.replace(/[اوي]/g, "");
  value = value.replace(/(.)\1+/g, "$1");
  for (const suffix of ["ه", "ات", "ون", "ين", "ان", "ها", "هم", "نا", "كم"]) {
    if (value.length > 3 && value.endsWith(suffix)) {
      value = value.slice(0, -suffix.length);
      break;
    }
  }
  return value || word;
}

/** كلمات بنيوية تدل على طلب الشروط أو الأركان أو الصفة، لا على موضوع بعينه. */
const STRUCTURAL = new Set([
  "شروط", "شرط", "اشتراط", "ارك", "ركن", "حكم", "احكام", "صفه", "كيفيه",
  "واجبات", "واجب", "سنن", "مبطلات", "نواقض", "تعريف", "ماهيه",
  "اقسام", "انواع", "ضوابط"
]);

/** مرادفات محدودة تربط صيغ السؤال الشائعة بألفاظ الفتاوى. */
const SYNONYMS = {
  فضل: ["اهمي", "اثر", "ثواب", "منزل"],
  اهمي: ["فضل", "اثر"],
  اثر: ["فضل", "اهمي"],
  ادب: ["اداب"],
  اداب: ["ادب"],
  وسيل: ["طريق", "اسلوب"],
  طريق: ["وسيل", "اسلوب"],
  اسلوب: ["طريق", "وسيل"],
  وجوب: ["حكم", "فرض"],
  فرض: ["وجوب", "حكم"],
  شروط: ["شرط", "اشتراط", "يشترط"],
  شرط: ["شروط", "اشتراط", "يشترط"],
  اشتراط: ["شروط", "شرط"],
  صحه: ["صحيح", "يصح", "صح"],
  صحيح: ["صحه", "يصح", "صح"],
  فساد: ["فاسد", "باطل", "بطلان"],
  بطلان: ["باطل", "فاسد", "فساد"],
  فاسد: ["فساد", "باطل", "بطلان"],
  باطل: ["بطلان", "فاسد", "فساد"],
  بيع: ["بيوع", "مبيع", "تجار"],
  بيوع: ["بيع", "تجار"],
  مبيع: ["بيع"],
  تجار: ["بيع", "بيوع"],
  زواج: ["نكاح", "تزوج"],
  نكاح: ["زواج", "تزوج"],
  تزوج: ["زواج", "نكاح"],
  طلاق: ["فراق"],
  فراق: ["طلاق"],
  طهاره: ["وضوء", "غسل"],
  وضوء: ["طهاره"],
  غسل: ["طهاره"],
  اتوضا: ["وضوء", "طهاره"],
  يتوضا: ["وضوء", "طهاره"],
  توضا: ["وضوء", "طهاره"],
  حج: ["مناس", "مناسك"],
  مناس: ["حج"],
  عمره: ["مناس", "حج"]
};

function expand(tokens) {
  const out = new Set(tokens);
  for (const token of tokens) {
    for (const synonym of SYNONYMS[token] || []) out.add(synonym);
  }
  return [...out];
}

function tokenize(text) {
  return normalize(text)
    .split(" ")
    .filter((token) => token.length > 1 && !STOPWORDS.has(token))
    .map(stem);
}

function sourceKey(source) {
  const volume = source?.volume === null || source?.volume === undefined ? "" : String(source.volume);
  return `${source?.book_title || ""}||${volume}`;
}

/**
 * أقصى طول من الجواب يُفهرس للبحث. الفتاوى الطويلة (مجاميع ابن تيمية) تحوي
 * آلاف الكلمات، فإذا فُهرست كلها ظهرت مطابقات عارضة لكلمات لا علاقة لها
 * بموضوع السؤال. نكتفي بصدر النص حيث يرد أصل المسألة وعنوانها.
 */
const MAX_INDEXED_ANSWER = 20000;

const DOCS = FATWAS.map((fatwa) => {
  const qTokens = tokenize(fatwa.question);
  const aTokens = tokenize(String(fatwa.answer || "").slice(0, MAX_INDEXED_ANSWER));
  // عنوان الباب قد يكون مركّباً: «كتاب البيع - باب الشروط في البيع». نفصل
  // اسم الكتاب عن الباب/الفصل حتى لا تتساوى الكلمة الواردة في اسم الكتاب
  // فقط مع الكلمة الواردة في موضوع الباب نفسه.
  const rawSection = String(fatwa.metadata?.section || "");
  const parts = rawSection.split(" - ");
  const bookSection = normalize(parts[0] || "");
  const topicSection = topicSectionOf(parts);
  const bookTokens = tokenize(bookSection);
  const topicTokens = topicSection ? tokenize(topicSection) : bookTokens;
  return {
    fatwa,
    bookKey: sourceKey(fatwa.source),
    qNorm: normalize(fatwa.question),
    qset: new Set(qTokens),
    aset: new Set(aTokens),
    bset: new Set(bookTokens),
    tset: new Set(topicTokens),
    fq: new Set(qTokens.map(fold)),
    fa: new Set(aTokens.map(fold)),
    fb: new Set(bookTokens.map(fold)),
    ft: new Set(topicTokens.map(fold)),
    // افتتاح كتاب كامل («كتاب البيع») أولى بأسئلة الشروط والأركان العامة
    // من باب فرعي داخل الكتاب، لأنه يحمل التعريف والأحكام الجامعة.
    isChapterOpening: /^كتاب\s/.test(bookSection) && parts.length === 1,
    chapterTokens: new Set(
      tokenize(bookSection.replace(/^كتاب\s+/, ""))
    )
  };
});

function topicSectionOf(parts) {
  return parts.length > 1 ? normalize(parts.slice(1).join(" - ")) : "";
}

const DOC_FREQ = new Map();
for (const doc of DOCS) {
  const seen = new Set([
    ...doc.qset,
    ...doc.aset,
    ...doc.bset,
    ...doc.tset,
    ...doc.fq,
    ...doc.fa,
    ...doc.fb,
    ...doc.ft
  ]);
  for (const token of seen) {
    DOC_FREQ.set(token, (DOC_FREQ.get(token) || 0) + 1);
  }
}

const idf = (token) =>
  Math.log((DOCS.length + 1) / ((DOC_FREQ.get(token) || 0) + 0.5));

function scoreDoc(baseTokens, expandedTokens, queryNorm, doc) {
  const baseFolded = baseTokens.map(fold);
  let score = 0;
  for (const token of expandedTokens) {
    // كلمة «شروط» في سؤال «شروط البيع» تحدد نوع المطلوب لا موضوعه، فلا
    // تنافس كلمة «البيع» التي تحدد الباب. والعكس في الأسئلة الموضوعية.
    const tokenWeight = STRUCTURAL.has(token) ? 0.6 : 1.15;
    let weight = 0;
    if (doc.qset.has(token)) weight += 5;
    if (doc.tset.has(token)) weight += 4;
    // اسم الكتاب يرجّح الكتاب كله، لكنه أضعف من موضوع الباب نفسه.
    if (doc.bset.has(token)) weight += 2;
    if (doc.aset.has(token)) weight += 1;
    if (weight) {
      score += weight * idf(token) * tokenWeight;
      continue;
    }

    // لم تُطابق الصيغة الحرفية: جرّب الجذر التقريبي بوزن أقل.
    const root = fold(token);
    if (doc.fq.has(root)) weight += 3;
    if (doc.ft.has(root)) weight += 2.5;
    if (doc.fb.has(root)) weight += 1.5;
    if (doc.fa.has(root)) weight += 1;
    if (weight) score += weight * idf(root) * tokenWeight;
  }

  // مكافأة تطابق كل كلمات السؤال الأساسية في السؤال أو الباب.
  if (baseFolded.length && baseFolded.every((t) => doc.fq.has(t) || doc.ft.has(t))) {
    score += 2;
  }
  // افتتاح الكتاب المخصص لموضوع السؤال أولى من باب مختلط يذكر الموضوع
  // عرضاً (مثل «الزواج والطلاق ومسائل أخرى») عند السؤال العام «ما حكم X؟».
  const hasStructural = baseTokens.some((token) => STRUCTURAL.has(token));
  if (hasStructural && doc.isChapterOpening) {
    const subjectMatches = baseTokens
      .filter((token) => !STRUCTURAL.has(token))
      .some(
        (token) =>
          doc.chapterTokens.has(token) ||
          doc.chapterTokens.has(fold(token)) ||
          (SYNONYMS[token] || []).some(
            (synonym) =>
              doc.chapterTokens.has(synonym) ||
              doc.chapterTokens.has(fold(synonym))
          )
      );
    if (subjectMatches) score += 12;
  }
  // سؤال بنيوي عن كتاب بعينه («شروط الصيام»): افتتاح الكتاب جزء من الجواب
  // حتى لو لم يرد لفظ «شروط» في متنه.
  if (
    baseTokens.some((token) => STRUCTURAL.has(token)) &&
    doc.isChapterOpening &&
    baseTokens.some(
      (token) =>
        !STRUCTURAL.has(token) &&
        (doc.chapterTokens.has(token) ||
          doc.chapterTokens.has(fold(token)) ||
          (SYNONYMS[token] || []).some(
            (synonym) =>
              doc.chapterTokens.has(synonym) ||
              doc.chapterTokens.has(fold(synonym))
          ))
    )
  ) {
    score += 12;
  }
  // مكافأة المطابقة شبه الحرفية للسؤال.
  if (queryNorm && queryNorm.length > 8 && doc.qNorm.includes(queryNorm)) {
    score += 4;
  }
  return score;
}

function normalizeSource(source) {
  if (!source) return null;
  return {
    book_title: source.book_title,
    author: source.author,
    volume: source.volume,
    volume_title: source.volume_title
  };
}

function formatResult(fatwa, score = 0) {
  return {
    id: fatwa.id,
    question_number: fatwa.question_number ?? null,
    type: fatwa.type,
    question: fatwa.question,
    answer: fatwa.answer,
    footnotes: fatwa.footnotes ?? [],
    metadata: fatwa.metadata ?? {},
    source: normalizeSource(fatwa.source),
    score
  };
}

function clampLimit(value, fallback, max) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

/**
 * نطاق الكتب: كل كتاب في `data/books.json` قد يحدّد `scope_roots` إن كان
 * مجلداً موضوعياً (مثل مجلد الدعوة). الكتب التي لا تحدّد جذوراً — أو التي
 * أُضيفت بياناتها دون تسجيلها في البيان — تُعدّ عامة وتُبحث في كل موضوعاتها.
 *
 * الأسئلة الخارجة عن نطاق كل الكتب الموضوعية تُردّ برسالة نطاق واضحة بلا
 * مصادر، بدل إرجاع فتوى لا تجيب عنها.
 */
const BOOK_KEYS = new Set(BOOKS.map(sourceKey));
const SCOPED_BOOKS = BOOKS.filter(
  (book) => Array.isArray(book.scope_roots) && book.scope_roots.length
);
const UNSCOPED_KEYS = new Set(
  BOOKS.filter((book) => !Array.isArray(book.scope_roots) || !book.scope_roots.length).map(
    sourceKey
  )
);
// كتاب موجود في البيانات ولم يُسجّل في البيان: نعامله كعام غير مقيّد.
for (const doc of DOCS) {
  if (!BOOK_KEYS.has(doc.bookKey)) UNSCOPED_KEYS.add(doc.bookKey);
}

/**
 * العالم صاحب الكتاب: `data/books.json` يحمل لكل كتاب حقلاً `scholar`.
 * اختيار العالم في المحادثة يضيّق البحث على كتبه وحدها؛ و«تدبر» بلا تقييد.
 * عالم لا كتب له بعد (كالألباني وابن باز) يعيد «لا أدري» بلا مصادر، ولا
 * نبحث له في كتب غيره.
 */
const SCHOLAR_BOOK_KEYS = new Map();
for (const book of BOOKS) {
  const scholar = typeof book.scholar === "string" ? book.scholar.trim() : "";
  if (!scholar) continue;
  if (!SCHOLAR_BOOK_KEYS.has(scholar)) SCHOLAR_BOOK_KEYS.set(scholar, new Set());
  SCHOLAR_BOOK_KEYS.get(scholar).add(sourceKey(book));
}

/**
 * مفاتيح كتب العالم المختار، أو `null` إن كان الاختيار عاماً بلا تقييد.
 * مجموعة فارغة تعني أن العالم ليس له كتاب في المكتبة بعد.
 */
function scholarBookKeys(value) {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  if (!key || key === "general" || key === "tadabbur") return null;
  return SCHOLAR_BOOK_KEYS.get(key) || new Set();
}

/**
 * نطاق الكتب لسؤال ما: `allowed` مفاتيح البحث، و`relaxed` هل نكتفي بتغطية
 * أخفّ لأن السؤال وقع داخل كتاب موضوعي مطابق.
 */
function scopeInfo(question) {
  if (!SCOPED_BOOKS.length) return { allowed: null, relaxed: false };
  const tokens = tokenize(question);
  if (!tokens.length) return { allowed: new Set(), relaxed: false };

  const matched = SCOPED_BOOKS.filter((book) =>
    book.scope_roots.some((root) => tokens.some((token) => token.includes(root)))
  ).map(sourceKey);

  if (matched.length) {
    return { allowed: new Set([...matched, ...UNSCOPED_KEYS]), relaxed: true };
  }
  return { allowed: new Set(UNSCOPED_KEYS), relaxed: false };
}

function allowedBooks(question) {
  return scopeInfo(question).allowed;
}

/**
 * تضييق نطاق السؤال على كتب العالم المختار. التخفيف لا يبقى إلا إذا كان
 * أحد الكتب الموضوعية المطابقة للسؤال من كتب العالم نفسه؛ وإلا صار البحث
 * مشدّداً حتى لا نجيب من كتاب لا يخصّ موضوع السؤال.
 */
function restrictToScholar(scope, keys) {
  if (!keys) return scope;
  const allowed =
    scope.allowed === null
      ? new Set(keys)
      : new Set([...scope.allowed].filter((key) => keys.has(key)));
  const matchedTopic = scope.allowed
    ? [...scope.allowed].filter((key) => !UNSCOPED_KEYS.has(key))
    : [];
  return {
    allowed,
    relaxed: scope.relaxed && matchedTopic.some((key) => keys.has(key))
  };
}

function retrieve(question, limit, allowed = null, relaxedOverride = null) {
  const queryNorm = normalize(question);
  const baseTokens = tokenize(question);
  if (!baseTokens.length) return [];
  if (allowed && !allowed.size) return [];
  const expandedTokens = expand(baseTokens);
  const structural = baseTokens.filter((token) => STRUCTURAL.has(token));
  const subject = baseTokens.filter((token) => !STRUCTURAL.has(token));

  // تغطية السؤال: وزن كلمات المستخدم بندرتها (IDF) لا بعددها فقط، حتى لا
  // يُجاب سؤال خارج نطاق المجلد لمجرد تطابق كلمة عامة. الكلمة النادرة
  // غير الموجودة في الفتاوى وزنها مرتفع، فتهبط التغطية ويُرفض السؤال.
  // الكلمات البنيوية («حكم»، «شروط») تحدد نوع المطلوب لا موضوعه، فلا تُحسب
  // في شرط التغطية؛ وإلا رُفض «ما حكم الربا؟» لأن لفظ «حكم» لا يرد في باب
  // الربا. الموضوع هو ما يجب أن يُطابق.
  const topicTokens = subject.length ? subject : baseTokens;
  const topicWeight = topicTokens.reduce((sum, token) => sum + idf(token), 0) || 1;

  const candidatesOf = (token) => [token, ...(SYNONYMS[token] || [])];

  /** مطابقة حرفية (أو مرادف) في السؤال أو اسم الكتاب أو الباب أو الجواب. */
  const coverage = (doc, token) =>
    candidatesOf(token).some(
      (candidate) =>
        doc.qset.has(candidate) ||
        doc.tset.has(candidate) ||
        doc.bset.has(candidate) ||
        doc.aset.has(candidate)
    );

  /** مطابقة حرفية في السؤال أو عنوان الباب فقط. */
  const coverageInQuestion = (doc, token) =>
    candidatesOf(token).some(
      (candidate) =>
        doc.qset.has(candidate) || doc.tset.has(candidate) || doc.bset.has(candidate)
    );

  /** مطابقة الجذر التقريبي في أي حقل. */
  const coverageByRoot = (doc, token) => {
    const root = fold(token);
    if (doc.fq.has(root) || doc.ft.has(root) || doc.fb.has(root) || doc.fa.has(root)) {
      return true;
    }
    return (SYNONYMS[token] || []).some((synonym) => {
      const synonymRoot = fold(synonym);
      return (
        doc.fq.has(synonymRoot) ||
        doc.ft.has(synonymRoot) ||
        doc.fb.has(synonymRoot) ||
        doc.fa.has(synonymRoot)
      );
    });
  };

  /** افتتاح كتاب يطابق موضوع السؤال: يدخل ولو طابق كلمة واحدة. */
  const isOpeningForSubject = (doc) =>
    structural.length > 0 &&
    doc.isChapterOpening &&
    subject.some(
      (token) =>
        doc.chapterTokens.has(token) ||
        doc.chapterTokens.has(fold(token)) ||
        (SYNONYMS[token] || []).some(
          (synonym) =>
            doc.chapterTokens.has(synonym) || doc.chapterTokens.has(fold(synonym))
        )
    );

  // البحث داخل كتاب موضوعي مطابق أيسر: كلمة موضوعية واحدة تكفي، لأن نطاق
  // السؤال مضمون أصلاً. البحث العام يبقى أكثر تشدداً. لكنّ `allowed` يعود
  // بمجموعة الكتب العامة أيضاً حين لا يطابق السؤال أي كتاب موضوعي، وتلك
  // ليست تضييقاً بل بحثاً عاماً يجب أن يبقى مشدّداً.
  const generalOnly =
    relaxedOverride === null
      ? !allowed ||
        (allowed.size === UNSCOPED_KEYS.size &&
          [...UNSCOPED_KEYS].every((key) => allowed.has(key)))
      : !relaxedOverride;
  const relaxed = Boolean(allowed) && !generalOnly;
  const minRatio = relaxed ? 0.35 : 0.5;
  const minMatched = relaxed ? 1 : 2;

  const ranked = DOCS.filter((doc) => !allowed || allowed.has(doc.bookKey))
    .map((doc) => {
      const matchedTopic = topicTokens.filter(
        (token) => coverage(doc, token) || coverageByRoot(doc, token)
      );
      const surfaceTopic = topicTokens.filter((token) => coverage(doc, token));
      const matchedWeight = matchedTopic.reduce((sum, token) => sum + idf(token), 0);
      return {
        doc,
        topicMatched: matchedTopic.length,
        topicSurface: surfaceTopic.length,
        topicRatio: matchedWeight / topicWeight,
        score: scoreDoc(baseTokens, expandedTokens, queryNorm, doc)
      };
    })
    .filter((entry) => {
      if (entry.score <= 0) return false;

      // سؤال من كلمة واحدة: داخل كتاب موضوعي تكفي كلمة نادرة في السؤال أو
      // الباب أو الجواب؛ وفي البحث العام نطلبها في السؤال أو الباب فقط، لا
      // في الجواب عرضاً (مثل «الزكاة»).
      if (baseTokens.length === 1) {
        const token = baseTokens[0];
        if (relaxed) return coverage(entry.doc, token) || coverageByRoot(entry.doc, token);
        return (
          coverageInQuestion(entry.doc, token) ||
          entry.doc.fq.has(fold(token)) ||
          entry.doc.ft.has(fold(token))
        );
      }

      if (relaxed) {
        return entry.topicMatched >= Math.min(minMatched, topicTokens.length) &&
          entry.topicRatio >= minRatio;
      }

      // البحث العام: لا نكتفي بمطابقة الجذر وحدها، فكثير من الكلمات القصيرة
      // تتشابه جذورها بلا علاقة («زيت» و«زيتون» في متن طويل). لا بدّ من
      // كلمة حرفية واحدة على الأقل، مع بقاء التغطية المطلوبة.
      if (
        entry.topicMatched >= Math.min(minMatched, topicTokens.length) &&
        entry.topicRatio >= minRatio &&
        entry.topicSurface >= 1
      ) {
        return true;
      }

      // استثناء الأسئلة البنيوية: «شروط الصيام» أو «أركان الصلاة» قد لا يرد
      // لفظ «شروط/أركان» في افتتاح الكتاب، لكن الافتتاح هو موضع الجواب.
      return isOpeningForSubject(entry.doc);
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return ranked.map((entry) => formatResult(entry.doc.fatwa, entry.score));
}

/**
 * اختيار نصّ الاحتياط حين لا تتوفر صياغة Gemini. أكثرُ النتائج تطابقاً قد
 * يكون باباً في «الشروط في البيع» أي الشروط التعاقدية، بينما سؤال «شروط
 * البيع» يريد شروط صحة العقد الواردة في افتتاح كتاب البيع. في هذه الحالة
 * نقدّم الافتتاح، وإلا نُبقي النتيجة الأولى كما هي.
 */
function pickFallback(results, question) {
  if (!results.length) return null;
  const qTokens = tokenize(question);
  const qNorm = normalize(question);
  const asksStipulations =
    (qTokens.includes("شروط") || qTokens.includes("شرط")) &&
    !qNorm.includes("الشروط في");
  if (!asksStipulations) return results[0];

  const top = results[0];
  const topSection = normalize(top.metadata?.section || "");
  if (!topSection.includes("باب الشروط في")) return top;

  const subjectTokens = qTokens.filter((token) => !STRUCTURAL.has(token));
  const opening = results.find((result) => {
    const section = String(result.metadata?.section || "");
    if (!/^كتاب\s/.test(normalize(section)) || section.includes(" - ")) return false;
    const chapterTokens = tokenize(
      normalize(section).replace(/^كتاب\s+/, "")
    );
    return subjectTokens.some(
      (token) =>
        chapterTokens.includes(token) ||
        chapterTokens.includes(fold(token)) ||
        (SYNONYMS[token] || []).some(
          (synonym) =>
            chapterTokens.includes(synonym) ||
            chapterTokens.includes(fold(synonym))
        )
    );
  });
  return opening || top;
}

// تُصدَّر للاختبارات ولمن أراد إعادة استخدام المطابقة خارج العامل.
export {
  allowedBooks,
  fold,
  normalize,
  pickFallback,
  restrictToScholar,
  retrieve,
  scholarBookKeys,
  scopeInfo,
  tokenize
};

// ---------------------------------------------------------------------------
// صياغة الإجابة (Gemini اختياري)
// ---------------------------------------------------------------------------

function buildContext(results) {
  return results
    .map((fatwa, index) => {
      const lines = [
        `--- الفتوى (${index + 1}) ---`,
        fatwa.question_number ? `رقم السؤال: ${fatwa.question_number}` : null,
        `النوع: ${fatwa.type}`,
        fatwa.source
          ? `المرجع: ${fatwa.source.book_title} - المجلد ${fatwa.source.volume ?? ""} (${fatwa.source.volume_title ?? ""})`
          : null,
        fatwa.metadata?.section ? `الباب: ${fatwa.metadata.section}` : null,
        fatwa.metadata?.subsection ? `الفصل: ${fatwa.metadata.subsection}` : null,
        fatwa.metadata?.book_pages?.length
          ? `صفحات الكتاب: ${fatwa.metadata.book_pages.join(", ")}`
          : null,
        `السؤال: ${fatwa.question}`,
        `الجواب: ${fatwa.answer}`
      ];
      return lines.filter(Boolean).join("\n");
    })
    .join("\n\n");
}

function buildPrompt(question, results) {
  return [
    "### القسم الأول: سؤال المستخدم",
    question.trim(),
    "",
    "### القسم الثاني: البيانات المسترجعة من قاعدة المعرفة",
    buildContext(results),
    "",
    "### القسم الثالث: تعليمات الإجابة",
    "- أجب بالاعتماد الحصري على ما ورد في القسم الثاني فقط.",
    "- يُمنع إضافة أي معلومة أو حكم من خارج القسم الثاني.",
    "- قد يكون الجواب داخل نص الباب أو الفصل لا في عنوانه؛ فاقرأ النصوص كلها واستخرج ما يجيب عن السؤال ولو اختلفت صياغته.",
    "- إن لم يكن فيه إجابة كافية فاكتب فقط: \"لا أدري\"، دون مصادر ودون إضافة.",
    "- إن وجدت الإجابة فاختم بذكر المرجع والمجلد ورقم السؤال وأرقام الصفحات كما وردت."
  ].join("\n");
}

async function generateWithGemini(env, question, results) {
  const model = env.GEMINI_CHAT_MODEL || DEFAULT_CHAT_MODEL;
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/` +
    `${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
      contents: [{ role: "user", parts: [{ text: buildPrompt(question, results) }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 900,
        // الإجابة استخراج من نصوص جاهزة؛ إيقاف التفكير يقلّل الزمن كثيراً.
        thinkingConfig: { thinkingBudget: 0 }
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Gemini ${response.status}: ${await response.text()}`);
  }
  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((part) => part.text || "").join("").trim();
}

const UNKNOWN_ANSWER = "لا أدري";

/** هل الإجابة تعني «لا أعرف»؟ نوحّدها إلى ردّ واحد قصير بلا مصادر. */
function isUnknownAnswer(text) {
  const value = String(text || "").trim();
  if (!value) return true;
  return (
    /^لا\s*أ?دري/.test(value) ||
    /^لا\s*أ?علم/.test(value) ||
    /لا تتوفر إجابة|لم أجد إجابة|لم يتم العثور/.test(value)
  );
}

async function ask(env, body) {
  const question = body?.question;
  if (!question || typeof question !== "string" || !question.trim()) {
    return json({ error: "Question must be a non-empty string" }, 400);
  }
  const trimmed = question.trim();
  if (trimmed.length > MAX_QUERY_LENGTH) {
    return json(
      { error: `Question must not exceed ${MAX_QUERY_LENGTH} characters` },
      400
    );
  }

  const chosenBooks = scholarBookKeys(body?.scholar);
  if (chosenBooks && !chosenBooks.size) {
    return json({
      answer: UNKNOWN_ANSWER,
      sources: [],
      searchMode: "no-answer"
    });
  }

  const scope = restrictToScholar(scopeInfo(trimmed), chosenBooks);
  const allowed = scope.allowed;
  if (allowed && !allowed.size) {
    return json({
      answer: UNKNOWN_ANSWER,
      sources: [],
      searchMode: "no-answer"
    });
  }

  const limit = clampLimit(body?.limit, 5, 20);
  const results = retrieve(trimmed, limit, allowed, scope.relaxed);

  if (!results.length) {
    return json({
      answer: UNKNOWN_ANSWER,
      sources: [],
      searchMode: "no-answer"
    });
  }

  if (env.GEMINI_API_KEY) {
    try {
      const answer = (await generateWithGemini(env, trimmed, results)).trim();
      if (isUnknownAnswer(answer)) {
        return json({
          answer: UNKNOWN_ANSWER,
          sources: [],
          searchMode: "no-answer"
        });
      }
      return json({
        answer,
        sources: results,
        searchMode: "keyword+gemini"
      });
    } catch (error) {
      // لا نسقط الطلب: نرجع نصّ أقرب فتوى كما هو.
      console.warn("Gemini failed, falling back to verbatim:", error.message);
    }
  }

  const fallback = pickFallback(results, trimmed) || results[0];
  const ordered =
    fallback === results[0]
      ? results
      : [fallback, ...results.filter((result) => result.id !== fallback.id)];
  return json({
    answer: fallback.answer,
    sources: ordered,
    searchMode: "keyword"
  });
}

// ---------------------------------------------------------------------------
// التوجيه
// ---------------------------------------------------------------------------

function listFatwas(url) {
  const page = Math.max(Number.parseInt(url.searchParams.get("page"), 10) || 1, 1);
  const limit = clampLimit(url.searchParams.get("limit"), 10, 50);
  const type = url.searchParams.get("type");
  const section = url.searchParams.get("section");

  let items = FATWAS;
  if (type) items = items.filter((fatwa) => fatwa.type === type);
  if (section) items = items.filter((fatwa) => fatwa.metadata?.section === section);

  const total = items.length;
  const start = (page - 1) * limit;
  return json({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    items: items.slice(start, start + limit)
  });
}

function findFatwa(id) {
  return FATWAS.find((fatwa) => fatwa.id === id) || null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (url.pathname === "/health") {
      return json({
        status: "ok",
        message: "Fatwa RAG API is running",
        engine: env.GEMINI_API_KEY ? "gemini" : "keyword",
        records: FATWAS.length,
        books: new Set(FATWAS.map((fatwa) => fatwa.source?.book_title).filter(Boolean)).size,
        scholars: [...SCHOLAR_BOOK_KEYS.keys()]
      });
    }

    if (url.pathname === "/api/fatwas" && request.method === "GET") {
      return listFatwas(url);
    }

    if (url.pathname.startsWith("/api/fatwas/") && request.method === "GET") {
      const id = decodeURIComponent(url.pathname.slice("/api/fatwas/".length));
      const fatwa = findFatwa(id);
      if (!fatwa) return json({ error: "Fatwa not found" }, 404);
      return json(fatwa);
    }

    if (url.pathname === "/api/search" && request.method === "GET") {
      const query = url.searchParams.get("q");
      if (!query || !query.trim()) {
        return json({ error: "Search query must be a non-empty string" }, 400);
      }
      if (query.trim().length > MAX_QUERY_LENGTH) {
        return json(
          { error: `Search query must not exceed ${MAX_QUERY_LENGTH} characters` },
          400
        );
      }
      const limit = clampLimit(url.searchParams.get("limit"), 5, 20);
      const chosenBooks = scholarBookKeys(url.searchParams.get("scholar"));
      if (chosenBooks && !chosenBooks.size) {
        return json({ results: [], searchMode: "out-of-scope" });
      }
      const scope = restrictToScholar(scopeInfo(query.trim()), chosenBooks);
      const allowed = scope.allowed;
      if (allowed && !allowed.size) {
        return json({ results: [], searchMode: "out-of-scope" });
      }
      const results = retrieve(query.trim(), limit, allowed, scope.relaxed);
      return json({ results, searchMode: "keyword" });
    }

    if (url.pathname === "/api/ask" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      return ask(env, body);
    }

    return json({ error: "Route not found" }, 404);
  }
};
