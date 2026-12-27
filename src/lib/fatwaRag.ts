/**
 * عميل خدمة fatwa-rag: مصدر إجابة محادثة `/ask` الوحيد.
 *
 * الخدمة مستودع مستقل (Cloudflare Worker + نصوص الفتاوى + Gemini) يبحث
 * في مجموعة كتب: مجموع فتاوى العثيمين، ومجموع فتاوى ابن تيمية، وزاد المستقنع،
 * ويعيد إجابة مسنودة إلى مصادرها.
 *
 * الواجهة: `POST {العنوان}/api/ask` بجسم `{question, limit, scholar}` وردّ
 * `{answer, sources[], searchMode}`. لا يُبنى أي رابط للموقع من طرفنا:
 * كل نصّ يعود من الخادم يُعرض كما جاء، ومعه مصدره.
 */

/** العالم الذي تُطلب الإجابة من كتبه. «تدبر» عام بلا تقييد. */
export type ScholarKey =
  | 'general'
  | 'ibn-uthaymeen'
  | 'ibn-taymiyyah'
  | 'albani'
  | 'ibn-baz';

export interface ScholarOption {
  key: ScholarKey;
  label: string;
}

/** خيارات قائمة «اسأل»، بالترتيب المعروض للمستخدم. */
export const SCHOLARS: ScholarOption[] = [
  { key: 'general', label: 'تدبر' },
  { key: 'ibn-uthaymeen', label: 'ابن عثيمين' },
  { key: 'ibn-taymiyyah', label: 'شيخ الاسلام ابن تيمية' },
  { key: 'albani', label: 'الألباني' },
  { key: 'ibn-baz', label: 'ابن باز' },
];

/** مرجع فتوى واحدة كما يعيدها الخادم (كتاب ومجلد وباب). */
export interface FatwaSource {
  /** معرّف الفتوى في قاعدة البيانات (مثل `vol27_q01`). */
  id: string;
  question_number?: string | null;
  question: string;
  answer: string;
  /** الباب/الفصل وصفحات الكتاب كما وردت في المصدر. */
  metadata?: {
    section?: string;
    subsection?: string;
    book_pages?: number[];
    is_complete?: boolean;
    note?: string;
  };
  source?: {
    book_title?: string;
    author?: string;
    volume?: number | string | null;
    volume_title?: string | null;
  };
}

export interface FatwaAnswerSet {
  /** السؤال بعد تنظيفه كما أُرسل إلى الخادم. */
  query: string;
  /** الإجابة المُعدّة من الخادم، تُعرض بنصّها. */
  answer: string;
  /** المصادر المسترجعة لبناء الإجابة. */
  sources: FatwaSource[];
  fetchedAt: number;
}

export type FatwaErrorCode =
  | 'network'
  | 'bad-response'
  | 'query-too-short'
  | 'not-configured'
  | 'server';

export class FatwaError extends Error {
  readonly code: FatwaErrorCode;

  constructor(code: FatwaErrorCode) {
    super(code);
    this.name = 'FatwaError';
    this.code = code;
  }
}

/** أقصى طول للسؤال يفرضه الخادم (MAX_QUERY_LENGTH). */
const MAX_QUERY = 1000;
/** أقصى عدد مصادر نعرضه لكل إجابة. */
const MAX_SOURCES = 6;

/**
 * عنوان الخدمة: `VITE_FATWA_API_URL` إن عُيّن، وإلا وكيل Vite المحلي
 * `/fatwa-api` أثناء التطوير. في البناء بلا عنوان مُضبط لا تُسأل الخدمة أصلاً.
 */
function endpoint(): string {
  const env = import.meta.env as Record<string, string | undefined>;
  const configured = (env.VITE_FATWA_API_URL ?? '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (import.meta.env.DEV) return '/fatwa-api';
  return '';
}

/** تنظيف السؤال: مسافات موحّدة وقصّ عند حدّ الخادم. */
export function fatwaQuery(question: string): string {
  return question.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
}

function normalizeSource(raw: unknown): FatwaSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<FatwaSource>;
  const question = typeof item.question === 'string' ? item.question : '';
  const answer = typeof item.answer === 'string' ? item.answer : '';
  if (!question && !answer) return null;
  const source =
    item.source && typeof item.source === 'object'
      ? {
          book_title:
            typeof item.source.book_title === 'string'
              ? item.source.book_title
              : undefined,
          author:
            typeof item.source.author === 'string'
              ? item.source.author
              : undefined,
          volume:
            typeof item.source.volume === 'number' ||
            typeof item.source.volume === 'string'
              ? item.source.volume
              : null,
          volume_title:
            typeof item.source.volume_title === 'string'
              ? item.source.volume_title
              : null,
        }
      : undefined;
  const metadata =
    item.metadata && typeof item.metadata === 'object'
      ? {
          section:
            typeof item.metadata.section === 'string'
              ? item.metadata.section
              : undefined,
          subsection:
            typeof item.metadata.subsection === 'string'
              ? item.metadata.subsection
              : undefined,
          book_pages: Array.isArray(item.metadata.book_pages)
            ? item.metadata.book_pages.filter(
                (page): page is number => typeof page === 'number',
              )
            : undefined,
          is_complete:
            typeof item.metadata.is_complete === 'boolean'
              ? item.metadata.is_complete
              : undefined,
          note:
            typeof item.metadata.note === 'string'
              ? item.metadata.note
              : undefined,
        }
      : undefined;
  return {
    id: typeof item.id === 'string' ? item.id : '',
    question_number:
      typeof item.question_number === 'string' ? item.question_number : null,
    question,
    answer,
    metadata,
    source,
  };
}

