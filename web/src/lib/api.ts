import type {
  AdminOverviewResponse,
  AnalyticsSummaryResponse,
  AuthSessionResponse,
  ChapterReactionKey,
  ChapterReactionsDto,
  ChapterRecord,
  ChapterReleaseStatus,
  ChapterSummary,
  CollabPostDto,
  ComicJamDto,
  CommentDto,
  ContentReportDto,
  FeedFrameDto,
  FeedPostCommentDto,
  FeedPostDto,
  GlobalSearchResponseDto,
  HomeDigestDto,
  LibraryShelf,
  MediaAssetRecord,
  MediaJobEvent,
  NotificationDto,
  ProfileDetailResponse,
  ProjectDetailResponse,
  ProjectExportBundle,
  ProjectRecord,
  ReadingProgressDto,
  RenderMode,
  SaveSlotDto,
  SceneIssueReportDto,
  SessionSaveData,
  ShowcaseEntryDto,
  SocialLinks,
  StoryGraph,
  SupportTicketDto,
  TelegramSubDto,
  TierListItemDto,
  TierRank,
  UserPublic,
} from "@/types/koma";

const LEGACY_TOKEN_STORAGE_KEY = "koma-auth-token-v1";

// Scrub any legacy plaintext session tokens from localStorage (auth uses HttpOnly cookies only)
try {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  }
} catch {
  // ignore private storage issues
}

export function getStoredAuthToken(): string | null {
  return null;
}

export function setStoredAuthToken(_token: string | null): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore private storage issues
  }
}

export class ApiRequestError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const errObj = data?.error;
    throw new ApiRequestError(
      res.status,
      errObj?.code ?? "HTTP_ERROR",
      errObj?.message ?? `HTTP ${res.status}`,
      errObj?.details,
    );
  }

  return data as T;
}

// ============================================================================
// Auth & Profiles
// ============================================================================

export async function fetchMe(): Promise<{
  user: UserPublic | null;
  unreadNotifications: number;
  demoMode: boolean;
  oauthMockMode: boolean;
  lanBaseUrl?: string | null;
  currentStreak: number;
}> {
  return requestJson("/api/v1/auth/me");
}

export async function saveMyTierList(
  entries: Array<{ projectSlug: string; tier: TierRank }>,
): Promise<TierListItemDto[]> {
  const res = await requestJson<{ tierList: TierListItemDto[] }>(
    "/api/v1/me/tier-list",
    {
      method: "PUT",
      body: JSON.stringify({ entries }),
    },
  );
  return res.tierList;
}

