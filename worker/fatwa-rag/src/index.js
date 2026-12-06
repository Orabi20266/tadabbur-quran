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
 *   GET  /api/search?q=&limit=
 *   POST /api/ask   {question, limit}
 */

import FATWAS from "../data/fatwas.json";
import BOOKS from "../data/books.json";

const MAX_QUERY_LENGTH = 1000;
const DEFAULT_CHAT_MODEL = "gemini-3.5-flash";

const SYSTEM_INSTRUCTION = [
  "أنت باحث ومساعد فقهي أمين ومتخصص في عرض الفتاوى الشرعية المسترجعة.",
  "مهمتك صياغة إجابة واضحة باللغة العربية الفصحى بالاعتماد الحصري على النصوص المرجعية المقدمة.",
  "التزم بالمعنى المنقول دون زيادة أو استنباط أو إفتاء من عندك، ووثّق كل إجابة بذكر المرجع والمجلد ورقم السؤال وأرقام الصفحات.",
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
  "فضيله", "الشيخ", "العثيمين", "فتوى", "فتاوي"
]);

/** جذع خفيف: إزالة «ال» التعريف وبعض اللواحق الشائعة. */
function stem(word) {
  let value = word;
  // واو/فاء العطف قبل «ال»: «والشفاعة» تصبح «الشفاعة» ثم «شفاعة».
  if (value.length > 4 && (value.startsWith("وال") || value.startsWith("فال"))) {
    value = value.slice(1);
  }
  if (value.length > 4 && value.startsWith("ال")) value = value.slice(2);
  for (const suffix of ["ات", "ون", "ين", "ان", "يه", "ها", "هم", "نا", "كم", "ي", "ه", "ك"]) {
    if (value.length > 4 && value.endsWith(suffix)) {
      value = value.slice(0, -suffix.length);
      break;
    }
  }
  return value;
}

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
  فرض: ["وجوب", "حكم"]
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

const DOCS = FATWAS.map((fatwa) => {
  const qTokens = tokenize(fatwa.question);
  const aTokens = tokenize(fatwa.answer);
  const secTokens = tokenize(fatwa.metadata?.section || "");
  return {
    fatwa,
    bookKey: sourceKey(fatwa.source),
    qNorm: normalize(fatwa.question),
    qset: new Set(qTokens),
    aset: new Set(aTokens),
    sset: new Set(secTokens)
  };
});

const DOC_FREQ = new Map();
for (const doc of DOCS) {
  const seen = new Set([...doc.qset, ...doc.aset, ...doc.sset]);
  for (const token of seen) {
    DOC_FREQ.set(token, (DOC_FREQ.get(token) || 0) + 1);
  }
}

const idf = (token) =>
  Math.log((DOCS.length + 1) / ((DOC_FREQ.get(token) || 0) + 0.5));

function scoreDoc(baseTokens, expandedTokens, queryNorm, doc) {
  let score = 0;
  for (const token of expandedTokens) {
    let weight = 0;
    if (doc.qset.has(token)) weight += 5;
    if (doc.sset.has(token)) weight += 4;
    if (doc.aset.has(token)) weight += 1;
    if (weight) score += weight * idf(token);
  }
  // مكافأة تطابق كل كلمات السؤال الأساسية في السؤال أو الباب.
  if (baseTokens.length && baseTokens.every((t) => doc.qset.has(t) || doc.sset.has(t))) {
    score += 2;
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
 * مفاتيح الكتب المسموح البحث فيها لهذا السؤال، أو `null` إن كان البحث مفتوحاً
 * لكل الكتب. مجموعة فارغة تعني: السؤال خارج نطاق كل المصادر المتاحة.
 */
function allowedBooks(question) {
  if (!SCOPED_BOOKS.length) return null;
  const tokens = tokenize(question);
  if (!tokens.length) return new Set();

  const matched = SCOPED_BOOKS.filter((book) =>
    book.scope_roots.some((root) => tokens.some((token) => token.includes(root)))
  ).map(sourceKey);

  if (matched.length) return new Set([...matched, ...UNSCOPED_KEYS]);
  if (UNSCOPED_KEYS.size) return new Set(UNSCOPED_KEYS);
  return new Set();
}

function retrieve(question, limit, allowed = null) {
  const queryNorm = normalize(question);
  const baseTokens = tokenize(question);
  if (!baseTokens.length) return [];
  if (allowed && !allowed.size) return [];
  const expandedTokens = expand(baseTokens);

  // تغطية السؤال: وزن كلمات المستخدم بندرتها (IDF) لا بعددها فقط، حتى لا
  // يُجاب سؤال خارج نطاق المجلد لمجرد تطابق كلمة عامة مثل «حكم». الكلمة النادرة
  // غير الموجودة في الفتاوى وزنها مرتفع، فتهبط التغطية ويُرفض السؤال.
  const totalWeight = baseTokens.reduce((sum, token) => sum + idf(token), 0) || 1;
  const coverage = (doc, token) =>
    [token, ...(SYNONYMS[token] || [])].some(
      (candidate) => doc.qset.has(candidate) || doc.sset.has(candidate) || doc.aset.has(candidate)
    );
  const coverageInQuestion = (doc, token) =>
    [token, ...(SYNONYMS[token] || [])].some(
      (candidate) => doc.qset.has(candidate) || doc.sset.has(candidate)
    );

  // البحث داخل كتاب موضوعي مطابق أيسر: كلمة موضوعية واحدة تكفي، لأن نطاق
  // السؤال مضمون أصلاً. البحث العام يبقى أكثر تشدداً.
  const relaxed = Boolean(allowed);
  const minRatio = relaxed ? 0.35 : 0.5;
  const minMatched = relaxed ? 1 : 2;

  const ranked = DOCS.filter((doc) => !allowed || allowed.has(doc.bookKey)).map((doc) => {
    const matchedTokens = baseTokens.filter((token) => coverage(doc, token));
    const matchedWeight = matchedTokens.reduce((sum, token) => sum + idf(token), 0);
    return {
      doc,
      matched: matchedTokens.length,
      ratio: matchedWeight / totalWeight,
      score: scoreDoc(baseTokens, expandedTokens, queryNorm, doc)
    };
  })
    .filter((entry) => {
      if (entry.score <= 0) return false;
      // سؤال من كلمة واحدة: داخل كتاب موضوعي تكفي كلمة نادرة في السؤال أو
      // الباب أو الجواب؛ وفي البحث العام نطلبها في السؤال أو الباب فقط، لا
      // في الجواب عرضاً (مثل «الزكاة»).
      if (baseTokens.length === 1) {
        return relaxed
          ? coverage(entry.doc, baseTokens[0])
          : coverageInQuestion(entry.doc, baseTokens[0]);
      }
      return entry.matched >= minMatched && entry.ratio >= minRatio;
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return ranked.map((entry) => formatResult(entry.doc.fatwa, entry.score));
}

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

  const allowed = allowedBooks(trimmed);
  if (allowed && !allowed.size) {
    return json({
      answer: UNKNOWN_ANSWER,
      sources: [],
      searchMode: "no-answer"
    });
  }

  const limit = clampLimit(body?.limit, 5, 20);
  const results = retrieve(trimmed, limit, allowed);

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

  return json({
    answer: results[0].answer,
    sources: results,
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
        books: new Set(FATWAS.map((fatwa) => fatwa.source?.book_title).filter(Boolean)).size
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
      const allowed = allowedBooks(query.trim());
      if (allowed && !allowed.size) {
        return json({ results: [], searchMode: "out-of-scope" });
      }
      const results = retrieve(query.trim(), limit, allowed);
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
