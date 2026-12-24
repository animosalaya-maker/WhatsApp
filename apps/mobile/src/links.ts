/** Profile links. People type a name on a network; the profile stores the full address. */
export const NETWORKS = [
  { key: "instagram", label: "إنستغرام", icon: "logo-instagram", color: "#e1477e", hosts: ["instagram.com"], url: (name: string) => `https://instagram.com/${name}` },
  { key: "tiktok", label: "تيك توك", icon: "logo-tiktok", color: "#f4f8f9", hosts: ["tiktok.com"], url: (name: string) => `https://www.tiktok.com/@${name}` },
  { key: "youtube", label: "يوتيوب", icon: "logo-youtube", color: "#ff3b3b", hosts: ["youtube.com", "youtu.be"], url: (name: string) => `https://www.youtube.com/@${name}` },
  { key: "facebook", label: "فيسبوك", icon: "logo-facebook", color: "#4a90ff", hosts: ["facebook.com", "fb.com"], url: (name: string) => `https://www.facebook.com/${name}` },
  { key: "x", label: "إكس", icon: "logo-twitter", color: "#f4f8f9", hosts: ["x.com", "twitter.com"], url: (name: string) => `https://x.com/${name}` },
  { key: "telegram", label: "تيليغرام", icon: "paper-plane", color: "#38b6ff", hosts: ["t.me", "telegram.me"], url: (name: string) => `https://t.me/${name}` },
  { key: "snapchat", label: "سناب شات", icon: "logo-snapchat", color: "#ffe14d", hosts: ["snapchat.com"], url: (name: string) => `https://www.snapchat.com/add/${name}` },
  { key: "site", label: "موقع", icon: "globe-outline", color: "#14e8d9", hosts: [], url: (address: string) => address },
] as const;
export type NetworkKey = (typeof NETWORKS)[number]["key"];
export type LinkRow = { network: NetworkKey; value: string };

const host = (url: string) => /^https?:\/\/(?:www\.|m\.)?([^/?#:]+)/i.exec(url)?.[1].toLowerCase() ?? "";
export const network = (key: NetworkKey) => NETWORKS.find(item => item.key === key)!;
export const networkOf = (url: string) => NETWORKS.find(item => (item.hosts as readonly string[]).includes(host(url))) ?? network("site");
export const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");

/** The name inside an address, when the address is nothing more than a profile. */
export function toRow(url: string): LinkRow {
  const found = networkOf(url);
  if (found.key === "site") return { network: "site", value: shortUrl(url) };
  const name = /^https?:\/\/[^/]+\/(?:add\/|@)?([\w.-]+)\/?(?:\?.*)?$/i.exec(url)?.[1];
  return name ? { network: found.key, value: name } : { network: found.key, value: url };
}

/** Returns null when the row is empty and undefined when it is wrong. */
export function toUrl({ network: key, value }: LinkRow): string | null | undefined {
  const text = value.trim();
  if (!text) return null;
  const found = network(key);
  const isAddress = /^https?:\/\//i.test(text) || (found.hosts as readonly string[]).some(name => new RegExp(`^(www\\.)?${name.replace(".", "\\.")}/`, "i").test(text));
  if (key === "site" || isAddress) {
    const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    return /^https?:\/\/[^\s/.]+(\.[^\s/.]+)+(\/\S*)?$/i.test(url) ? url : undefined;
  }
  const name = text.replace(/^@/, "");
  return /^[\w.-]{2,60}$/.test(name) ? found.url(name) : undefined;
}
