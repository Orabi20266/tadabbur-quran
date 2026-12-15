import { describe, expect, it } from "vitest";
import {
  allowedBooks,
  localAnalysis,
  pickFallback,
  restrictToScholar,
  retrieve,
  scholarBookKeys,
  scopeInfo
} from "./index.js";

// نمرّر نفس نطاق الكتب الذي يمرّره مسار الخدمة، لا بحثاً مفتوحاً.
const idsFor = (question) =>
  retrieve(question, 6, allowedBooks(question)).map((result) => result.id);

describe("استرجاع الفتاوى بصياغة مختلفة", () => {
  it("يجد شروط البيع في متن زاد المستقنع لا في عنوان الباب وحده", () => {
    const ids = idsFor("ما هي شروط البيع؟");
    expect(ids).toContain("zad_q081");
  });

  it("يجد شروط صحة البيع رغم اختلاف الصياغة", () => {
    const ids = idsFor("ما هي شروط صحة البيع؟");
    expect(ids).toContain("zad_q081");
  });

  it("يجد شروط الصلاة من بابها المخصص", () => {
    expect(idsFor("شروط الصلاة")[0]).toBe("zad_q014");
  });

  it("يقدّم افتتاح الكتاب لأسئلة الشروط العامة", () => {
    expect(idsFor("ما هي شروط الزكاة؟")[0]).toBe("zad_q042");
    expect(idsFor("ما هي شروط الحج؟")[0]).toBe("zad_q061");
    expect(idsFor("ما هي شروط الصيام؟")[0]).toBe("zad_q055");
  });

  it("يجد شروط الوضوء في بابها لا في كتاب الطهارة الجامع", () => {
    expect(idsFor("ما هي شروط الوضوء؟")[0]).toBe("zad_q005");
  });

  it("يربط الوضوء بالطهارة", () => {
    expect(idsFor("كيف أتوضأ؟").some((id) => id.startsWith("zad_q00"))).toBe(true);
  });

  it("يقدّم افتتاح كتاب النكاح لسؤال الحكم العام على الزواج", () => {
    expect(idsFor("ما حكم الزواج؟")[0]).toBe("zad_q161");
  });

  it("يقدّم افتتاح كتاب الطلاق لسؤال الحكم العام على الطلاق", () => {
    expect(idsFor("ما حكم الطلاق؟")[0]).toBe("zad_q187");
  });

  it("لا يرفض سؤال الحكم لأن لفظ «حكم» ليس في الباب", () => {
    expect(idsFor("ما حكم الربا؟")[0]).toBe("zad_q086");
  });

  it("يوحّد صيغ الجذر نفسه مثل يشترط وشروط", () => {
    const ids = idsFor("ما الذي يشترط في البيع؟");
    expect(ids).toContain("zad_q081");
  });

  it("يجد حكم لحم الخنزير في متن كتاب الأطعمة", () => {
    expect(idsFor("ما حكم أكل لحم الخنزير")).toContain("zad_q260");
  });

  it("لا يجيب عن الموسيقى بذكر عارض في فتوى أخرى", () => {
    expect(idsFor("ما حكم الموسيقى")).toEqual([]);
    expect(idsFor("ما حكم الاستماع إلى الأغاني")).toEqual([]);
  });

  it("لا يجيب سؤالاً خارج الموضوع بمجرد تشابه حروف", () => {
    expect(idsFor("كيف أغير زيت السيارة؟")).toEqual([]);
  });

  it("يجد موضوعاً في مجلد ابن تيمية الكامل", () => {
    expect(idsFor("ما حكم التوسل بغير الله؟").length).toBeGreaterThan(0);
  });

  it("يقدّم افتتاح كتاب البيع في ردّ الاحتياط عند سؤال شروط البيع", () => {
    const question = "ما هي شروط البيع؟";
    const results = retrieve(question, 6, allowedBooks(question));
    expect(pickFallback(results, question)?.id).toBe("zad_q081");
  });

  it("يبقي باب شروط الصلاة المخصص في ردّ الاحتياط", () => {
    const question = "شروط الصلاة";
    const results = retrieve(question, 6, allowedBooks(question));
    expect(pickFallback(results, question)?.id).toBe("zad_q014");
  });
});

// اختيار العالم في المحادثة يضيّق البحث على كتبه، و«تدبر» يبقى بلا تقييد.
const idsForScholar = (question, scholar) => {
  const scope = restrictToScholar(scopeInfo(question), scholarBookKeys(scholar));
  return retrieve(question, 6, scope.allowed, scope.relaxed).map((result) => result.id);
};

// البحث بعد تحليل السؤال: يُقرّب صياغة المستخدم من ألفاظ المراجع.
const closestIdsFor = (question) => {
  const scope = scopeInfo(question);
  return retrieve(
    question,
    6,
    allowedBooks(question),
    scope.relaxed,
    localAnalysis(question)
  ).map((result) => result.id);
};