export async function unlockStoryAchievementApi(
  slug: string,
  payload: {
    chapterSlug: string;
    nodeId: string;
    achId: string;
    title: string;
    description: string;
    icon: string;
  },
): Promise<{ newlyUnlocked: boolean }> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/achievements/unlock`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function demoLoginAccount(
  role: "author" | "admin" = "author",
): Promise<AuthSessionResponse> {
  const res = await requestJson<AuthSessionResponse>("/api/v1/auth/demo-login", {
    method: "POST",
    body: JSON.stringify({ role }),
  });
  setStoredAuthToken(res.token);
  return res;
}

export async function registerAccount(payload: {
  username: string;
  email: string;
  password: string;
  displayName?: string;
}): Promise<AuthSessionResponse> {
  const res = await requestJson<AuthSessionResponse>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setStoredAuthToken(res.token);
  return res;
}

export async function loginAccount(payload: {
  login: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await requestJson<AuthSessionResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setStoredAuthToken(res.token);
  return res;
}

export async function oauthSignIn(
  provider: "google" | "github" | "discord" | "telegram",
  payload?: { username?: string; displayName?: string; email?: string },
): Promise<AuthSessionResponse> {
  const res = await requestJson<AuthSessionResponse>(
    `/api/v1/auth/oauth/${provider}`,
    {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    },
  );
  setStoredAuthToken(res.token);
  return res;
}

export async function logoutAccount(): Promise<void> {
  try {
    await requestJson("/api/v1/auth/logout", { method: "POST" });
  } finally {
    setStoredAuthToken(null);
  }
}

export async function fetchProfile(username: string): Promise<ProfileDetailResponse> {
  const clean = encodeURIComponent(username.replace(/^@/, ""));
  return requestJson(`/api/v1/profiles/${clean}`);
}

export async function updateMyProfile(payload: {
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  bannerUrl?: string;
  socialLinks?: SocialLinks;
}): Promise<UserPublic> {
  return requestJson("/api/v1/me/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function changeMyPassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; revokedSessions: number }> {
  return requestJson("/api/v1/me/password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function revokeMyOtherSessions(): Promise<{
  ok: boolean;
  revokedSessions: number;
}> {
  return requestJson("/api/v1/me/sessions/revoke-all", {
    method: "POST",
  });
}

export async function toggleFollowAuthor(
  username: string,
): Promise<{ isFollowing: boolean; followersCount: number }> {
  const clean = encodeURIComponent(username.replace(/^@/, ""));
  return requestJson(`/api/v1/profiles/${clean}/follow`, { method: "POST" });
}

export async function fetchNotifications(): Promise<NotificationDto[]> {
  const res = await requestJson<{ notifications: NotificationDto[] }>(
    "/api/v1/me/notifications",
  );
  return res.notifications;
}

export async function markNotificationsRead(): Promise<void> {
  await requestJson("/api/v1/me/notifications/read", { method: "POST" });
}

// ============================================================================
// Catalog, Projects & Chapters
// ============================================================================

export interface CatalogFilterParams {
  q?: string;
  format?: RenderMode | "all";
  status?: string;
  duration?: string;
  includeTags?: string[];
  excludeTags?: string[];
  sort?: string;
  includeDrafts?: boolean;
}

export async function fetchProjects(
  filters?: CatalogFilterParams,
): Promise<ProjectRecord[]> {
  const qs = new URLSearchParams();
  if (filters?.q?.trim()) qs.set("q", filters.q.trim());
  if (filters?.format && filters.format !== "all") qs.set("format", filters.format);
  if (filters?.status && filters.status !== "all") qs.set("status", filters.status);
  if (filters?.duration && filters.duration !== "all")
    qs.set("duration", filters.duration);
  if (filters?.includeTags && filters.includeTags.length > 0) {
    qs.set("includeTags", filters.includeTags.join(","));
  }
  if (filters?.excludeTags && filters.excludeTags.length > 0) {
    qs.set("excludeTags", filters.excludeTags.join(","));
  }
  if (filters?.sort) qs.set("sort", filters.sort);
  if (filters?.includeDrafts) qs.set("includeDrafts", "true");

  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await requestJson<{ projects: ProjectRecord[] }>(
    `/api/v1/projects${suffix}`,
  );
  return res.projects;
}

export async function fetchProject(
  slug: string,
  previewToken?: string | null,
): Promise<ProjectDetailResponse> {
  const suffix = previewToken ? `?preview=${encodeURIComponent(previewToken)}` : "";
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}${suffix}`);
}

export async function createProject(payload: {
  slug: string;
  title: string;
  subtitle?: string;
  synopsis?: string;
  primaryFormat: RenderMode;
  themePreset?: string;
  releaseStatus?: string;
  ageRating?: string;
  estimatedMinutes?: number;
  tags?: string[];
  contentWarnings?: string[];
  coverUrl?: string;
  coverThumbhash?: string;
}): Promise<ProjectDetailResponse> {
  return requestJson("/api/v1/projects", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateProject(
  slug: string,
  payload: Partial<{
    title: string;
    subtitle: string;
    synopsis: string;
    primaryFormat: RenderMode;
    themePreset: string;
    releaseStatus: string;
    ageRating: string;
    estimatedMinutes: number;
    tags: string[];
    contentWarnings: string[];
    coverUrl: string;
    coverThumbhash: string;
    isPublished: boolean;
  }>,
): Promise<ProjectRecord> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteProject(slug: string): Promise<void> {
  await requestJson(`/api/v1/projects/${encodeURIComponent(slug)}`, {
    method: "DELETE",
  });
}

export async function setFeaturedProject(slug: string): Promise<ProjectRecord> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/feature`, {
    method: "POST",
  });
}

export async function exportProjectBundle(slug: string): Promise<ProjectExportBundle> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/export`);
}

