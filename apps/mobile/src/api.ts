import { API_URL } from "./config";

const TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 120_000;

/** status 0 means that no response arrived from the server. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
    // Babel compiles classes for Hermes, where extending Error can lose the prototype.
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export const isSessionExpired = (error: unknown) => error instanceof ApiError && error.status === 401;

export const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const KNOWN_MESSAGES: Record<string, string> = {
  "An account with this email already exists.": "هذا البريد مسجّل مسبقاً. جرّب تسجيل الدخول.",
  "This account identifier is already in use.": "هذا البريد مسجّل مسبقاً. جرّب تسجيل الدخول.",
  "Email or password is incorrect.": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
  "This email already has a password account.": "هذا البريد مسجّل بكلمة مرور. ادخل بالبريد وكلمة المرور.",
  "Google sign-in failed.": "تعذّر الدخول عبر Google. حاول مجدداً.",
  "Session is invalid or expired.": "انتهت الجلسة. سجّل الدخول من جديد.",
  "This username is already taken.": "المعرّف غير متوفر. اختر اسماً آخر.",
  "Username was not found.": "لا يوجد مستخدم بهذا المعرّف.",
  "WASL ID was not found.": "لم يتم العثور على معرّف WASL هذا.",
  "You cannot start a direct conversation with yourself.": "لا يمكنك بدء محادثة مع نفسك.",
  "Conversation not found.": "المحادثة غير متاحة.",
  "Message not found.": "الرسالة غير موجودة.",
  "Status text is too long.": "النص طويل. الحد 500 حرف.",
  "Too many active statuses.": "وصلت للحد الأقصى من الحالات اليوم.",
  "User is already blocked.": "المستخدم محظور مسبقاً.",
  "You have already reported this user recently.": "لقد أبلغت عن هذا المستخدم مؤخراً.",
  "Only JPEG, PNG, WebP images, PDF documents and voice messages are supported.": "الملفات المدعومة: صور JPEG وPNG وWebP وملفات PDF والرسائل الصوتية.",
  "The password is incorrect.": "كلمة السر غير صحيحة.",
  "The username does not match.": "المعرّف غير مطابق.",
  "This account has no password.": "هذا الحساب يدخل عبر Google وليس له كلمة سر.",
  "This account already has the badge.": "حسابك موثّق.",
  "Your request is being reviewed.": "طلبك قيد المراجعة.",
  "You can ask for the badge again after 30 days.": "تقدر تطلب التوثيق من جديد بعد 30 يوماً.",
  "Too many reels.": "وصلت للحد الأقصى من الريلز. حاول غداً أو احذف مقطعاً قديماً.",
  "Reel storage is full.": "مساحة الريلز ممتلئة حالياً.",
  "Reel not found.": "هذا المقطع لم يعد متاحاً.",
  "The video is too long.": "الفيديو أطول من دقيقة.",
  "The video is damaged or incomplete.": "وصل الفيديو ناقصاً. حاول النشر من جديد.",
  "Upload not found.": "توقف الرفع. حاول النشر من جديد.",
  "Only JPEG, PNG and WebP images are supported.": "الصور المدعومة: JPEG وPNG وWebP.",
};

const INVALID_FIELDS: [RegExp, string][] = [
  [/^email /, "البريد الإلكتروني غير صحيح."],
  [/^password /, "كلمة المرور يجب أن تكون بين 10 و128 حرفاً."],
  [/^displayName /, "الاسم الظاهر يجب أن يكون بين حرفين و60 حرفاً."],
  [/^username /, "المعرّف غير متوفر: من 5 إلى 24 حرفاً إنجليزياً أو رقماً أو _."],
  [/^phone /, "رقم الهاتف غير صحيح."],
  [/links /, "أحد الروابط غير صحيح."],
  [/^targetWaslId /, "معرّف WASL غير صحيح. الشكل: WASL-XXXXXXXXXXXX"],
];

function describeFailure(status: number, raw: unknown): string {
  const messages = (Array.isArray(raw) ? raw : [raw]).filter((item): item is string => typeof item === "string");
  if (status === 429) return "محاولات كثيرة. انتظر دقيقة ثم حاول مجدداً.";
  if (status === 413) return "الملف كبير. الحد الأقصى 10 ميغابايت.";
  if (status >= 500 && !messages.some(message => KNOWN_MESSAGES[message])) return "الخادم غير متاح حالياً. حاول بعد قليل.";
  for (const message of messages) {
    if (KNOWN_MESSAGES[message]) return KNOWN_MESSAGES[message];
    const invalid = INVALID_FIELDS.find(([pattern]) => pattern.test(message));
    if (invalid) return invalid[1];
  }
  return "تعذّر تنفيذ الطلب.";
}

export async function api<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  if (!API_URL) throw new ApiError("هذه النسخة غير مربوطة بخادم WASL.", 0);
  const isForm = init.body instanceof FormData;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), isForm ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        // For forms, fetch adds the Content-Type itself because it includes the boundary.
        ...(init.body && !isForm ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    const text = await response.text();
    let data: any = {};
    let isJson = true;
    try { data = text ? JSON.parse(text) : {}; } catch { isJson = false; }
    if (!response.ok) throw new ApiError(describeFailure(response.status, data?.message), response.status);
    if (!isJson) throw new ApiError("ردّ غير متوقع من الخادم.", response.status);
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted) throw new ApiError("الخادم تأخر بالرد. تحقق من الإنترنت وحاول مجدداً.", 0);
    throw new ApiError("تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مجدداً.", 0);
  } finally {
    clearTimeout(timer);
  }
}
