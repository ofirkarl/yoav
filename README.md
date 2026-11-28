# יואב · מצלמה — הוראות הקמה

אפליקציית מצלמה קטנה שרצה מחוץ ל-Claude, ולכן המצלמה עובדת בה. כל צילום עולה ישר לתיקיית החודשיים ב-Drive (מתחת ל"מסמכים דו חודשי"), באותו שם תיקייה ש"יואב" משתמש בו. אם אין קליטה, הצילום נשמר בטלפון ועולה כשהחיבור חוזר.

שני שלבים דורשים אותך: יצירת המאגר ב-GitHub, וקבלת מזהה התחברות מ-Google. בסך הכול זה בערך 15 דקות.

## 1. GitHub: מאגר ואתר

1. היכנס ל-https://github.com/new
2. בשדה Repository name כתוב `yoav`, בחר **Public** ולחץ **Create repository**.
3. בעמוד שנפתח לחץ על הקישור **uploading an existing file**, גרור לשם את כל הקבצים מהתיקייה (index.html, config.js, sw.js, manifest.webmanifest, icon.svg, icon-512.png, README.md) ולחץ **Commit changes**.
4. עבור ל-**Settings → Pages**. תחת Source בחר **Deploy from a branch**, Branch: **main**, תיקייה **/ (root)**, ולחץ **Save**.
5. אחרי דקה או שתיים האתר יעלה בכתובת: `https://ofirkarl.github.io/yoav/`

## 2. Google: מזהה התחברות (Client ID)

1. היכנס ל-https://console.cloud.google.com/projectcreate וצור פרויקט בשם `yoav`.
2. הפעל את Drive API: https://console.cloud.google.com/apis/library/drive.googleapis.com ולחץ **Enable**.
3. מסך ההסכמה: **APIs & Services → OAuth consent screen** (או Google Auth Platform → Branding).
   - User type: **External**.
   - App name: `יואב מצלמה`. ב-Support email ובפרטי הקשר כתוב את המייל שלך.
   - תחת **Audience / Test users** הוסף את `ofirkarl@gmail.com`.
   - השאר את האפליקציה במצב **Testing**. אין צורך באימות של Google.
4. **Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - תחת **Authorized JavaScript origins** הוסף `https://ofirkarl.github.io` (בלי לוכסן ובלי נתיב).
   - לחץ **Create** והעתק את ה-Client ID. הוא מסתיים ב-`.apps.googleusercontent.com`.
5. ב-GitHub פתח את `config.js`, לחץ על העיפרון והחלף את `PASTE_GOOGLE_OAUTH_CLIENT_ID_HERE.apps.googleusercontent.com` במזהה שהעתקת. אחר כך לחץ **Commit changes**.

## 3. בטלפון

1. פתח את `https://ofirkarl.github.io/yoav/` ב-Chrome.
2. לחץ **התחבר עם Google** ואשר. מכיוון שהאפליקציה במצב Testing, Google יציג אזהרה "Google hasn't verified this app". לחץ **Continue**.
3. אשר גישה למצלמה.
4. בתפריט ⋮ בחר **הוסף למסך הבית**. מעכשיו זה נפתח כמו אפליקציה רגילה.

## איך זה עובד

- למעלה בוחרים שיוך (דלק, ארנונה וכו'). הוא נשמר בשם הקובץ ובמאפייני הקובץ ב-Drive.
- שם הקובץ: `מצלמה · דלק · 2026-11-28 14-05-33.jpg`.
- התיקייה נקבעת לפי התאריך, למשל `2026 11-12 נובמבר–דצמבר`. אם היא לא קיימת, היא נוצרת.
- אחרי כל העלאה האפליקציה בודקת ב-Drive שהקובץ באמת שם, ורק אז מסמנת ✓.
- לחיצה על התמונה האחרונה מבטלת אותה, אבל רק אם היא עוד לא עלתה.

## הערות

- ההרשאה (scope) היא `drive` המלאה, כי האפליקציה צריכה לכתוב לתיקייה שלא היא יצרה. הטוקן נשמר רק בדפדפן שלך, ולא עובר דרך שום שרת אחר.
- במצב Testing, Google מבקש להתחבר מחדש מדי פעם (בערך פעם בשבוע). הצילומים לא אובדים בזמן הזה, הם ממתינים בתור.