export async function importProjectBundle(
  bundle: ProjectExportBundle,
): Promise<ProjectRecord> {
  return requestJson("/api/v1/projects/import", {
    method: "POST",
    body: JSON.stringify(bundle),
  });
}

export async function fetchChapter(
  slug: string,
  chapterSlug: string,
  previewToken?: string | null,
): Promise<ChapterRecord> {
  const suffix = previewToken ? `?preview=${encodeURIComponent(previewToken)}` : "";
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}${suffix}`,
  );
}

export async function fetchPublicBook(slug: string): Promise<ProjectExportBundle> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/book`);
}

export async function deleteMyAccountApi(): Promise<void> {
  await requestJson("/api/v1/me", { method: "DELETE" });
}

export async function createChapter(
  slug: string,
  payload: { title: string; slug?: string; volumeNumber?: number },
): Promise<ChapterRecord> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/chapters`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function bulkCreateChapters(
  slug: string,
  chapters: Array<{ title: string; volumeNumber?: number; storyGraph: StoryGraph }>,
): Promise<ChapterSummary[]> {
  const res = await requestJson<{ created: ChapterSummary[] }>(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/bulk`,
    {
      method: "POST",
      body: JSON.stringify({ chapters }),
    },
  );
  return res.created;
}

export async function saveChapterGraph(
  slug: string,
  chapterSlug: string,
  storyGraph: StoryGraph,
  draftOnly = false,
): Promise<ChapterRecord> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}/graph`,
    {
      method: "PUT",
      body: JSON.stringify({ storyGraph, draftOnly }),
    },
  );
}

export async function publishChapter(
  slug: string,
  chapterSlug: string,
  options?: { releaseStatus?: ChapterReleaseStatus; publishAt?: string | null },
): Promise<ChapterRecord> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}/publish`,
    {
      method: "POST",
      body: JSON.stringify(options ?? { releaseStatus: "published" }),
    },
  );
}

export async function patchChapterApi(
  slug: string,
  chapterSlug: string,
  payload: { title?: string; moveDirection?: -1 | 1; volumeNumber?: number },
): Promise<ChapterSummary> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteChapterApi(
  slug: string,
  chapterSlug: string,
): Promise<void> {
  await requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}`,
    {
      method: "DELETE",
    },
  );
}

// ============================================================================
// Media Library & Bulk Uploads
// ============================================================================

export async function fetchProjectMedia(slug: string): Promise<MediaAssetRecord[]> {
  const res = await requestJson<{ assets: MediaAssetRecord[] }>(
    `/api/v1/projects/${encodeURIComponent(slug)}/media`,
  );
  return res.assets;
}

export async function uploadMediaInstant(
  file: File,
  opts?: {
    projectId?: string;
    maxTileHeight?: number;
    webpQuality?: number;
    autoTrim?: boolean;
    autoLevels?: boolean;
  },
): Promise<MediaJobEvent> {
  const form = new FormData();
  form.append("file", file);
  if (opts?.projectId) form.append("projectId", opts.projectId);
  if (opts?.maxTileHeight) form.append("maxTileHeight", String(opts.maxTileHeight));
  if (opts?.webpQuality) form.append("webpQuality", String(opts.webpQuality));
  if (opts?.autoTrim) form.append("autoTrim", "true");
  if (opts?.autoLevels) form.append("autoLevels", "true");
  return requestJson("/api/v1/media/upload?wait=true", {
    method: "POST",
    body: form,
  });
}

export async function uploadAudioAsset(
  file: File,
  projectId?: string,
): Promise<MediaAssetRecord> {
  const form = new FormData();
  form.append("file", file);
  if (projectId) form.append("projectId", projectId);
  return requestJson("/api/v1/media/upload?wait=true", {
    method: "POST",
    body: form,
  });
}

export async function uploadFontAsset(
  file: File,
  projectId?: string,
): Promise<MediaAssetRecord> {
  const form = new FormData();
  form.append("file", file);
  if (projectId) form.append("projectId", projectId);
  return requestJson("/api/v1/media/upload?wait=true", {
    method: "POST",
    body: form,
  });
}

// ============================================================================
// Reader Sync, Saves, Bookmarks, Likes, Shelves, Comments & Analytics
// ============================================================================

export async function syncGuestStateToServer(payload: {
  progress: Array<{
    projectSlug: string;
    chapterSlug: string;
    nodeId: string;
    nodeTitle: string;
    scrollPercent: number;
    saveData: SessionSaveData;
    updatedAtMs: number;
  }>;
  unlockedEndings: Array<{
    projectSlug: string;
    chapterSlug: string;
    nodeId: string;
    nodeTitle: string;
  }>;
  bookmarks: Array<{
    projectSlug: string;
    chapterSlug: string;
    nodeId: string;
    nodeTitle: string;
    note: string;
  }>;
}): Promise<{ mergedProgress: number; mergedEndings: number; mergedBookmarks: number }> {
  return requestJson("/api/v1/me/sync-guest", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function saveReadingProgressToServer(
  slug: string,
  payload: {
    chapterSlug: string;
    nodeId: string;
    nodeTitle: string;
    scrollPercent: number;
    saveData: SessionSaveData;
    isEnding: boolean;
  },
): Promise<ReadingProgressDto> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/progress`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function fetchSaveSlots(slug: string): Promise<SaveSlotDto[]> {
  const res = await requestJson<{ slots: SaveSlotDto[] }>(
    `/api/v1/projects/${encodeURIComponent(slug)}/saves`,
  );
  return res.slots;
}

