# AdFreeTube (Web App)

تطبيق ويب (PWA) لمشاهدة يوتيوب بدون إعلانات، والصوت بيكمل حتى والشاشة مطفأة. بيشتغل على **الآيفون والأندرويد** من نفس الكود.

## الرفع على GitHub Pages
1. اعمل repo جديد على GitHub (مثلاً `adfreetube`).
2. ارفع كل الملفات اللي بهالمجلد للـ root تبع الـ repo:
   ```bash
   git init && git add . && git commit -m "AdFreeTube"
   git branch -M main
   git remote add origin https://github.com/<username>/adfreetube.git
   git push -u origin main
   ```
3. بالـ repo: **Settings → Pages → Source: Deploy from a branch → `main` / `(root)`** ← Save.
4. بعد دقيقة بيصير الموقع على: `https://<username>.github.io/adfreetube/`

## التثبيت كتطبيق
- **آيفون:** افتح الرابط بـ Safari ← زر المشاركة ← **إضافة إلى الشاشة الرئيسية**.
- **أندرويد:** افتحه بـ Chrome ← ⋮ ← **تثبيت التطبيق**.

## كيف بيشتغل
- **بدون إعلانات:** الفيديوهات بتجي من [Piped API](https://docs.piped.video/docs/api-documentation/) مباشرة، فإعلانات يوتيوب ما بتوصل أصلاً.
- **تشغيل بالخلفية:**
  - الصوت بيشتغل بعنصر `<audio>` مستقل، والصورة بعنصر `<video>` مكتوم ومتزامن معه.
  - لما تطفي الشاشة، النظام بيوقف الصورة بس الصوت بيكمل، ولما ترجع الصورة بتتزامن من جديد.
- **شاشة القفل:** Media Session API بتعطيك أزرار تشغيل وإيقاف وتقديم والتالي على شاشة القفل والسماعات.
- **تبديل السيرفرات:** إذا وقف سيرفر Piped، التطبيق بيجرّب اللي بعده لحاله. فيك تضيف سيرفرات جديدة من الإعدادات ⚙، والقائمة المحدّثة موجودة بـ [TeamPiped/documentation](https://github.com/TeamPiped/documentation/blob/main/content/docs/public-instances/index.md).
- **روابط يوتيوب:** فيك تلصق رابط يوتيوب بخانة البحث وبيفتح المقطع مباشرة.

## الملفات
| الملف | الوظيفة |
|---|---|
| `index.html` | الواجهة |
| `style.css` | التصميم (داكن، RTL، مناسب للجوال) |
| `app.js` | البحث، المشغّل، المزامنة، Media Session، الإعدادات |
| `sw.js` | Service Worker لتخزين ملفات التطبيق |
| `manifest.webmanifest` | تعريف الـ PWA |

## ملاحظات
- **السيرفرات العامة:** سيرفرات Piped العامة أحياناً بتوقف، لأن يوتيوب بيحاربها. إذا ما اشتغل شي، اعمل "فحص السيرفرات" من الإعدادات، أو استضيف Piped على سيرفرك.
- **الاستخدام:** هالطريقة بتخالف شروط يوتيوب، فالتطبيق للاستخدام الشخصي بس.
