import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  BookOpenText,
  Headphones,
  ListChecks,
  MessageCircle,
  Mic,
  Sparkles,
  Target,
  TriangleAlert,
} from 'lucide-react';

/**
 * صفحة تعريفية تظهر لغير المسجّلين على المسار الجذري.
 * النص هنا مقصود أن يكون مقروءاً لزواحف البحث: عنوان واحد، شرح واضح،
 * وأسئلة شائعة مطابقة لبيانات FAQPage في index.html.
 */

const features = [
  {
    icon: Mic,
    title: 'تسميع القرآن بصوتك',
    text: 'أخفِ الآيات واقرأ من ذاكرتك، ويتتبّع التطبيق الكلمات التي يسمعها من تلاوتك كلمة بكلمة.',
  },
  {
    icon: ListChecks,
    title: 'تتبّع الأخطاء دون توقّف',
    text: 'الكلمة الخاطئة تُلوَّن وتُسجَّل مع نغمة خفيفة، ثم يكمل التتبّع معك بدل أن يقطع تلاوتك.',
  },
  {
    icon: Target,
    title: 'خريطة حفظ ومراجعة',
    text: 'علّم ما أتممت حفظه، وشاهد الكلمات المتكررة الخطأ لتذاكر ما تفلّت من حفظك.',
  },
  {
    icon: BookOpen,
    title: 'تفسير ابن كثير',
    text: 'تفسير الآيات في مكانها أثناء القراءة، مع الانتقال المباشر إلى الآية التي تريدها.',
  },
  {
    icon: MessageCircle,
    title: 'فتاوى تدبّر',
    text: 'اسأل عن حكم أو شرط بصياغتك، وتأتيك الإجابة من كتب العلماء مع ذكر المصدر، وإلا قال «لا أدري».',
  },
  {
    icon: Headphones,
    title: 'عربي بالكامل ومجاني',
    text: 'واجهة عربية من اليمين إلى اليسار، بلا حسابات ولا اشتراكات، وقابل للتثبيت على الشاشة.',
  },
];

const steps = [
  {
    n: '١',
    title: 'اختر السورة والهدف',
    text: 'حدّد السورة التي تحفظها وهدفك اليومي من الآيات، ثم ابدأ حلقة التسميع.',
  },
  {
    n: '٢',
    title: 'أخفِ الآيات واقرأ',
    text: 'تُخفى الآيات لتنطق من ذاكرتك، ويتابع التطبيق كلماتك عبر التعرّف الصوتي في متصفحك.',
  },
  {
    n: '٣',
    title: 'راجع ما تعثّرت فيه',
    text: 'راجع الكلمات الملوّنة وسجل الأخطاء، وأعد الآية حتى يثبت حفظها.',
  },
];

const faqs = [
  {
    q: 'كيف أسمّع القرآن أونلاين؟',
    a: 'افتح تدبّر، اختر السورة، ثم أخفِ الآيات وابدأ التلاوة بصوتك. يتتبّع التطبيق الكلمات التي يسمعها ويلوّن موضع الخطأ، ويمكنك التتبّع اليدوي كلمة بعد كلمة إن لم يعمل الميكروفون.',
  },
  {
    q: 'هل تطبيق تدبّر مجاني؟',
    a: 'نعم، تدبّر مجاني بالكامل: لا حساب ولا اشتراك ولا إعلانات. نص المصحف والتفسير والفتاوى المضمّنة متاحة دون مقابل.',
  },
  {
    q: 'هل يعمل التطبيق بدون إنترنت؟',
    a: 'نص المصحف والتفسير والفتاوى المضمّنة تبقى على جهازك وتعمل بعد أول تحميل. أما التعرّف الصوتي فيعتمد على متصفحك وقد يحتاج اتصالاً أثناء التسميع.',
  },
  {
    q: 'كيف يساعدني في مراجعة الحفظ المتفلت؟',
    a: 'يسجّل تدبّر كل كلمة تعثّرت فيها، ويجمع الكلمات المتكررة الخطأ في الرئيسية لتذاكرها أولاً، فيعود الحفظ المتفلت إلى موضعه تدريجياً.',
  },
  {
    q: 'هل يوقفني التطبيق عند الخطأ؟',
    a: 'لا. عند الخطأ تُلوَّن الكلمة ويُصدر نغمة خفيفة ويستمر التتبّع، حتى لا تنقطع تلاوتك. ويمكنك إزالة الخطأ إذا كان علمًا خاطئًا.',
  },
  {
    q: 'من أين تأتي إجابات فتاوى تدبّر؟',
    a: 'تُستخرج الإجابات من كتب العلماء المضمّنة داخل التطبيق مع ذكر اسم الكتاب والمصدر. وإذا لم يوجد جواب موثوق في المصادر يقول التطبيق «لا أدري» ولا يخترع فتوى.',
  },
  {
    q: 'هل يدعم إخفاء الآيات؟',
    a: 'نعم، إخفاء الآيات أصل التجربة في تدبّر: تُخفي الآيات لتنطق من ذاكرتك، ثم تكشفها للمقارنة والمراجعة.',
  },
];

