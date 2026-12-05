# خدمة الفتاوى على Cloudflare Workers

نسخة خفيفة من مستودع `fatwa-rag` تُنشر على Cloudflare Workers، وتحمل الفتاوى
الـ104 (مجموع فتاوى الشيخ العثيمين — المجلد ٢٧) داخل الحزمة، فلا تحتاج اتصالاً
بقاعدة البيانات وقت التشغيل.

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

الخدمة لمجلد «الدعوة والأمر بالمعروف والنهي عن المنكر» فقط، وأي سؤال خارج
هذا النطاق يُردّ برسالة نطاق واضحة بلا مصادر بدل إرجاع فتوى لا تجيب عنه.

## تحديث البيانات

`data/fatwas.json` مُصدَّر من قاعدة `fatwa-rag` (عبر `GET /api/fatwas`). لتحديثه
أعد التصدير من الخدمة الأصلية ثم أعد النشر.
