/** SEO خفيف لتطبيق أحادي الصفحة: يحدّث العنوان ووصف الصفحة حسب المسار. */

const SITE = 'https://tadabbur-quran-elc.pages.dev/';
const NAME = 'تدبّر';
const DEFAULT_TITLE = 'تدبّر — تسميع القرآن بالذكاء الاصطناعي وإخفاء الآيات';
const DEFAULT_DESCRIPTION =
  'تطبيق عربي مجاني لتسميع القرآن بالذكاء الاصطناعي: أخفِ الآيات واقرأ من ذاكرتك، يتتبّع الأخطاء دون أن يوقفك، مع مراجعة الحفظ وتفسير ابن كثير وفتاوى تدبّر.';

interface Meta {
  title: string;
  description: string;
  /** مسار canonical (بدون نطاق). يُترك الجذر افتراضياً لمسارات الـ hash. */
  path?: string;
  noindex?: boolean;
}

const ROUTES: Record<string, Meta> = {
  '/': { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, path: '/' },
  '/ask': {
    title: 'فتاوى تدبّر — اسأل وابحث في كتب العلماء | تدبّر',
    description:
      'اسأل سؤالاً شرعياً بصياغتك واحصل على جواب مستخرج من كتب العلماء المضمّنة مع ذكر المصدر، أو «لا أدري» عند عدم وجود نص موثوق.',
    path: '/',
  },
  '/tafsir': {
    title: 'تفسير ابن كثير للقرآن الكريم | تدبّر',
    description:
      'اقرأ تفسير ابن كثير لآيات القرآن الكريم في مكانها، مع التنقّل بين السور والآيات بسهولة داخل تطبيق تدبّر.',
    path: '/',
  },
  '/memorize': {
    title: 'تسميع القرآن وحفظه | تدبّر',
    description:
      'سمّع القرآن من ذاكرتك مع إخفاء الآيات وتتبع الأخطاء كلمة بكلمة، ومراجعة ما تفلّت من الحفظ.',
    path: '/',
  },
  '/read': {
    title: 'قراءة القرآن الكريم | تدبّر',
    description: 'اقرأ القرآن الكريم بواجهة عربية واضحة مع إخفاء الآيات للتسميع من الذاكرة.',
    path: '/',
  },
  '/hadith': {
    title: 'أحاديث نبوية | تدبّر',
    description: 'تصفّح أحاديث نبوية مختارة داخل تطبيق تدبّر.',
    path: '/',
  },
  '/tajweed': {
    title: 'التجويد | تدبّر',
    description: 'تعلم أحكام التجويد الأساسية داخل تطبيق تدبّر.',
    path: '/',
  },
  '/activity': {
    title: 'نشاط الحفظ | تدبّر',
    description: 'تابع نشاطك في حفظ القرآن ومراجعة الأخطاء.',
    path: '/',
  },
  '/settings': {
    title: 'الإعدادات | تدبّر',
    description: 'إعدادات تطبيق تدبّر.',
    path: '/',
  },
  '/onboarding': {
    title: 'ابدأ الحفظ | تدبّر',
    description: DEFAULT_DESCRIPTION,
    path: '/',
  },
};

function upsertMeta(selector: string, attr: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    const [name, content] = attr.split('=');
    if (name && content) el.setAttribute(name, content.replace(/"/g, ''));
    document.head.appendChild(el);
  }
  el.setAttribute('content', value);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function matchRoute(pathname: string): Meta {
  if (ROUTES[pathname]) return ROUTES[pathname];
  if (pathname.startsWith('/tafsir/')) {
    const parts = pathname.split('/').filter(Boolean);
    const surah = parts[1];
    const ayah = parts[2];
    if (surah && ayah) {
      return {
        title: `تفسير سورة ${surah} الآية ${ayah} — ابن كثير | تدبّر`,
        description: `تفسير ابن كثير للآية ${ayah} من سورة ${surah} في القرآن الكريم.`,
        path: '/',
      };
    }
    return ROUTES['/tafsir'];
  }
  if (pathname.startsWith('/read/')) return ROUTES['/read'];
  return { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, path: '/' };
}

export function applySeo(pathname: string) {
  const meta = matchRoute(pathname);
  document.title = meta.title;

  upsertMeta('meta[name="description"]', 'name="description"', meta.description);
  upsertMeta('meta[property="og:title"]', 'property="og:title"', meta.title);
  upsertMeta('meta[property="og:description"]', 'property="og:description"', meta.description);
  upsertMeta('meta[name="twitter:title"]', 'name="twitter:title"', meta.title);
  upsertMeta('meta[name="twitter:description"]', 'name="twitter:description"', meta.description);

  const canonical = new URL(meta.path || '/', SITE).toString();
  upsertLink('canonical', canonical);
  upsertMeta('meta[property="og:url"]', 'property="og:url"', canonical);
  upsertMeta('meta[name="twitter:url"]', 'name="twitter:url"', canonical);
}
