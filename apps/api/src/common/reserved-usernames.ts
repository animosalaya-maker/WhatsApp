/**
 * Names nobody can register: they are reported as unavailable.
 * To add one, put it in the fitting list in lower case, without spaces, digits or underscores.
 */

// Blocked anywhere inside a username: "facebook_help", "my.instagram" and so on.
const ANYWHERE = [
  // Social networks and large platforms
  "facebook", "instagram", "whatsapp", "telegram", "youtube", "tiktok", "snapchat", "twitter", "linkedin", "pinterest", "discord", "reddit",
  "messenger", "wechat", "tumblr", "twitch", "clubhouse", "spotify", "netflix", "google", "microsoft", "samsung", "openai", "chatgpt",
  "anthropic", "paypal", "amazon", "aliexpress", "playstation", "aljazeera", "alarabiya",
  // Impersonation of the app itself
  "wasl", "official", "administrator", "moderator", "verified", "customerservice",
  // Public figures, full names
  "cristianoronaldo", "lionelmessi", "leomessi", "neymarjr", "kylianmbappe", "mohamedsalah", "mohammedsalah", "mosalah", "erlinghaaland",
  "karimbenzema", "zinedinezidane", "davidbeckham", "yassinebounou", "achrafhakimi", "riyadmahrez", "omarkhribin", "omaralsoma", "ardaguler",
  "elonmusk", "markzuckerberg", "zuckerberg", "billgates", "jeffbezos", "stevejobs", "samaltman", "donaldtrump", "realdonaldtrump", "barackobama",
  "joebiden", "vladimirputin", "receptayyip", "tayyiperdogan", "ahmedalsharaa", "ahmadalsharaa", "basharalassad", "mohammedbinsalman", "mohamedbinzayed",
  "taylorswift", "selenagomez", "justinbieber", "arianagrande", "kimkardashian", "kyliejenner", "beyonce", "rihanna", "billieeilish", "shakira",
  "michaeljackson", "angelinajolie", "leonardodicaprio", "tomcruise", "dwaynejohnson", "willsmith", "johnnydepp", "mrbeast", "pewdiepie", "khabylame", "ishowspeed",
  "amrdiab", "nancyajram", "elissakh", "kadimalsahir", "kazemalsaher", "kathemalsaher", "tamerhosny", "assalanasri", "georgewassouf", "nassifzeytoun",
  "haifawehbe", "najwakaram", "waelkfoury", "raghebalama", "ahlamalshamsi", "balqeesfathi", "saadlamjarred", "mohammedabdu", "mohamedramadan", "mohammedassaf",
  "omkalthoum", "ummkulthum", "abdelhalimhafez", "sabahfakhri", "duraidlaham", "bassemyakhour", "taimhassan", "tayemhassan", "abedfahed", "qusaikhouli", "maximkhalil",
  "adelimam", "ahmedhelmy", "monazaki", "yasminsabri", "ahmadalshugairi", "ahmedshugairi", "aboflah", "abuflah", "noorstars", "mohamedhenedy", "bassemyoussef",
  "tarkantevetoglu", "ibrahimtatlises", "burakozcivit", "kivanctatlitug",
];

// Blocked only as the whole name (common words or parts of ordinary names).
const WHOLE = [
  "admin", "administration", "support", "security", "system", "moderation", "helpdesk", "service", "staff", "account", "settings", "privacy", "terms", "login",
  "threads", "apple", "icloud", "signal", "viber", "skype", "steam", "tesla", "gmail", "yahoo", "adobe", "claude", "gemini", "kwai", "likee", "azarlive",
  "dismo", "livey", "belora", "alami", "handasi", "alaya", "alayabusiness",
  "ronaldo", "cristiano", "messi", "lionel", "neymar", "mbappe", "salah", "haaland", "benzema", "zidane", "ronaldinho", "beckham", "ibrahimovic", "modric", "maradona",
  "hakimi", "mahrez", "icardi", "trump", "obama", "biden", "putin", "erdogan", "macron", "zelensky", "netanyahu", "alsharaa", "alassad", "assad", "musk", "bezos",
  "eminem", "drake", "adele", "madonna", "bieber", "beyonce", "kardashian", "fairuz", "fayrouz", "fairouz", "elissa", "nancy", "shereen", "sherine", "tarkan", "myriamfares", "hadise", "shahid", "wegz", "alshami", "siilawy",
];

const LOOKALIKES: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "9": "g" };
const squeeze = (value: string) => value.replace(/(.)\1+/g, "$1");
const letters = (value: string) => squeeze(value.replace(/[^a-z]/g, ""));
// "l" and "i" are interchangeable to the eye ("1nstagram", "faceb00k", "googie").
const lookalike = (value: string) => squeeze(value.replace(/[0-9]/g, (digit) => LOOKALIKES[digit] ?? "").replace(/[^a-z]/g, "")).replace(/l/g, "i");

const anywhere = ANYWHERE.map((name) => ({ plain: letters(name), seen: lookalike(name) }));
const whole = new Set(WHOLE.map(letters));
const wholeSeen = new Set(WHOLE.map(lookalike));
const stripTitles = (value: string) => value.replace(/^(the|real|iam|its)(?=.{4})/, "").replace(/(real|page|tv|fan|fans|team)$/, "");

export function isReservedUsername(username: string): boolean {
  const plain = letters(username);
  const seen = lookalike(username);
  // Digits alone say nothing about the person and are easy to confuse.
  if (!plain) return true;
  return (
    whole.has(plain) || whole.has(stripTitles(plain)) || wholeSeen.has(seen) ||
    anywhere.some((name) => plain.includes(name.plain) || seen.includes(name.seen))
  );
}