export async function putSaveSlot(
  slug: string,
  slotNumber: number,
  payload: {
    label: string;
    chapterSlug: string;
    nodeId: string;
    nodeTitle: string;
    scrollPercent: number;
    saveData: SessionSaveData;
  },
): Promise<SaveSlotDto[]> {
  const res = await requestJson<{ slots: SaveSlotDto[] }>(
    `/api/v1/projects/${encodeURIComponent(slug)}/saves/${slotNumber}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
  return res.slots;
}

export async function removeSaveSlot(
  slug: string,
  slotNumber: number,
): Promise<SaveSlotDto[]> {
  const res = await requestJson<{ slots: SaveSlotDto[] }>(
    `/api/v1/projects/${encodeURIComponent(slug)}/saves/${slotNumber}`,
    { method: "DELETE" },
  );
  return res.slots;
}

export async function createSceneBookmark(
  slug: string,
  payload: {
    chapterSlug: string;
    nodeId: string;
    nodeTitle: string;
    note?: string;
  },
): Promise<void> {
  await requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/bookmarks`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteSceneBookmark(bookmarkId: string): Promise<void> {
  await requestJson(`/api/v1/me/bookmarks/${encodeURIComponent(bookmarkId)}`, {
    method: "DELETE",
  });
}

export async function toggleProjectLike(
  slug: string,
): Promise<{ liked: boolean; likesCount: number }> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/like`, {
    method: "POST",
  });
}

export async function updateLibraryShelf(
  slug: string,
  shelf: LibraryShelf,
  isFavorite: boolean,
): Promise<void> {
  await requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/library`, {
    method: "PUT",
    body: JSON.stringify({ shelf, isFavorite }),
  });
}

export async function fetchComments(
  slug: string,
  filters?: { chapter?: string; branch?: string },
): Promise<CommentDto[]> {
  const qs = new URLSearchParams();
  if (filters?.chapter) qs.set("chapter", filters.chapter);
  if (filters?.branch) qs.set("branch", filters.branch);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await requestJson<{ comments: CommentDto[] }>(
    `/api/v1/projects/${encodeURIComponent(slug)}/comments${suffix}`,
  );
  return res.comments;
}

export async function postComment(
  slug: string,
  payload: {
    body: string;
    isSpoiler?: boolean;
    chapterSlug?: string;
    branchNodeId?: string;
    branchLabel?: string;
    parentId?: string;
  },
): Promise<CommentDto> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/comments`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function removeComment(slug: string, commentId: string): Promise<void> {
  await requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/comments/${encodeURIComponent(commentId)}`,
    { method: "DELETE" },
  );
}

