export type Profile = { displayName: string; username?: string | null; avatarUrl?: string | null; coverUrl?: string | null; bio?: string | null };
export type Me = { id: string; waslId: string; profile: Profile };
export type Visibility = "EVERYONE" | "CONTACTS" | "NOBODY";
export type PrivacySettings = { lastSeenVisibility: Visibility; profileVisibility: Visibility; aboutVisibility: Visibility; readReceipts: boolean };
export type Attachment = { id: string; originalName: string; mimeType: string; size: number; durationMs?: number | null };
export type DeviceSession = { id: string; deviceName?: string | null; deviceType?: string | null; lastSeenAt: string; isCurrent: boolean };
export type BlockedUser = { blocked: { waslId: string; profile?: Profile | null } };
export type Message = {
  id: string; conversationId?: string; senderId: string; body: string; createdAt: string; editedAt?: string | null;
  attachment?: Attachment; attachments?: Attachment[];
};
export type Conversation = {
  id: string; favorite?: boolean; unreadCount?: number; peerReadAt?: string | null;
  peer?: { waslId: string; username?: string | null; profile?: Profile | null } | null; lastMessage?: Message | null;
};

export const ATTACHMENT_BODY = "[attachment]";
export const attachmentsOf = (message: Message) => message.attachments ?? (message.attachment ? [message.attachment] : []);
export const peerName = (conversation: Conversation) => conversation.peer?.profile?.displayName || (conversation.peer?.username ? handle(conversation.peer.username) : conversation.peer?.waslId) || "محادثة";

/** Isolated left-to-right, so the @ stays in front inside Arabic text. */
export const handle = (username: string) => `\u2066@${username}\u2069`;
export const cleanUsername = (value: string) => value.trim().replace(/^@/, "").toLowerCase();
export const isUsername = (value: string) => /^[a-z0-9_]{3,24}$/.test(value);
export const inviteText = (username: string) => `راسلني على وصل. معرّفي: @${username}`;
