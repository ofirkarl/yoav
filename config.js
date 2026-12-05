/* יואב · מצלמה — הגדרות. CLIENT_ID מגיע מ-Google Cloud (ראו README). */
window.YOAV_CONFIG = {
  CLIENT_ID: '252123152123-6t9s10i0tu948u5h83vfg4prp3had4gs.apps.googleusercontent.com',
  ROOT_FOLDER_ID: '14kvkGvGa8lNRsbOwbIBBxHpwLNtK6Etl', // "מסמכים דו חודשי"
  AUTH_URL: 'https://oapnmkqmmglwbkcvmddv.supabase.co/functions/v1/yoav-auth', // שרת ההתחברות (Supabase, פרויקט yoav)
  FETCH_URL: 'https://oapnmkqmmglwbkcvmddv.supabase.co/functions/v1/yoav-fetch', // קבלות מקישור ב-SMS (Delek וכו')
  INBOX_URL: 'https://oapnmkqmmglwbkcvmddv.supabase.co/functions/v1/yoav-inbox', // SMS עם קבלות שהטלפון מעביר (MacroDroid)
  YOAV_URL: 'https://claude.ai/artifact/3md2Uma5oLdNmq7vs7yTFM'
};