export async function submitSceneIssueReport(
  slug: string,
  payload: {
    chapterSlug: string;
    nodeId: string;
    category: string;
    description: string;
  },
): Promise<{ id: string }> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/issues`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchProjectIssues(
  slug: string,
): Promise<SceneIssueReportDto[]> {
  const res = await requestJson<{ issues: SceneIssueReportDto[] }>(
    `/api/v1/projects/${encodeURIComponent(slug)}/issues`,
  );
  return res.issues;
}

export async function resolveProjectIssue(
  slug: string,
  reportId: string,
): Promise<void> {
  await requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/issues/${encodeURIComponent(reportId)}/resolve`,
    { method: "POST" },
  );
}

export async function recordAnalyticsEvent(
  slug: string,
  payload: {
    chapterSlug: string;
    sessionKey: string;
    eventType: "scene_enter" | "choice_pick";
    nodeId: string;
    edgeId?: string;
    isFirstView?: boolean;
  },
): Promise<void> {
  try {
    await requestJson(
      `/api/v1/projects/${encodeURIComponent(slug)}/analytics/events`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  } catch {
    // non-blocking telemetry
  }
}

export async function fetchChapterAnalytics(
  slug: string,
  chapterSlug: string,
): Promise<AnalyticsSummaryResponse> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}/analytics`,
  );
}

// ============================================================================
// Moderation Reports & Support Center
// ============================================================================

export async function submitTitleReport(
  slug: string,
  payload: { reason: string; details: string },
): Promise<{ id: string }> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}/report`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function submitSupportTicket(payload: {
  contactEmail?: string;
  category: string;
  subject: string;
  message: string;
}): Promise<SupportTicketDto> {
  return requestJson("/api/v1/support/tickets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchMySupportTickets(): Promise<SupportTicketDto[]> {
  const res = await requestJson<{ tickets: SupportTicketDto[] }>(
    "/api/v1/me/support-tickets",
  );
  return res.tickets;
}

export async function fetchModerationOverview(): Promise<{
  reports: ContentReportDto[];
  tickets: SupportTicketDto[];
}> {
  return requestJson("/api/v1/moderation/overview");
}

export async function resolveModerationReportApi(
  reportId: string,
  payload: {
    status: "resolved" | "dismissed";
    moderatorNote?: string;
    hideProject?: boolean;
  },
): Promise<void> {
  await requestJson(
    `/api/v1/moderation/reports/${encodeURIComponent(reportId)}/resolve`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function replySupportTicketApi(
  ticketId: string,
  payload: { reply: string; closeOnly?: boolean },
): Promise<void> {
  await requestJson(
    `/api/v1/moderation/tickets/${encodeURIComponent(ticketId)}/reply`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}


// ============================================================================
// Incubator & Discovery: Frame Feed (/feed), Comic Jams (/jams) & Collabs (/collabs)
// ============================================================================

export async function fetchFeedFrames(params?: {
  format?: "all" | RenderMode;
  hideAdult?: boolean;
}): Promise<FeedFrameDto[]> {
  const qs = new URLSearchParams();
  if (params?.format && params.format !== "all") {
    qs.set("format", params.format);
  }
  if (params?.hideAdult) {
    qs.set("hideAdult", "true");
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await requestJson<{ frames: FeedFrameDto[] }>(
    `/api/v1/feed/frames${suffix}`,
  );
  return res.frames;
}

export async function fetchFeedPosts(params?: {
  format?: "all" | RenderMode;
}): Promise<FeedPostDto[]> {
  const qs = new URLSearchParams();
  if (params?.format && params.format !== "all") {
    qs.set("format", params.format);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await requestJson<{ posts: FeedPostDto[] }>(
    `/api/v1/feed/posts${suffix}`,
  );
  return res.posts;
}

export async function createFeedPostApi(payload: {
  projectSlug: string;
  chapterSlug: string;
  chapterTitle?: string;
  nodeId?: string;
  authorQuote?: string;
  excerptText?: string;
  previewImageUrl?: string | null;
  isAdult?: boolean;
}): Promise<FeedPostDto[]> {
  const res = await requestJson<{ posts: FeedPostDto[] }>("/api/v1/feed/posts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.posts;
}

export async function deleteFeedPostApi(postId: string): Promise<void> {
  await requestJson(`/api/v1/feed/posts/${encodeURIComponent(postId)}`, {
    method: "DELETE",
  });
}

export async function toggleFeedPostLikeApi(
  postId: string,
): Promise<{ liked: boolean; likesCount: number }> {
  return requestJson(
    `/api/v1/feed/posts/${encodeURIComponent(postId)}/like`,
    { method: "POST" },
  );
}

export async function trackFeedPostClickApi(postId: string): Promise<void> {
  await requestJson(
    `/api/v1/feed/posts/${encodeURIComponent(postId)}/click`,
    { method: "POST", keepalive: true },
  ).catch(() => {});
}

export async function fetchFeedPostComments(
  postId: string,
): Promise<FeedPostCommentDto[]> {
  const res = await requestJson<{ comments: FeedPostCommentDto[] }>(
    `/api/v1/feed/posts/${encodeURIComponent(postId)}/comments`,
  );
  return res.comments;
}

export async function createFeedPostCommentApi(
  postId: string,
  body: string,
): Promise<FeedPostCommentDto[]> {
  const res = await requestJson<{ comments: FeedPostCommentDto[] }>(
    `/api/v1/feed/posts/${encodeURIComponent(postId)}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ body }),
    },
  );
  return res.comments;
}

export async function fetchComicJams(): Promise<ComicJamDto[]> {
  const res = await requestJson<{ jams: ComicJamDto[] }>("/api/v1/jams");
  return res.jams;
}

export async function createComicJamApi(payload: {
  slug: string;
  title: string;
  theme: string;
  tagline?: string;
  description?: string;
  rulesSummary?: string;
  pageLimitMin?: number;
  pageLimitMax?: number;
  allowedFormats?: RenderMode[];
  prizePool?: string;
  durationDays?: number;
}): Promise<ComicJamDto[]> {
  const res = await requestJson<{ jams: ComicJamDto[] }>("/api/v1/jams", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.jams;
}

export async function submitProjectToJamApi(
  jamSlug: string,
  payload: { projectSlug: string; pitchNote: string },
): Promise<ComicJamDto[]> {
  const res = await requestJson<{ jams: ComicJamDto[] }>(
    `/api/v1/jams/${encodeURIComponent(jamSlug)}/submit`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.jams;
}

export async function toggleJamSubmissionVoteApi(
  submissionId: string,
): Promise<{ voted: boolean; votesCount: number }> {
  return requestJson(
    `/api/v1/jams/submissions/${encodeURIComponent(submissionId)}/vote`,
    {
      method: "POST",
    },
  );
}

export async function fetchCollabPosts(params?: {
  role?: string;
  scale?: string;
  compensation?: string;
  genre?: string;
  q?: string;
}): Promise<CollabPostDto[]> {
  const qs = new URLSearchParams();
  if (params?.role && params.role !== "all") qs.set("role", params.role);
  if (params?.scale && params.scale !== "all") qs.set("scale", params.scale);
  if (params?.compensation && params.compensation !== "all") {
    qs.set("compensation", params.compensation);
  }
  if (params?.genre && params.genre !== "all") qs.set("genre", params.genre);
  if (params?.q?.trim()) qs.set("q", params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await requestJson<{ posts: CollabPostDto[] }>(
    `/api/v1/collabs${suffix}`,
  );
  return res.posts;
}

export async function createCollabPostApi(payload: {
  lookingForRole: string;
  authorSpecialty: string;
  headline: string;
  pitchSynopsis: string;
  projectScale: string;
  compensation: string;
  genres: string[];
  sampleImages: string[];
  attachedSlugs: string[];
  telegramUrl: string;
  discordHandle: string;
}): Promise<CollabPostDto[]> {
  const res = await requestJson<{ posts: CollabPostDto[] }>("/api/v1/collabs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.posts;
}

export async function deleteCollabPostApi(postId: string): Promise<void> {
  await requestJson(`/api/v1/collabs/${encodeURIComponent(postId)}`, {
    method: "DELETE",
  });
}

// ============================================================================
// Retention: Chapter Reactions & Telegram Bot Subscriptions
// ============================================================================

export async function fetchChapterReactions(
  slug: string,
  chapterSlug: string,
): Promise<ChapterReactionsDto> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}/reactions`,
  );
}

export async function toggleChapterReactionApi(
  slug: string,
  chapterSlug: string,
  reaction: ChapterReactionKey,
): Promise<ChapterReactionsDto> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}/reactions`,
    {
      method: "POST",
      body: JSON.stringify({ reaction }),
    },
  );
}

export async function fetchMyTelegramSub(): Promise<TelegramSubDto> {
  return requestJson("/api/v1/me/telegram");
}

export async function updateMyTelegramSub(payload: {
  chatId: string;
  enabled: boolean;
}): Promise<TelegramSubDto> {
  return requestJson("/api/v1/me/telegram", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function saveMyShowcase(
  entries: Array<{ projectSlug: string; personalNote: string }>,
): Promise<ShowcaseEntryDto[]> {
  const res = await requestJson<{ showcase: ShowcaseEntryDto[] }>(
    "/api/v1/me/showcase",
    {
      method: "PUT",
      body: JSON.stringify({ entries }),
    },
  );
  return res.showcase;
}

export async function fetchHomeDigest(): Promise<HomeDigestDto> {
  return requestJson("/api/v1/home/digest");
}

export async function fetchGlobalSearch(
  q: string,
): Promise<GlobalSearchResponseDto> {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return requestJson(`/api/v1/search/global${qs}`);
}

export async function voteCommentApi(
  commentId: string,
  vote: 1 | -1,
): Promise<{
  likesCount: number;
  dislikesCount: number;
  viewerVote: number;
}> {
  return requestJson(
    `/api/v1/comments/${encodeURIComponent(commentId)}/vote`,
    {
      method: "POST",
      body: JSON.stringify({ vote }),
    },
  );
}

// ============================================================================
// Admin Console API (RBAC: isAdmin = true)
// ============================================================================

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  return requestJson("/api/v1/admin/overview");
}

export async function adminDeleteProjectApi(
  slug: string,
  reason: string,
): Promise<{ ok: boolean; message: string }> {
  return requestJson(`/api/v1/admin/projects/${encodeURIComponent(slug)}/delete`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function adminDeleteChapterApi(
  slug: string,
  chapterSlug: string,
  reason: string,
): Promise<{ ok: boolean; message: string }> {
  return requestJson(
    `/api/v1/admin/projects/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterSlug)}/delete`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export async function adminSetProjectVisibilityApi(
  slug: string,
  payload: { isPublished: boolean; reason: string },
): Promise<{ ok: boolean; message: string }> {
  return requestJson(
    `/api/v1/admin/projects/${encodeURIComponent(slug)}/visibility`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function adminBanUserApi(
  userId: string,
  payload: { banned: boolean; reason: string },
): Promise<{ ok: boolean; message: string }> {
  return requestJson(`/api/v1/admin/users/${encodeURIComponent(userId)}/ban`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function adminSetUserRoleApi(
  userId: string,
  payload: { isAdmin: boolean; reason?: string },
): Promise<{ ok: boolean; message: string }> {
  return requestJson(`/api/v1/admin/users/${encodeURIComponent(userId)}/role`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function adminRevokeUserSessionsApi(
  userId: string,
): Promise<{ ok: boolean; message: string }> {
  return requestJson(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/revoke-sessions`,
    {
      method: "POST",
    },
  );
}

export async function adminDeleteCommentApi(
  commentId: string,
  reason: string,
): Promise<{ ok: boolean; message: string }> {
  return requestJson(
    `/api/v1/admin/comments/${encodeURIComponent(commentId)}/delete`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}
