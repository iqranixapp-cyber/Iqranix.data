/* IQRANIX Administration Centre — typed source of truth.
 * Browser entry is admin.js, kept deployment-ready for the existing
 * static GitHub Pages workflow. Keep behavior in sync when extending.
 */
type AdminView = "overview" | "verified" | "members" | "community" | "media" | "marketplace" | "ibaadah" | "messages" | "support" | "security" | "staff";
type AdminApiIdentity = { authorized: true; uid: string; email: string | null; emailVerified: boolean; role: "owner" };
type AdminAnalyticsSnapshot = { generatedAt: string; memberCount: number; activeMemberCount: number; dailyRegistrations: Array<{ date: string; count: number }>; contentCounts: { posts: number; reels: number; stories: number; listings: number } };
type AdminMember = { uid: string; username: string; displayName: string; photoURL: string; verified: boolean };
type AdminMemberSearchResponse = { success: true; member: AdminMember };
type AdminViewMeta = readonly [title: string, description: string, emblem: string];

const ADMIN_API_BASE: string = "https://iqranix-admin-api.athmanbilal16.workers.dev";
const ADMIN_VERIFICATION_API: string = "https://iqranix-admin-verification.athmanbilal16.workers.dev";
const ADMIN_VIEWS: Record<AdminView, AdminViewMeta> = {
  overview: ["Overview", "A central view of IQRANIX operations, security and platform health.", "◈"],
  members: ["Member management", "Member profiles, account status, restrictions and verified badges.", "♙"],
  community: ["Community management", "Posts, comments, stories, reports and moderation queues.", "◎"],
  media: ["Videos & media centre", "Reels, uploaded videos, media reports and processing status.", "▷"],
  marketplace: ["IQMart management", "Listings, seller activity, reports and marketplace moderation.", "▦"],
  ibaadah: ["Ibaadah management", "Qur'an resources, Islamic content and quality controls.", "۞"],
  messages: ["Messages & calls", "Messaging reports, group activity and calling-system health.", "◇"],
  support: ["Support & notifications", "Member support requests, announcements and notification operations.", "✉"],
  security: ["Security & audit centre", "Administrator access, security events and auditable actions.", "⬡"],
  staff: ["Staff & permissions", "Restricted staff roles and least-privilege access management.", "♧"]
};

async function requestAdminIdentity(user: { uid: string; getIdToken(forceRefresh?: boolean): Promise<string> }): Promise<AdminApiIdentity> {
  const idToken: string = await user.getIdToken(true);
  const response: Response = await fetch(`${ADMIN_API_BASE}/admin/me`, {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}`, Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error"
  });
  const data: Partial<AdminApiIdentity> = await response.json().catch(() => ({}));
  if (!response.ok || data.authorized !== true || data.uid !== user.uid) {
    throw new Error("Server-side administrator verification failed.");
  }
  return data as AdminApiIdentity;
}

function isValidAnalyticsSnapshot(value: unknown): value is AdminAnalyticsSnapshot {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<AdminAnalyticsSnapshot>;
  const validCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  return typeof item.generatedAt === "string" && validCount(item.memberCount) &&
    validCount(item.activeMemberCount) && Array.isArray(item.dailyRegistrations) &&
    item.dailyRegistrations.every(row => !!row && typeof row.date === "string" && validCount(row.count)) &&
    !!item.contentCounts && ["posts","reels","stories","listings"].every(key =>
      validCount((item.contentCounts as Record<string, unknown>)[key]));
}

async function searchAdminMember(user: { getIdToken(forceRefresh?: boolean): Promise<string> }, username: string): Promise<AdminMember> {
  const normalized = username.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(normalized)) throw new Error("Enter a valid IQRANIX username.");
  const token = await user.getIdToken(true);
  const response = await fetch(`${ADMIN_VERIFICATION_API}/admin/search-member?username=${encodeURIComponent(normalized)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error"
  });
  const data: Partial<AdminMemberSearchResponse> = await response.json().catch(() => ({}));
  if (!response.ok || data.success !== true || !data.member || typeof data.member.uid !== "string") {
    throw new Error("Member lookup failed.");
  }
  return data.member;
}

// This source defines the typed contracts for the admin application.
// The production browser entry remains admin.js until the repository's
// static Pages deployment is upgraded to compile TypeScript automatically.
export { ADMIN_API_BASE, ADMIN_VERIFICATION_API, ADMIN_VIEWS, requestAdminIdentity, searchAdminMember, isValidAnalyticsSnapshot };
