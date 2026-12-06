# خدمة الفتاوى على Cloudflare Workers

نسخة خفيفة من مستودع `fatwa-rag` تُنشر على Cloudflare Workers، وتحمل الفتاوى
داخل الحزمة، فلا تحتاج اتصالاً بقاعدة البيانات وقت التشغيل. تحوي حالياً
مجلد العثيمين ٢٧ (١٠٤ فتاوى)، ومجلد ابن تيمية ١ (٣٤ فتوى)، وزاد المستقنع
(٢٨٥ مقطعاً)، ويمكن إضافة كتب أخرى بالخطوات في
[`ADDING_BOOKS.md`](./ADDING_BOOKS.md). إن لم يوجد جواب في المصادر يعيد
الخادم «لا أدري» بلا مصادر.

## التشغيل

```bash
npm install
npx wrangler deploy
```

ثم عيّن رابط العامل في متغيّر المستودع `VITE_FATWA_API_URL`
(Settings → Variables → Actions) وأعد نشر الموقع.

## المفتاح (اختياري)

بدون مفتاح تعمل الخدمة وتعيد نصّ أقرب فتوى كما هو مع بقية المصادر. لإضافة
الصياغة الكاملة:

```bash
npx wrangler secret put GEMINI_API_KEY
# اختياري:
npx wrangler secret put GEMINI_CHAT_MODEL   # الافتراضي gemini-3.5-flash
```

## المسارات

- `GET /health`
- `GET /api/fatwas?page=&limit=&type=&section=`
- `GET /api/fatwas/:id`
- `GET /api/search?q=&limit=`
- `POST /api/ask` بجسم `{ "question": "...", "limit": 5 }`

نطاق البحث يُضبط من `data/books.json`: المجلدات الموضوعية (مثل مجلد الدعوة)
تُحدّد لها `scope_roots`، والكتب العامة تبقى بلا قيود. أي سؤال خارج نطاق كل
المصادر يُردّ برسالة نطاق واضحة بلا مصادر بدل إرجاع فتوى لا تجيب عنه.

## تحديث البيانات وإضافة الكتب

- `data/fatwas.json` سجلات الفتاوى، و`data/books.json` بيان الكتب ونطاقها.
- لإضافة كتاب جديد استخدم `scripts/add-book.mjs` ثم أعد النشر؛ التفاصيل
  الكاملة في [`ADDING_BOOKS.md`](./ADDING_BOOKS.md).
- لتحديث مجلد موجود أعد تصديره من الخدمة الأصلية ثم شغّل السكربت مع
  `--replace-book`.
