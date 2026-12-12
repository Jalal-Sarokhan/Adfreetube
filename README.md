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
- **السيرفر بالبيت (`server/`):** الكمبيوتر بالبيت بيشغّل بـ Docker سيرفر صغير مبني على [yt-dlp](https://github.com/yt-dlp/yt-dlp)، وبيمرّر الفيديو والصوت للتطبيق. فما في إعلانات أصلاً، ويوتيوب بيشوف عنوان IP عادي تبع بيت.
- **الوصول من برّا:** Cloudflare Tunnel بيعطي السيرفر عنوان https عام. العنوان بيتغيّر مع كل إعادة تشغيل، و`server/start-server.ps1` بيكتبه تلقائياً بـ `config.json`، والتطبيق بيقراه من هونيك.
- **تجهيز المقطع:** يوتيوب بيفتح روابط المقطع بعد ~30 ثانية. السيرفر بيجهّز أول نتائج البحث والمقطع التالي مسبقاً، فغالباً بيشتغل فوراً. وإذا لأ، التطبيق بيعرض عدّاد.
- **تشغيل بالخلفية:** الصوت بعنصر `<audio>` مستقل والصورة بـ `<video>` مكتوم ومتزامن معه، فلما تطفي الشاشة الصوت بيكمل.
- **شاشة القفل:** Media Session API بتعطيك أزرار تشغيل وإيقاف وتقديم والتالي.

## السيرفر (مرة وحدة على الكمبيوتر)
1. لازم يكون Docker Desktop مثبّت.
2. شغّل بـ PowerShell:
   ```powershell
   powershell -ExecutionPolicy Bypass -File server\install-autostart.ps1
   ```
   هاد بيخلّي السيرفر يشتغل لحاله مع كل تسجيل دخول لويندوز، وبيمنع الكمبيوتر ينام وهو على الكهربا.
3. السجل موجود بـ `server/server.log`.

## الملفات
| الملف | الوظيفة |
|---|---|
| `index.html`, `style.css`, `app.js` | التطبيق |
| `sw.js`, `manifest.webmanifest` | الـ PWA |
| `config.json` | عنوان السيرفر الحالي (بيتحدّث تلقائياً) |
| `server/backend/server.py` | السيرفر (API + تمرير الفيديو) |
| `server/docker-compose.yml` | السيرفر + Cloudflare Tunnel |
| `server/start-server.ps1` | تشغيل ومراقبة السيرفر ونشر العنوان |

## ملاحظات
- لازم الكمبيوتر بالبيت يكون شغّال ومتصل بالنت، وإلا التطبيق ما بيقدر يجيب شي.
- yt-dlp بيتحدّث تلقائياً كل يوم، فإذا يوتيوب غيّر شي غالباً بيتصلّح لحاله.
- هالطريقة بتخالف شروط يوتيوب، فالتطبيق للاستخدام الشخصي بس.
