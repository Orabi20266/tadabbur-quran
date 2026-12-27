import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ask,
  filterAnalysisKeywords,
  groundedExcerpt,
  hasOutOfCorpusSubject,
  hasRagEvidence,
  retrieve
} from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const callAsk = (question, options = {}, env = {}) =>
  ask(env, { question, limit: 6, scholar: "general", ...options }).then((response) =>
    response.json()
  );

const findInSources = (answer, sources) =>
  sources.some((source) => source.answer.includes(answer));

/** يزيّف Gemini بردود ثابتة دون لمس أي مفتاح أو شبكة. */
function stubGemini({ analysis = '{"keywords":[]}', extraction = "لا أدري" }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      const body = String(init?.body || "");
      const text = body.includes("محلل بحث") ? analysis : extraction;
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    })
  );
}

describe("تصفية تحليل السؤال قبل البحث", () => {
  it("يرفض أوصاف السؤال والمصطلحات الخارجة عن المكتبة", () => {
    const keywords = filterAnalysisKeywords("كيف أتعلم البرمجة", [
      "تعليم",
      "البرمجة",
      "الحاسب الآلي",
      "طلب العلم"
    ]);
    expect(keywords).toContain("البرمجة");
    expect(keywords).not.toContain("تعليم");
    expect(keywords).not.toContain("الحاسب الآلي");
    expect(keywords).not.toContain("طلب العلم");
  });

  it("يرفض كلمات التحليل التي لا صلة لها بموضوع السؤال", () => {
    expect(
      filterAnalysisKeywords("من فاز بكأس العالم", [
        "سؤال غير شرعي",
        "معلومات عامة",
        "كرة القدم",
        "كأس العالم"
      ])
    ).toEqual([]);
  });

  it("يحتفظ بالمرادفات الفقهية المرتبطة بالسؤال", () => {
    expect(
      filterAnalysisKeywords("ما حكم أخذ قرض بفائدة", [
        "ربا",
        "قرض",
        "فائدة",
        "سؤال غير شرعي"
      ])
    ).toEqual(expect.arrayContaining(["ربا", "قرض", "فائدة"]));
  });
});

describe("بوابة الموضوع خارج المراجع", () => {
  it("يرفض الأسئلة عن موضوعات لا أثر لها في المكتبة", () => {
    expect(hasOutOfCorpusSubject("كيف أتعلم البرمجة")).toBe(true);
    expect(hasOutOfCorpusSubject("من فاز بكأس العالم")).toBe(true);
    expect(hasOutOfCorpusSubject("ما حكم استخدام الإنترنت")).toBe(true);
  });

  it("لا يرفض مسألة موجودة في المراجع بصياغة مختلفة", () => {
    expect(hasOutOfCorpusSubject("ما حكم إطالة اللحية")).toBe(false);
    expect(hasOutOfCorpusSubject("ما حكم أخذ قرض بفائدة")).toBe(false);
    expect(hasOutOfCorpusSubject("هل يجوز للمرأة كشف وجهها")).toBe(false);
    expect(hasOutOfCorpusSubject("ما حكم أكل لحم الخنزير")).toBe(false);
    expect(hasOutOfCorpusSubject("الرفق في الدعوة")).toBe(false);
  });

  it("لا يقبل دليلًا من ذكر عارض في متن باب آخر", () => {
    const unrelated = retrieve("ما حكم الموسيقى", 6);
    expect(hasRagEvidence("ما حكم الموسيقى", unrelated)).toBe(false);
  });
});

describe("التحقق من الاقتباس الحرفي", () => {
  const sources = [
    {
      id: "s1",
      answer: "بَابُ الرِّبَا: يَحْرُمُ رِبَا الفَضْلِ فِي مَكِيلٍ وَمَوْزُونٍ."
    }
  ];

  it("يقبل مقطعاً حرفياً ويُعيد نصّه الأصلي بتشكيله", () => {
    const grounded = groundedExcerpt("يَحْرُمُ رِبَا الفَضْلِ", sources);
    expect(grounded?.sourceId).toBe("s1");
    expect(grounded?.answer).toBe("يَحْرُمُ رِبَا الفَضْلِ");
  });

  it("يقبل المقطع عند اختلاف رسم الألف أو التاء المربوطة", () => {
    expect(groundedExcerpt("باب الربا", sources)?.answer).toBe("بَابُ الرِّبَا");
  });

  it("يرفض إعادة الصياغة أو إضافة حكم من عنده", () => {
    expect(groundedExcerpt("يحرم الربا في المكيل والموزون", sources)).toBeNull();
    expect(groundedExcerpt("يحرم ربا الفضل ويجوز السلف", sources)).toBeNull();
    expect(groundedExcerpt("لا أدري", sources)).toBeNull();
  });

  it("لا يقطع كلمة في منتصفها", () => {
    expect(groundedExcerpt("الفض", sources)).toBeNull();
  });
});

