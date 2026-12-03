import { arabicNumber } from './quran';

/**
 * عبارات محادثة الفتاوى.
 *
 * الجواب نفسه لا يُصاغ هنا: الإجابة تأتي من خدمة fatwa-rag بنصّها، وهذه
 * العبارات مجرّد ترحيب وتقديم للمصادر، تُختار من قوائم ثابتة، ولا تحتوي
 * حكماً شرعياً ولا تخترع نتيجة.
 */

const OPENINGS = [
  'أهلاً وسهلاً بك، بحثتُ لك في فتاوى الشيخ العثيمين.',
  'بارك الله فيك، هذا ما وجدته في فتاوى الشيخ محمد بن صالح العثيمين.',
  'حياك الله، وهذا جواب من فتاوى الشيخ العثيمين.',
  'أبشر، تفضّل ما وقفت عليه في مجموع فتاوى الشيخ العثيمين.',
  'تفضّل، إليك الجواب مع مصادرها من فتاوى الشيخ العثيمين.',
  'جزاك الله خيراً، وهذا ما ورد في فتاوى الشيخ العثيمين.',
  'نفع الله بك، هذا ما وجدته في المجلد ٢٧ من الفتاوى.',
];

const MISSING = [
  'لم أجد فتوى مطابقة لهذا السؤال في المجموعة.',
  'لا توجد فتوى مطابقة لهذه الصياغة في المجلد المتاح.',
  'لم أرَ في الفتاوى المسترجعة ما يجيب عن هذا بوضوح.',
];

/** أول رسالة في محادثة فارغة. */
export const WELCOME =
  'أهلاً وسهلاً. اسأل عن مسألة شرعية، وأبحث لك في فتاوى الشيخ محمد بن صالح العثيمين (المجلد ٢٧: الدعوة والأمر بالمعروف والنهي عن المنكر) وأعرض الجواب مع مصادرها.';

/** تنبيه ثابت أسفل الإجابة والمصادر. */
export const DISCLAIMER =
  'الجواب مصاغ من فتاوى الشيخ العثيمين مع ذكر مصادرها، لا من عندنا.';

/** الإجابات المحفوظة قديماً من الدرر تُعرض كما حُفظت، ولا يبحث بها من جديد. */
export const DORAR_DISCLAIMER =
  'النقول معروضة كما وردت في الدرر السنية، ولم نضف إليها حكماً.';

export const NOT_FOUND =
  'جرّب كلمة أخرى أقرب للموضوع، أو اسأل سؤالاً أعمّ.';

/**
 * حين لا نجد جواباً: نقول ذلك صراحةً ولا نفتئ على المسألة باجتهاد من عندنا.
 */
export const NO_ANSWER =
  'لا أدري بامكانك مراجعة من تثق في علمه في هذه المسألة.';

/** النصوص عرض منقولة، لا تعليق ولا استنباط من التطبيق. */
export const NO_AUTHENTIC =
  'النقول معروضة كما وردت في المصدر، ولا نزيد عليها شيئاً من عندنا.';

/** فشل تحميل بعض الإجابات لا يُسقط الجواب كله. */
export const PARTIAL = 'تعذّر تحميل بعض الإجابات هذه المرة.';

/** ترتيب مستقر لكل محادثة، حتى لا يتغيّر الترحيب عند إعادة تحميل الصفحة. */
export function seedFor(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function pick(lines: string[], seed: number): string {
  return lines[Math.abs(Math.trunc(seed)) % lines.length];
}

export function openingFor(seed: number): string {
  return pick(OPENINGS, seed);
}

export function missingFor(seed: number): string {
  return pick(MISSING, seed);
}

/**
 * صيغة العدد بالعربية: نتيجة واحدة، نتيجتان، ٣ نتائج، ١١ نتيجة.
 */
export function resultsWord(count: number): string {
  if (count === 1) return 'نتيجة واحدة';
  if (count === 2) return 'نتيجتين';
  const rest = count % 100;
  if (rest >= 3 && rest <= 10) return `${arabicNumber(count)} نتائج`;
  return `${arabicNumber(count)} نتيجة`;
}

/**
 * سطر يبيّن كم مصدراً استندت إليه الإجابة: «اعتمدت على ٣ فتوى …».
 * لا يذكر حكماً ولا نتيجة غير موجودة.
 */
export function sourceCountLine(query: string, count: number): string {
  const topic = query.trim();
  const echo = topic && topic.length <= 48 ? ` عن «${topic}»` : '';
  const word =
    count === 1
      ? 'فتوى واحدة'
      : count === 2
        ? 'فتويتان'
        : `${arabicNumber(count)} فتوى`;
  return `اعتمدت الإجابة على ${word}${echo} من فتاوى الشيخ العثيمين.`;
}

/** سطر النتائج للإجابات الدررية المحفوظة على الجهاز. */
export function dorarCountLine(query: string, count: number): string {
  const topic = query.trim();
  const echo = topic && topic.length <= 48 ? ` عن «${topic}»` : '';
  return `وجدت ${resultsWord(count)}${echo} في الدرر السنية.`;
}