export function Welcome() {
  return (
    <div className="welcome">
      <header className="welcome-bar">
        <span className="brand-mark">تدبّر</span>
        <Link className="btn btn-primary btn-sm" to="/onboarding">
          ابدأ الآن
          <ArrowLeft size={16} aria-hidden />
        </Link>
      </header>

      <main className="welcome-main">
        <section className="welcome-hero">
          <span className="pill pill-soft">
            <Sparkles size={14} aria-hidden />
            رفيق حفظ القرآن الكريم
          </span>
          <h1>تسميع القرآن بالذكاء الاصطناعي: اقرأ من ذاكرتك ونحن نتابع</h1>
          <p className="welcome-lead">
            تدبّر تطبيق عربي مجاني لحفظ القرآن الكريم وإخفاء الآيات. تتلو بصوتك،
            فيتتبّع التطبيق الكلمات التي يسمعها، ويعلّم موضع الخطأ دون أن يوقفك،
            ويجمع لك ما تفلّت من حفظك لتُراجعه، مع تفسير ابن كثير وفتاوى تدبّر
            المسنودة إلى كتب العلماء.
          </p>
          <div className="welcome-cta">
            <Link className="btn btn-primary" to="/onboarding">
              <Mic size={17} aria-hidden />
              ابدأ التسميع مجاناً
            </Link>
            <Link className="btn btn-secondary" to="/ask">
              <MessageCircle size={17} aria-hidden />
              اسأل فتاوى تدبّر
            </Link>
          </div>
          <p className="muted welcome-note">
            لا حساب ولا اشتراك · عربي بالكامل · يعمل على الجوال والحاسوب
          </p>
        </section>

        <section className="welcome-section" aria-labelledby="features-title">
          <h2 id="features-title">ما الذي يقدّمه تدبّر؟</h2>
          <div className="welcome-grid">
            {features.map(({ icon: Icon, title, text }) => (
              <article className="card welcome-card" key={title}>
                <span className="feature-icon">
                  <Icon size={19} aria-hidden />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="welcome-section" aria-labelledby="how-title">
          <h2 id="how-title">كيف تسمّع في ثلاث خطوات؟</h2>
          <ol className="welcome-steps">
            {steps.map(({ n, title, text }) => (
              <li key={n}>
                <span className="welcome-step-n">{n}</span>
                <span>
                  <strong>{title}</strong>
                  <small>{text}</small>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <div className="notice notice-warn">
          <TriangleAlert size={17} aria-hidden />
          <span>
            التتبّع يعتمد على الكلمات التي يسمعها محرّك التعرّف في متصفحك، ولا
            يتقدّم بالمؤقّت أو الصمت. وإن رفضت إذن الميكروفون فالتتبّع اليدوي متاح
            كلمة بعد كلمة.
          </span>
        </div>

        <section className="welcome-section" aria-labelledby="faq-title">
          <h2 id="faq-title">أسئلة شائعة</h2>
          <div className="welcome-faq">
            {faqs.map(({ q, a }) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="welcome-section welcome-books" aria-labelledby="books-title">
          <h2 id="books-title">مصادر الفتاوى والتفسير</h2>
          <p>
            تُستخرج فتاوى تدبّر من كتب العلماء المضمّنة في التطبيق، ومنها «مجموع
            فتاوى شيخ الإسلام ابن تيمية»، و«مجموع فتاوى ورسائل الشيخ محمد بن صالح
            العثيمين»، و«زاد المستقنع في اختصار المقنع» في الفقه، مع اسم الكتاب
            والمصدر في كل إجابة. والتفسير من تفسير ابن كثير. ويمكن إضافة كتب أخرى
            إلى المصدر نفسه دون تغيير واجهة التطبيق.
          </p>
          <div className="welcome-cta">
            <Link className="btn btn-primary" to="/onboarding">
              <BookOpenText size={17} aria-hidden />
              ابدأ رحلة الحفظ
            </Link>
            <Link className="btn btn-ghost" to="/ask">
              جرّب سؤالاً في الفتاوى
            </Link>
          </div>
        </section>
      </main>

      <footer className="welcome-foot">
        <span className="brand-mark brand-sm">تدبّر</span>
        <nav aria-label="روابط سريعة">
          <Link to="/onboarding">التسميع</Link>
          <Link to="/ask">فتاوى تدبّر</Link>
          <Link to="/tafsir">التفسير</Link>
        </nav>
        <small className="muted">
          تدبّر — رفيق حفظ القرآن الكريم. عربي، مجاني، ويعمل دون حساب.
        </small>
      </footer>
    </div>
  );
}