describe("محادثة RAG: الإجابة نصّ مرجعي حرفي أو لا أدري", () => {
  it("تعيد لا أدري بلا مصادر لسؤال خارج المراجع", async () => {
    stubGemini({
      analysis: '{"keywords":["تعليم","تعلم","البرمجة","طلب العلم"]}'
    });
    const result = await callAsk("كيف أتعلم البرمجة", {}, { GEMINI_API_KEY: "test" });
    expect(result).toEqual({ answer: "لا أدري", sources: [], searchMode: "no-answer" });
  });

  it("تعيد لا أدري بلا مصادر لسؤال معلومات عامة", async () => {
    stubGemini({
      analysis: '{"keywords":["سؤال غير شرعي","معلومات عامة","كرة القدم"]}'
    });
    const result = await callAsk("من فاز بكأس العالم", {}, { GEMINI_API_KEY: "test" });
    expect(result).toEqual({ answer: "لا أدري", sources: [], searchMode: "no-answer" });
  });

  it("تعيد لا أدري بلا مصادر حين يرفض المستخرج الإجابة", async () => {
    stubGemini({ analysis: '{"keywords":["لحيه","اسبال اللحية"]}' });
    const result = await callAsk("ما حكم إطالة اللحية", {}, { GEMINI_API_KEY: "test" });
    expect(result).toEqual({ answer: "لا أدري", sources: [], searchMode: "no-answer" });
  });

  it("ترفض صياغة Gemini غير الحرفية وتستبدلها بمقطع موثّق", async () => {
    const paraphrase =
      "يحرم إسبال اللحية فوق القبضة، ويُعدّ إحداث بدعة في الدين.";
    stubGemini({ analysis: '{"keywords":["لحيه","اسبال اللحية"]}', extraction: paraphrase });
    const result = await callAsk("ما حكم إطالة اللحية", {}, { GEMINI_API_KEY: "test" });
    expect(result.searchMode).toBe("rag-verbatim");
    expect(result.answer).not.toBe("لا أدري");
    expect(findInSources(result.answer, result.sources)).toBe(true);
    expect(result.sources[0].source?.book_title).toContain("الألباني");
  });

  it("تقبل مقطعاً حرفياً ينسخه Gemini من المرجع", async () => {
    stubGemini({
      analysis: '{"keywords":["لحيه","اسبال اللحية"]}',
      extraction: "نعم، يحرم إسبال اللحية فوق القبضة كما يحرم إحداث أي بدعة في الدين."
    });
    const result = await callAsk("ما حكم إطالة اللحية", {}, { GEMINI_API_KEY: "test" });
    expect(result.searchMode).toBe("rag-extractive");
    expect(findInSources(result.answer, result.sources)).toBe(true);
  });

  it("تجيب من المراجع دون مفتاح بنصّ حرفي كامل", async () => {
    const result = await callAsk("ما حكم الأذان الموحد؟", { scholar: "albani" });
    expect(result.searchMode).toBe("rag-verbatim");
    expect(findInSources(result.answer, result.sources)).toBe(true);
    expect(result.sources.every((item) => item.source?.book_title?.includes("الألباني"))).toBe(true);
  });

  it("تجيب عن الصياغة المختلفة بمقطع حرفي من باب الربا", async () => {
    const result = await callAsk("ما حكم أخذ قرض بفائدة");
    expect(result.answer).not.toBe("لا أدري");
    expect(findInSources(result.answer, result.sources)).toBe(true);
    expect(result.sources.some((item) => item.id.startsWith("zad_q08"))).toBe(true);
  });

  it("تبدأ المقطع الطويل من صدر الباب ولا تقفز إلى وسطه", async () => {
    const result = await callAsk("ما هي شروط البيع؟");
    expect(findInSources(result.answer, result.sources)).toBe(true);
    expect(result.answer).toContain("كِتَابُ البَيْعِ");
    expect(result.answer).toContain("وَيُشْتَرَطُ");
  });

  it("تحصر الجواب في كتب العالم المختار وترفض عالماً بلا كتب", async () => {
    const albani = await callAsk("ما حكم الأذان الموحد؟", { scholar: "albani" });
    expect(albani.sources.every((item) => item.id.startsWith("albani_"))).toBe(true);
    const baz = await callAsk("ما حكم التوسل؟", { scholar: "ibn-baz" });
    expect(baz).toEqual({ answer: "لا أدري", sources: [], searchMode: "no-answer" });
  });

  it("لا تُرجع مرجعاً عند فشل استخراج Gemini ولا دليل حرفي", async () => {
    stubGemini({ analysis: '{"keywords":["موسيق","غناء","معازف"]}' });
    const result = await callAsk("ما حكم الموسيقى", {}, { GEMINI_API_KEY: "test" });
    expect(result.answer).toBe("لا أدري");
    expect(result.sources).toEqual([]);
  });
});