interface AskPayload {
  answer?: unknown;
  sources?: unknown;
}

/** خيارات طلب الإجابة: الإلغاء والعالم المختار. */
export interface AskOptions {
  signal?: AbortSignal;
  scholar?: ScholarKey;
}

/**
 * يسأل خدمة fatwa-rag ويعيد الإجابة مع مصادرها.
 *
 * غياب المصادر ليس خطأً: الإجابة نفسها تقول إن لم يجد شيئاً، ويعرض التطبيق
 * ذلك صراحةً بدل اختلاق نتيجة. `scholar` يضيّق البحث على كتب عالم واحد،
 * و«general» يبحث في كل الكتب.
 */
export async function askFatwaRag(
  question: string,
  options: AskOptions = {},
): Promise<FatwaAnswerSet> {
  const query = fatwaQuery(question);
  if (query.length < 2) throw new FatwaError('query-too-short');

  const base = endpoint();
  if (!base) throw new FatwaError('not-configured');

  let response: Response;
  try {
    response = await fetch(`${base}/api/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        question: query,
        limit: MAX_SOURCES,
        scholar: options.scholar ?? 'general',
      }),
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new FatwaError('network');
  }

  if (response.status === 400) throw new FatwaError('query-too-short');
  if (response.status >= 500) throw new FatwaError('server');
  if (!response.ok) throw new FatwaError('bad-response');

  let payload: AskPayload;
  try {
    payload = (await response.json()) as AskPayload;
  } catch {
    throw new FatwaError('bad-response');
  }
  if (typeof payload.answer !== 'string' || !Array.isArray(payload.sources)) {
    throw new FatwaError('bad-response');
  }

  const sources = payload.sources
    .map(normalizeSource)
    .filter((source): source is FatwaSource => source !== null)
    .slice(0, MAX_SOURCES);

  const grounded = groundedFatwaAnswer(payload.answer, sources);
  return {
    query,
    answer: grounded.answer,
    sources: grounded.sources,
    fetchedAt: Date.now(),
  };
}

/**
 * بوابة RAG في العميل: لا تُعرض إلا «لا أدري» بلا مصادر، أو نصّ حرفي مقتposes
 * من جواب أحد المصادر المسترجعة. أي إجابة لا تجتاز هذا الفحص تُستبدل بـ«لا أدري».
 * يُطبَّع النصّ للمقارنة فقط، وتُعرض الإجابة بنصّها الأصلي كما وردت.
 */
export function groundedFatwaAnswer(
  answer: string,
  sources: FatwaSource[],
): { answer: string; sources: FatwaSource[] } {
  const value = String(answer ?? '').trim();
  if (!sources.length || !value || /^لا\s*أ?دري/.test(value)) {
    return { answer: 'لا أدري', sources: [] };
  }
  const key = ragKey(value);
  if (key.length < 8) return { answer: 'لا أدري', sources: [] };
  const grounded = sources.some((source) => ragKey(source.answer).includes(key));
  return grounded ? { answer: value, sources } : { answer: 'لا أدري', sources: [] };
}

/** تطبيع خفيف للمقارنة الحرفية: يوحّد رسم الحروف ويحذف التشكيل والترقيم. */
function ragKey(text: string): string {
  return text
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** سطر بيانات مصدر الفتوى: المجلد والباب وصفحات الكتاب. */
export function sourceMeta(source: FatwaSource): string {
  const bits: string[] = [];
  const volume = source.source?.volume;
  if (volume !== null && volume !== undefined && `${volume}`.trim()) {
    bits.push(`المجلد ${arabic(volume)}`);
  }
  const volumeTitle = source.source?.volume_title;
  if (volumeTitle) bits.push(volumeTitle);
  const section = source.metadata?.section;
  if (section) bits.push(section);
  const pages = source.metadata?.book_pages;
  if (pages && pages.length) {
    bits.push(`ص ${pages.map((page) => arabic(page)).join('، ')}`);
  }
  const number = source.question_number;
  if (number) bits.push(`رقم السؤال ${number}`);
  return bits.join(' · ');
}

function arabic(value: number | string): string {
  return String(value).replace(
    /\d/g,
    (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)],
  );
}
