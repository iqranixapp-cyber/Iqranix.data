/* IQRANIX Administration Centre — typed source of truth.
 * Browser entry is admin.js, kept deployment-ready for the existing
 * static GitHub Pages workflow. Keep behavior in sync when extending.
 */
type AdminView = "overview" | "members" | "community" | "media" | "marketplace" | "ibaadah" | "messages" | "support" | "security" | "staff";
type AdminApiIdentity = { authorized: true; uid: string; email: string | null; emailVerified: boolean; role: "owner" };
type AdminViewMeta = readonly [title: string, description: string, emblem: string];

const ADMIN_API_BASE: string = "https://iqranix-admin-api.athmanbilal16.workers.dev";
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

// This source defines the typed contracts for the admin application.
// The production browser entry remains admin.js until the repository's
// static Pages deployment is upgraded to compile TypeScript automatically.
export { ADMIN_API_BASE, ADMIN_VIEWS, requestAdminIdentity };
