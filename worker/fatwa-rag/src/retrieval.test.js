import { describe, expect, it } from "vitest";
import { allowedBooks, pickFallback, retrieve } from "./index.js";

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