describe("تحليل السؤال للعثور على أقرب فتوى", () => {
  it("يجد حكم إطالة اللحية بصياغة «إطالة» لا «إسبال»", () => {
    expect(closestIdsFor("ما حكم إطالة اللحية").length).toBeGreaterThan(0);
    expect(closestIdsFor("ما حكم إطالة اللحية")).toContain("albani_fatawa_q008");
  });

  it("يربط القرض بفائدة بباب الربا", () => {
    expect(closestIdsFor("ما حكم أخذ قرض بفائدة")).toContain("zad_q086");
  });

  it("يربط كشف وجه المرأة بأبواب النقاب والحجاب", () => {
    expect(closestIdsFor("هل يجوز للمرأة كشف وجهها")).toContain(
      "albani_fatawa_q069"
    );
  });

  it("لا ينقل فتوى عن الكفر أو الدعوة جواباً عن حكم الموسيقى", () => {
    expect(closestIdsFor("ما حكم الموسيقى")).toEqual([]);
    expect(closestIdsFor("ما حكم الاستماع إلى الأغاني")).not.toContain(
      "albani_fatawa_q070"
    );
  });

  it("يبقي السؤال خارج المكتبة بلا إجابة", () => {
    expect(closestIdsFor("كيف أتعلم البرمجة")).toEqual([]);
    expect(closestIdsFor("من فاز بكأس العالم")).toEqual([]);
  });
});

describe("تضييق البحث على عالم واحد", () => {
  it("يعرف كتب ابن عثيمين (المجلد الأول والثاني والسابع والعشرين)", () => {
    const keys = scholarBookKeys("ibn-uthaymeen");
    expect(keys?.size).toBe(3);
    expect([...keys].some((key) => key.endsWith("||27"))).toBe(true);
    expect([...keys].some((key) => key.endsWith("||2"))).toBe(true);
    expect([...keys].some((key) => key.endsWith("||1"))).toBe(true);
  });

  it("يعيد نطاقاً فارغاً لعالم لا كتب له في المكتبة بعد", () => {
    expect(scholarBookKeys("albani")?.size).toBe(2);
    expect(scholarBookKeys("ibn-baz")?.size).toBe(0);
    // لا نبحث لابن باز في كتب غيره: النطاق فارغ فيُردّ «لا أدري» بلا مصادر.
    expect(idsForScholar("ما حكم التوسل؟", "ibn-baz")).toEqual([]);
  });

  it("يجيب من كتب الألباني وحدها", () => {
    const ids = idsForScholar("ما حكم الأذان الموحد؟", "albani");
    expect(ids).toContain("albani_fatawa_q039");
    expect(ids.every((id) => id.startsWith("albani_"))).toBe(true);
  });

  it("«تدبر» عام بلا تقييد فيبقى زاد المستقنع متاحاً", () => {
    expect(scholarBookKeys("general")).toBeNull();
    expect(idsFor("ما هي شروط البيع؟")).toContain("zad_q081");
  });

  it("البحث في كتب ابن عثيمين لا يعود إلى زاد أو ابن تيمية", () => {
    const keys = scholarBookKeys("ibn-uthaymeen");
    const scope = restrictToScholar(scopeInfo("ما هي شروط البيع؟"), keys);
    expect(scope.allowed).not.toBeNull();
    for (const key of scope.allowed) expect(keys?.has(key)).toBe(true);
    const ids = idsForScholar("ما هي شروط البيع؟", "ibn-uthaymeen");
    expect(ids.some((id) => id.startsWith("zad_"))).toBe(false);
    expect(ids.some((id) => id.startsWith("taymiyyah"))).toBe(false);
  });

  it("يجيب سؤال التوحيد من كتب ابن عثيمين وحدها", () => {
    const ids = idsForScholar("ما هو التوحيد؟", "ibn-uthaymeen");
    expect(ids.length).toBeGreaterThan(0);
    expect(
      ids.every(
        (id) => id.startsWith("othaymeen1_") || id.startsWith("othaymeen2_")
      )
    ).toBe(true);
  });

  it("يجيب سؤال التوسل من كتب ابن تيمية وحدها", () => {
    const ids = idsForScholar("ما حكم التوسل بغير الله؟", "ibn-taymiyyah");
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.some((id) => id.startsWith("taymiyyah"))).toBe(true);
    expect(ids.some((id) => id.startsWith("othaymeen"))).toBe(false);
  });

  it("يبقي التخفيف داخل الكتاب الموضوعي المطابق للعالم", () => {
    const uthaymeen = restrictToScholar(scopeInfo("فضل الدعوة إلى الله"), scholarBookKeys("ibn-uthaymeen"));
    expect(uthaymeen.relaxed).toBe(true);

    const fiqh = restrictToScholar(scopeInfo("ما هي شروط البيع؟"), scholarBookKeys("ibn-uthaymeen"));
    expect(fiqh.relaxed).toBe(false);
  });
});
