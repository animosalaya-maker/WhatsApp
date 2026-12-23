export type Profile = { displayName: string; username?: string | null; avatarUrl?: string | null; coverUrl?: string | null; bio?: string | null; phone?: string | null; links?: string[] };
export type Me = { id: string; waslId: string; profile: Profile };
export type Visibility = "EVERYONE" | "CONTACTS" | "NOBODY";
export type PrivacySettings = { lastSeenVisibility: Visibility; profileVisibility: Visibility; aboutVisibility: Visibility; phoneVisibility: Visibility; readReceipts: boolean };
export type Attachment = { id: string; originalName: string; mimeType: string; size: number; durationMs?: number | null };
export type DeviceSession = { id: string; deviceName?: string | null; deviceType?: string | null; lastSeenAt: string; isCurrent: boolean };
export type BlockedUser = { blocked: { waslId: string; profile?: Profile | null } };
export type Message = {
  id: string; conversationId?: string; senderId: string; body: string; createdAt: string; editedAt?: string | null;
  attachment?: Attachment; attachments?: Attachment[];
};
export type Conversation = {
  id: string; favorite?: boolean; unreadCount?: number; peerReadAt?: string | null;
  peer?: Peer | null; lastMessage?: Message | null;
};

export type StatusPost = { id: string; body?: string | null; imageUrl?: string | null; createdAt: string; expiresAt: string };
export type StatusFeed = { mine: StatusPost[]; people: { waslId: string; username?: string | null; displayName?: string | null; avatarUrl?: string | null; statuses: StatusPost[] }[] };
export type Person = {
  waslId: string; username?: string | null; displayName?: string | null; avatarUrl?: string | null; coverUrl?: string | null; bio?: string | null; links: string[]; phone?: string | null;
  online: boolean; lastSeenAt: string | null; statuses: StatusPost[]; conversationId: string | null; blockedByMe: boolean;
};
export type Peer = { waslId: string; username?: string | null; profile?: Profile | null };
export type CallRecord = { id: string; conversationId: string; video: boolean; outgoing: boolean; outcome: "ANSWERED" | "MISSED" | "DECLINED" | "CANCELLED"; createdAt: string; durationMs: number | null; peer: Peer };

export const personName = (peer?: Peer | null) => peer?.profile?.displayName || (peer?.username ? handle(peer.username) : peer?.waslId) || "محادثة";
export const ATTACHMENT_BODY = "[attachment]";
export const attachmentsOf = (message: Message) => message.attachments ?? (message.attachment ? [message.attachment] : []);
export const peerName = (conversation: Conversation) => personName(conversation.peer);

/** Isolated left-to-right, so the @ stays in front inside Arabic text. */
export const handle = (username: string) => `\u2066@${username}\u2069`;
export const cleanUsername = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
export const isUsername = (value: string) => /^[a-z0-9_]{5,24}$/.test(value);
export const inviteText = (username: string) => `راسلني على وصل. معرّفي: @${username}`;
