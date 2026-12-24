export type Profile = { displayName: string; username?: string | null; avatarUrl?: string | null; coverUrl?: string | null; bio?: string | null; phone?: string | null; links?: string[]; verifiedAt?: string | null };
export type Me = { id: string; waslId: string; profile: Profile; owner?: boolean };
export type Account = { email: string | null; hasPassword: boolean; google: boolean; createdAt: string; verified: boolean; verification: { status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string } | null };
export type BadgeRequest = { id: string; fullName: string; category: string; details: string | null; createdAt: string; joinedAt: string; waslId: string; displayName?: string; username?: string | null; avatarUrl?: string | null; bio?: string | null; links?: string[]; followers: number; reels: number };
export type Visibility = "EVERYONE" | "CONTACTS" | "NOBODY";
export type PrivacySettings = { lastSeenVisibility: Visibility; profileVisibility: Visibility; aboutVisibility: Visibility; phoneVisibility: Visibility; callVisibility: Visibility; statusVisibility: Visibility; readReceipts: boolean };
export type Attachment = { id: string; originalName: string; mimeType: string; size: number; durationMs?: number | null };
export type DeviceSession = { id: string; deviceName?: string | null; deviceType?: string | null; lastSeenAt: string; isCurrent: boolean };
export type BlockedUser = { blocked: { waslId: string; profile?: Profile | null } };
export type Message = {
  id: string; conversationId?: string; senderId: string; body: string; createdAt: string; editedAt?: string | null;
  attachment?: Attachment; attachments?: Attachment[]; starred?: boolean;
};
export type Conversation = {
  id: string; favorite?: boolean; unreadCount?: number; peerReadAt?: string | null;
  peer?: Peer | null; lastMessage?: Message | null;
  /** Personal notes: a chat with yourself. */
  self?: boolean;
  pinnedAt?: string | null; archived?: boolean; mutedUntil?: string | null; saveMedia?: boolean; lists?: string[]; disappearSeconds?: number | null; restricted?: boolean;
};
export type ChatPreferences = { favorite?: boolean; pinned?: boolean; archived?: boolean; saveMedia?: boolean; muteSeconds?: number; lists?: string[] };
export type ChatDetails = { favorite: boolean; archived: boolean; pinnedAt: string | null; mutedUntil: string | null; saveMedia: boolean; lists: string[]; disappearSeconds: number | null; restricted: boolean; counts: { media: number; docs: number; links: number }; starred: number; recent: Message[] };

export type StatusPost = { id: string; body?: string | null; imageUrl?: string | null; createdAt: string; expiresAt: string };
export type StatusFeed = { mine: StatusPost[]; people: { waslId: string; username?: string | null; displayName?: string | null; avatarUrl?: string | null; statuses: StatusPost[] }[] };
export type Person = {
  waslId: string; verified?: boolean; username?: string | null; displayName?: string | null; avatarUrl?: string | null; coverUrl?: string | null; bio?: string | null; links: string[]; phone?: string | null;
  online: boolean; lastSeenAt: string | null; statuses: StatusPost[]; conversationId: string | null; blockedByMe: boolean;
};
export type Peer = { waslId: string; username?: string | null; profile?: Profile | null };
export type CallRecord = { id: string; conversationId: string; video: boolean; outgoing: boolean; outcome: "ANSWERED" | "MISSED" | "DECLINED" | "CANCELLED"; createdAt: string; durationMs: number | null; peer: Peer };

export const personName = (peer?: Peer | null) => peer?.profile?.displayName || (peer?.username ? handle(peer.username) : peer?.waslId) || "حساب محذوف";
export const ATTACHMENT_BODY = "[attachment]";
export const attachmentsOf = (message: Message) => message.attachments ?? (message.attachment ? [message.attachment] : []);
export const peerName = (conversation: Conversation) => (conversation.self ? "ملاحظاتي الشخصية" : personName(conversation.peer));

/** Isolated left-to-right, so the @ stays in front inside Arabic text. */
export const handle = (username: string) => `\u2066@${username}\u2069`;
export const cleanUsername = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
export const isUsername = (value: string) => /^[a-z0-9_]{5,24}$/.test(value);
export const inviteText = (username: string) => `راسلني على وصل. معرّفي: @${username}`;
