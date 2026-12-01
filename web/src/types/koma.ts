export type RenderMode =
  | "mangaPagedRtl"
  | "comicPagedLtr"
  | "manhwaScroll"
  | "visualNovel"
  | "hybridComic"
  | "lightNovel";

export type NodeKind = "scene" | "choiceHub" | "puzzle" | "checkpoint" | "ending";

export type ImageFormat = "webp" | "avif" | "png";

export type DialogueStyle =
  | "speechBubble"
  | "narrationBox"
  | "novelBox"
  | "sfxText";

export type BubbleShape =
  | "oval"
  | "roundedRect"
  | "thought"
  | "shout"
  | "frameless";

export type BubbleTailSide = "none" | "bottom" | "top" | "left" | "right";

export interface BubbleStyle {
  shape: BubbleShape | string;
  tailSide: BubbleTailSide | string;
  tailAngle: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  textColor: string;
  shadow: boolean;
  maxWidthPct?: number;
}

export interface BubblePreset {
  id: string;
  name: string;
  style: BubbleStyle;
}

export interface DialogueBoxTheme {
  bgType: "solid" | "gradient" | "glass" | "imageFrame" | string;
  bgColor: string;
  bgColorEnd?: string;
  bgOpacity: number;
  frameImageUrl?: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  fontFamily: "sans" | "serif" | "mono" | "display" | "custom" | string;
  customFontUrl?: string;
  customFontName?: string;
  fontSize?: number;
  textColor: string;
  nameplatePos: "left" | "center" | "right" | "inline" | string;
  nameplateBg: string;
  nameplateText: string;
  bottomOffset: number;
}

export interface CharacterDef {
  id: string;
  name: string;
  color?: string;
  voicePitch?: string;
  voiceBlipUrl?: string;
  emotions: Record<string, string>;
}

export interface WeatherParams {
  intensity?: number;
  speed?: number;
  wind?: number;
  opacity?: number;
  scale?: number;
  tint?: string;
}

export type AudioChannel = "ambient" | "bgm" | "sfx" | "voice";

export type StateValue = boolean | number | string;

export interface VariableDef {
  initial: StateValue;
  description?: string;
}

export interface EditorPosition {
  x: number;
  y: number;
}

export interface Dimensions {
  width: number;
  height: number;
}

export interface ImageVariant {
  width: number;
  format: ImageFormat;
  url: string;
  bytes: number;
}

export interface TileSlice {
  index: number;
  yOffset: number;
  width: number;
  height: number;
  thumbhash: string;
  variants: ImageVariant[];
}

export type LayerContent =
  | {
      type: "tiledImage";
      assetId: string;
      totalWidth: number;
      totalHeight: number;
      tiles: TileSlice[];
      parallaxFactor: number;
      objectFit?: string;
    }
  | {
      type: "dialogue";
      speaker?: string;
      text: string;
      style: DialogueStyle;
      anchorX: number;
      anchorY: number;
      typingSpeedCps?: number;
      voicePitch?: "none" | "soft" | "bright" | "deep" | string;
      speakerEmotion?: string;
      bubbleStyle?: BubbleStyle;
    }
  | {
      type: "portraitQuote";
      characterId?: string;
      speaker: string;
      emotion?: string;
      avatarUrl?: string;
      text: string;
    }
  | {
      type: "chatThread";
      title?: string;
      messages: ChatMessageItem[];
    }
  | {
      type: "proseHeading";
      text: string;
      level?: number;
    }
  | {
      type: "audio";
      url: string;
      channel: AudioChannel;
      volume: number;
      crossfadeMs: number;
      loopTrack: boolean;
      action?: "play" | "fadeOut" | "stop" | string;
      startSec?: number;
      endSec?: number;
    }
  | {
      type: "systemBox";
      title?: string;
      tone?: "cyan" | "emerald" | "amber" | "crimson";
      text: string;
    }
  | {
      type: "sceneBreak";
      symbol?: string;
    }
  | {
      type: "choiceOverlay";
      prompt?: string;
    };

export type CompareOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte";

export type Condition =
  | {
      type: "compare";
      var: string;
      op: CompareOp;
      value: StateValue;
    }
  | {
      type: "and";
      conditions: Condition[];
    }
  | {
      type: "or";
      conditions: Condition[];
    }
  | {
      type: "not";
      condition: Condition;
    };

export type StateAction =
  | { type: "set"; var: string; value: StateValue }
  | { type: "add"; var: string; delta: number }
  | { type: "sub"; var: string; delta: number }
  | { type: "toggle"; var: string };

export type TriggerEffect =
  | {
      type: "crossfadeAudio";
      url: string;
      channel: AudioChannel;
      volume: number;
      crossfadeMs: number;
    }
  | { type: "revealLayer"; layerId: string }
  | {
      type: "gpuTransform";
      layerId: string;
      translateY: number;
      scale: number;
      opacity: number;
    }
  | { type: "mutateState"; actions: StateAction[] };

export interface ViewportTrigger {
  id: string;
  scrollProgress: number;
  once: boolean;
  condition?: Condition;
  effect: TriggerEffect;
}

export interface Layer {
  id: string;
  zIndex: number;
  visibleIf?: Condition;
  content: LayerContent;
}

export type SceneEffect =
  | "none"
  | "crossfade"
  | "fadeBlack"
  | "zoomIn"
  | "zoomOut"
  | "screenShake"
  | "flashWhite"
  | "slideLeft"
  | "kenBurns";

export interface GuidedFrameRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HotspotRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SpriteSlot = "left" | "center" | "right";
export type SpriteMotion =
  | "none"
  | "idleBreathing"
  | "fadeIn"
  | "fadeOut"
  | "enterLeft"
  | "enterRight"
  | "slideUp"
  | "hop"
  | "doubleJump"
  | "tremble"
  | "nod"
  | "leanIn";

export interface SpriteKeyframe {
  time: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  easing: string;
}

export interface SceneSprite {
  id: string;
  characterName: string;
  characterId?: string;
  emotion?: string;
  imageUrl: string;
  slot: SpriteSlot | string;
  motion: SpriteMotion | string;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  flipX?: boolean;
  zOrder?: number;
  foreground?: boolean;
  keyframes?: SpriteKeyframe[];
}

export type WeatherEffect =
  | "none"
  | "rain"
  | "snow"
  | "fog"
  | "petals"
  | "sunbeams"
  | "sparks"
  | "lightning"
  | "filmGrain";

export interface NodeAchievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  isSecret: boolean;
}

export type PuzzleKind = "keypad" | "sequence" | "spotClue";

export interface PuzzleClueRect {
  id: string;
  label: string;
  foundText?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScenePuzzle {
  kind: PuzzleKind | string;
  prompt: string;
  solution: string;
  hint?: string;
  options?: string[];
  clues?: PuzzleClueRect[];
  maxAttempts: number;
  rewardVar?: string;
}

export interface ReviewPin {
  id: string;
  x: number;
  y: number;
  author: string;
  text: string;
  resolved: boolean;
}

export interface SceneNode {
  id: string;
  title: string;
  kind: NodeKind;
  group?: string;
  renderModeOverride?: RenderMode;
  sceneEffect?: SceneEffect;
  achievement?: NodeAchievement;
  puzzle?: ScenePuzzle;
  isTeaser?: boolean;
  teaserCaption?: string;
  sprites?: SceneSprite[];
  cameraKeyframes?: SpriteKeyframe[];
  guidedFrames?: GuidedFrameRect[];
  weatherEffect?: WeatherEffect | string;
  weatherParams?: WeatherParams;
  autoAdvanceMs?: number;
  typingSpeedCps?: number;
  voiceBlipUrl?: string;
  bgFit?: "cover" | "containBlur" | "contain" | string;
  stripBgColor?: string;
  stripBgGradientToNext?: boolean;
  spacerHeightPx?: number;
  spacerBgEnd?: string;
  animatedLoopUrl?: string;
  reviewPins?: ReviewPin[];
  progressiveReveal?: boolean;
  editorPos: EditorPosition;
  dimensions?: Dimensions;
  layers: Layer[];
  onEnterActions: StateAction[];
  viewportTriggers: ViewportTrigger[];
}

export type EdgeTrigger =
  | { type: "next" }
  | { type: "choice"; label: string; hint?: string }
  | { type: "autoCondition" }
  | { type: "puzzleSuccess" }
  | { type: "puzzleFailure" };

export interface StoryEdge {
  id: string;
  from: string;
  to: string;
  trigger: EdgeTrigger;
  condition?: Condition;
  actions: StateAction[];
  priority: number;
  hotspot?: HotspotRect;
}

export interface LocalizedDialogue {
  speaker?: string;
  text: string;
}

export interface LocalizedChoice {
  label: string;
  hint?: string;
}

export interface LocalizedPuzzle {
  prompt?: string;
  hint?: string;
  options?: string[];
}

export interface GraphLocalePack {
  nodeTitles?: Record<string, string>;
  dialogues?: Record<string, LocalizedDialogue>;
  choices?: Record<string, LocalizedChoice>;
  puzzles?: Record<string, LocalizedPuzzle>;
}

export interface ChatMessageItem {
  id: string;
  sender: string;
  side: "left" | "right" | "system" | string;
  text: string;
  avatarUrl?: string;
  timestamp?: string;
}

export interface GlossaryEntry {
  id: string;
  term: string;
  category: string;
  description: string;
}

export interface StoryGraph {
  schemaVersion: number;
  entryNodeId: string;
  renderMode: RenderMode;
  comicSubmode?: "paged" | "carousel" | string;
  stageAspect?: "16:9" | "16:10" | "4:3" | string;
  coverSpreadOffset?: boolean;
  screentoneCrisp?: boolean;
  afterwordTitle?: string;
  afterwordText?: string;
  afterwordImageUrl?: string;
  chapterThumbUrl?: string;
  protectArtwork?: boolean;
  variables: Record<string, VariableDef>;
  characters?: CharacterDef[];
  glossary?: GlossaryEntry[];
  dialogueTheme?: DialogueBoxTheme;
  bubblePresets?: BubblePreset[];
  nodes: SceneNode[];
  edges: StoryEdge[];
  locales?: Record<string, GraphLocalePack>;
}

export interface AvailableChoice {
  edgeId: string;
  to: string;
  label: string;
  hint?: string;
  hotspot?: HotspotRect;
}

export interface ViewportTriggerStatus {
  id: string;
  scrollProgress: number;
  once: boolean;
  alreadyFired: boolean;
  conditionMet: boolean;
  effect: TriggerEffect;
}

export interface NodeCheckpoint {
  state: Record<string, StateValue>;
  firedTriggers: string[];
}

export interface DialogueLogEntry {
  step: number;
  nodeId: string;
  nodeTitle: string;
  speaker?: string;
  text: string;
  choiceLabel?: string;
}

export interface BranchMapNode {
  id: string;
  title: string;
  kind: NodeKind;
  group?: string;
  editorPos: EditorPosition;
  isVisited: boolean;
  isCurrent: boolean;
  hasCheckpoint: boolean;
}

export interface BranchMapEdge {
  id: string;
  from: string;
  to: string;
  isChoice: boolean;
  label?: string;
  isUnlocked: boolean;
}

export interface BranchMapSnapshot {
  nodes: BranchMapNode[];
  edges: BranchMapEdge[];
}

export interface SessionSaveData {
  currentNodeId: string;
  state: Record<string, StateValue>;
  visitedNodes: string[];
  firedTriggers: string[];
  traversedEdges?: string[];
  checkpoints: Record<string, NodeCheckpoint>;
  backlog: DialogueLogEntry[];
}

export interface RuntimeSnapshot {
  currentNodeId: string;
  title: string;
  kind: NodeKind;
  effectiveRenderMode: RenderMode;
  sceneEffect?: SceneEffect;
  achievement?: NodeAchievement;
  puzzle?: ScenePuzzle;
  hasPuzzleFailureEdge?: boolean;
  sprites?: SceneSprite[];
  cameraKeyframes?: SpriteKeyframe[];
  characters?: CharacterDef[];
  dialogueTheme?: DialogueBoxTheme;
  bubblePresets?: BubblePreset[];
  guidedFrames?: GuidedFrameRect[];
  weatherEffect?: WeatherEffect | string;
  weatherParams?: WeatherParams;
  autoAdvanceMs?: number;
  typingSpeedCps?: number;
  voiceBlipUrl?: string;
  bgFit?: "cover" | "containBlur" | "contain" | string;
  stripBgColor?: string;
  stripBgGradientToNext?: boolean;
  spacerHeightPx?: number;
  spacerBgEnd?: string;
  animatedLoopUrl?: string;
  progressiveReveal?: boolean;
  comicSubmode?: "paged" | "carousel" | string;
  stageAspect?: "16:9" | "16:10" | "4:3" | string;
  coverSpreadOffset?: boolean;
  screentoneCrisp?: boolean;
  afterwordTitle?: string;
  afterwordText?: string;
  afterwordImageUrl?: string;
  protectArtwork?: boolean;
  dimensions?: Dimensions;
  visibleLayers: Layer[];
  viewportTriggers: ViewportTriggerStatus[];
  availableChoices: AvailableChoice[];
  canAdvanceNext: boolean;
  canStepBack: boolean;
  isEnding: boolean;
  state: Record<string, StateValue>;
  visitedNodes: string[];
  backlog: DialogueLogEntry[];
}

export interface TriggerFiredResult {
  fired: boolean;
  effect?: TriggerEffect;
  snapshot: RuntimeSnapshot;
}

export type Severity = "error" | "warning" | "info";

export interface Diagnostic {
  code: string;
  severity: Severity;
  message: string;
  nodeIds: string[];
  edgeIds: string[];
}

export interface GraphStats {
  nodeCount: number;
  edgeCount: number;
  reachableNodes: number;
  endingCount: number;
  branchPoints: number;
  cycleCount: number;
}

export interface ValidationReport {
  isValid: boolean;
  stats: GraphStats;
  diagnostics: Diagnostic[];
}

export type ReleaseStatus = "ongoing" | "completed" | "oneshot";
export type ChapterReleaseStatus = "draft" | "scheduled" | "published";
export type LibraryShelf = "none" | "reading" | "planned" | "completed" | "dropped";

export interface ProjectRecord {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  synopsis: string;
  authorId?: string | null;
  authorUsername: string;
  authorName: string;
  primaryFormat: RenderMode;
  themePreset: string;
  releaseStatus: string;
  ageRating: string;
  estimatedMinutes: number;
  tags: string[];
  contentWarnings: string[];
  likesCount: number;
  viewsCount: number;
  coverUrl?: string | null;
  coverThumbhash?: string | null;
  isFeatured: boolean;
  isPublished: boolean;
  hiddenByModeration?: boolean;
  previewFrames?: PreviewFrameDto[];
  jamBadge?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PreviewFrameDto {
  imageUrl: string;
  thumbhash?: string | null;
  caption?: string | null;
}

export interface FeedFrameDto {
  id: string;
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  authorId?: string | null;
  authorUsername: string;
  authorName: string;
  primaryFormat: RenderMode;
  ageRating: string;
  contentWarnings: string[];
  tags: string[];
  firstChapterSlug: string;
  chapterSlug: string;
  chapterTitle: string;
  nodeId: string;
  nodeTitle: string;
  imageUrl: string;
  coverUrl?: string | null;
  spriteUrl?: string | null;
  audioUrl?: string | null;
  thumbhash?: string | null;
  width: number;
  height: number;
  hookText?: string | null;
  speaker?: string | null;
  choicePreview?: string | null;
  isPinnedTeaser: boolean;
  likesCount: number;
  viewsCount: number;
  jamBadge?: string | null;
}

export interface JamSubmissionDto {
  id: string;
  jamId: string;
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  authorUsername: string;
  authorName: string;
  primaryFormat: RenderMode;
  ageRating: string;
  estimatedMinutes: number;
  coverUrl?: string | null;
  coverThumbhash?: string | null;
  pitchNote: string;
  votesCount: number;
  isWinner: boolean;
  viewerVoted: boolean;
  createdAt: string;
}

export interface ComicJamDto {
  id: string;
  slug: string;
  title: string;
  theme: string;
  tagline: string;
  description: string;
  rulesSummary: string;
  status: "active" | "voting" | "upcoming" | "completed" | string;
  pageLimitMin: number;
  pageLimitMax: number;
  allowedFormats: RenderMode[];
  prizePool: string;
  startsAt: string;
  endsAt: string;
  hostUsername: string;
  submissionsCount: number;
  submissions: JamSubmissionDto[];
  createdAt: string;
}

export type CollabRole = "artist" | "writer" | "colorist_typer";
export type CollabScale = "oneshot_jam" | "series";
export type CollabCompensation = "enthusiasm" | "revshare_50_50" | "paid";

export interface CollabAttachedProjectDto {
  slug: string;
  title: string;
  primaryFormat: RenderMode;
  coverUrl?: string | null;
  coverThumbhash?: string | null;
}

export interface CollabPostDto {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  lookingForRole: CollabRole | string;
  authorSpecialty: string;
  headline: string;
  pitchSynopsis: string;
  projectScale: CollabScale | string;
  compensation: CollabCompensation | string;
  genres: string[];
  sampleImages: string[];
  attachedProjects: CollabAttachedProjectDto[];
  telegramUrl: string;
  discordHandle: string;
  status: string;
  createdAt: string;
}

export interface ChapterSummary {
  id: string;
  projectId: string;
  slug: string;
  title: string;
  volumeNumber?: number;
  chapterNumber: number;
  releaseStatus: ChapterReleaseStatus;
  publishAt?: string | null;
  previewToken: string;
  isPublished: boolean;
  pageCount?: number;
  hasArtwork?: boolean;
  updatedAt: string;
}

export interface ChapterRecord {
  id: string;
  projectId: string;
  slug: string;
  title: string;
  volumeNumber?: number;
  chapterNumber: number;
  storyGraph: StoryGraph;
  draftStoryGraph?: StoryGraph | null;
  validationReport: ValidationReport;
  releaseStatus: ChapterReleaseStatus;
  publishAt?: string | null;
  previewToken: string;
  isPublished: boolean;
  updatedAt: string;
}

export interface ReadingProgressDto {
  projectSlug: string;
  chapterSlug: string;
  nodeId: string;
  nodeTitle: string;
  scrollPercent: number;
  saveData: SessionSaveData;
  updatedAt: string;
}

export interface SaveSlotDto {
  id: string;
  slotNumber: number;
  label: string;
  chapterSlug: string;
  nodeId: string;
  nodeTitle: string;
  scrollPercent: number;
  saveData: SessionSaveData;
  updatedAt: string;
}

export interface ProjectViewerState {
  liked: boolean;
  shelf: LibraryShelf;
  isFavorite: boolean;
  isFollowingAuthor: boolean;
  canManage: boolean;
  progress?: ReadingProgressDto | null;
  unlockedEndingIds: string[];
}

export interface ProjectDetailResponse {
  project: ProjectRecord;
  chapters: ChapterSummary[];
  activeChapter?: ChapterRecord | null;
  viewer: ProjectViewerState;
  bookmarksCount?: number;
  authorSocialLinks?: SocialLinks;
  authorAvatarUrl?: string | null;
}

export type ChapterReactionKey = "fire" | "heart" | "shock" | "tears" | "clap";

export interface ChapterReactionsDto {
  counts: Record<string, number>;
  viewerReactions: string[];
}

export interface TelegramSubDto {
  connected: boolean;
  chatId: string;
  bindCode: string;
  enabled: boolean;
  botUsername: string;
  botConfigured: boolean;
}

export interface SocialLinks {
  boosty?: string;
  tribute?: string;
  donationalerts?: string;
  kaspi?: string;
  patreon?: string;
  kofi?: string;
  telegram?: string;
  website?: string;
  github?: string;
}

export interface UserPublic {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  socialLinks: SocialLinks;
  isAdmin: boolean;
  isRoot?: boolean;
  isBanned?: boolean;
  banReason?: string;
  followersCount: number;
  createdAt: string;
}

export interface AuthSessionResponse {
  token: string;
  user: UserPublic;
}

export type TierRank = "S" | "A" | "B" | "C" | "D" | "E";

export interface ReaderStatsSummary {
  titlesReadCount: number;
  endingsUnlockedCount: number;
  rankTitle: string;
  nextRankTitle?: string | null;
  nextRankTarget: number;
  currentStreak: number;
  bestStreak: number;
  lastActiveDate?: string | null;
}

export interface UserAchievementDto {
  code: string;
  title: string;
  description: string;
  rarity: string;
  icon: string;
  progress: number;
  target: number;
  unlocked: boolean;
  unlockedAt?: string | null;
}

export interface StoryAchievementDto {
  projectSlug: string;
  projectTitle: string;
  projectCoverUrl?: string | null;
  chapterSlug: string;
  chapterTitle: string;
  nodeId: string;
  achId: string;
  title: string;
  description: string;
  icon: string;
  isSecret: boolean;
  unlocked: boolean;
  unlockedAt?: string | null;
}

export interface TierListItemDto {
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  primaryFormat: RenderMode;
  coverUrl?: string | null;
  coverThumbhash?: string | null;
  tier: TierRank;
  position: number;
}

export interface ShowcaseEntryDto {
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  authorName: string;
  authorUsername: string;
  primaryFormat: RenderMode;
  ageRating: string;
  coverUrl?: string | null;
  coverThumbhash?: string | null;
  jamBadge?: string | null;
  personalNote: string;
  position: number;
}

export interface LibraryEntryDto {
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  authorName: string;
  primaryFormat: RenderMode;
  ageRating?: string;
  coverUrl?: string | null;
  coverThumbhash?: string | null;
  jamBadge?: string | null;
  isEarlyReader?: boolean;
  unlockedEndingsCount?: number;
  shelf: LibraryShelf;
  isFavorite: boolean;
  updatedAt: string;
}

export interface RecentChapterDto {
  projectSlug: string;
  projectTitle: string;
  authorName: string;
  primaryFormat: RenderMode;
  ageRating: string;
  tags: string[];
  coverUrl?: string | null;
  coverThumbhash?: string | null;
  chapterSlug: string;
  chapterTitle: string;
  chapterNumber: number;
  updatedAt: string;
}

export interface CommunityShelfCardDto {
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  rankTitle: string;
  titlesCount: number;
  topNote?: string | null;
  covers: string[];
  sampleTitles: string[];
}

export interface HomeDigestDto {
  recentChapters: RecentChapterDto[];
  communityShelves: CommunityShelfCardDto[];
}

export interface UserSearchItemDto {
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  bio: string;
  followersCount: number;
}

export interface GlobalSearchResponseDto {
  projects: ProjectRecord[];
  users: UserSearchItemDto[];
  jams: ComicJamDto[];
  collabs: CollabPostDto[];
}

export interface UnlockedEndingDto {
  projectSlug: string;
  projectTitle: string;
  chapterSlug: string;
  nodeId: string;
  nodeTitle: string;
  unlockedAt: string;
}

export interface SceneBookmarkDto {
  id: string;
  projectSlug: string;
  projectTitle: string;
  chapterSlug: string;
  nodeId: string;
  nodeTitle: string;
  note: string;
  createdAt: string;
}

export interface ProfileDetailResponse {
  user: UserPublic;
  isFollowing: boolean;
  authoredProjects: ProjectRecord[];
  showcase: ShowcaseEntryDto[];
  favorites: ProjectRecord[];
  library: LibraryEntryDto[];
  readerStats: ReaderStatsSummary;
  achievements: UserAchievementDto[];
  storyAchievements: StoryAchievementDto[];
  tierList: TierListItemDto[];
  unlockedEndings: UnlockedEndingDto[];
  bookmarks: SceneBookmarkDto[];
}

export interface CommentDto {
  id: string;
  projectId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  isProjectAuthor: boolean;
  chapterSlug?: string | null;
  branchNodeId?: string | null;
  branchLabel?: string | null;
  parentId?: string | null;
  body: string;
  isSpoiler: boolean;
  likesCount?: number;
  dislikesCount?: number;
  viewerVote?: -1 | 0 | 1 | number;
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  kind: string;
  title: string;
  body: string;
  linkUrl: string;
  isRead: boolean;
  createdAt: string;
}

export interface SceneIssueReportDto {
  id: string;
  projectSlug: string;
  chapterSlug: string;
  nodeId: string;
  reporterUsername?: string | null;
  category: string;
  description: string;
  status: string;
  createdAt: string;
}

export interface SceneFunnelItem {
  nodeId: string;
  nodeTitle: string;
  enteredSessions: number;
  continuedSessions: number;
  dropoffSessions: number;
  dropoffPercent: number;
}

export interface ChoiceStatItem {
  fromNodeId: string;
  edgeId: string;
  label: string;
  picks: number;
  percent: number;
}

export interface AnalyticsSummaryResponse {
  totalSessions: number;
  totalViews: number;
  likesCount: number;
  sceneFunnel: SceneFunnelItem[];
  choiceDistribution: ChoiceStatItem[];
}

export interface MediaManifest {
  assetId: string;
  totalWidth: number;
  totalHeight: number;
  sourceBytes: number;
  tileCount: number;
  processingMs: number;
  tiles: TileSlice[];
}

export interface MediaAssetRecord {
  id: string;
  projectId?: string | null;
  assetKind: "image" | "audio" | "font";
  audioUrl?: string | null;
  originalFilename: string;
  originalWidth: number;
  originalHeight: number;
  tileCount: number;
  manifest: MediaManifest;
  createdAt: string;
}

export type JobStatus = "queued" | "processing" | "completed" | "failed";

export interface MediaJobEvent {
  jobId: string;
  status: JobStatus;
  stage: string;
  tilesDone: number;
  tilesTotal: number;
  percent: number;
  assetId?: string;
  manifest?: MediaManifest;
  error?: string;
}

export interface ProjectExportBundle {
  formatVersion: number;
  exportedAt: string;
  project: ProjectRecord;
  chapters: ChapterRecord[];
}

export interface ContentReportDto {
  id: string;
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  authorUsername: string;
  reporterUsername?: string | null;
  reason: string;
  details: string;
  status: "open" | "resolved" | "dismissed";
  moderatorNote: string;
  createdAt: string;
}

export interface SupportTicketDto {
  id: string;
  userId?: string | null;
  username?: string | null;
  contactEmail: string;
  category: string;
  subject: string;
  message: string;
  status: "open" | "answered" | "closed";
  moderatorReply: string;
  repliedByUsername?: string | null;
  createdAt: string;
}

export interface AdminKpiStats {
  usersCount: number;
  bannedUsersCount: number;
  adminsCount: number;
  projectsCount: number;
  publishedProjectsCount: number;
  chaptersCount: number;
  commentsCount: number;
  openReportsCount: number;
  openTicketsCount: number;
  activeSessionsCount: number;
}

export interface AdminUserRowDto {
  id: string;
  username: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
  isAdmin: boolean;
  isRoot?: boolean;
  isBanned: boolean;
  banReason: string;
  bannedAt?: string | null;
  projectsCount: number;
  commentsCount: number;
  activeSessionsCount: number;
  createdAt: string;
}

export interface AdminProjectItemDto {
  project: ProjectRecord;
  chapters: ChapterSummary[];
  commentsCount: number;
}

export interface AdminCommentItemDto {
  id: string;
  projectSlug: string;
  projectTitle: string;
  chapterSlug?: string | null;
  userId: string;
  username: string;
  displayName: string;
  body: string;
  createdAt: string;
}

export interface AdminAuditLogDto {
  id: string;
  adminUserId: string;
  adminUsername: string;
  actionType: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  reason: string;
  createdAt: string;
}

export interface AdminOverviewResponse {
  stats: AdminKpiStats;
  projects: AdminProjectItemDto[];
  users: AdminUserRowDto[];
  recentComments: AdminCommentItemDto[];
  reports: ContentReportDto[];
  tickets: SupportTicketDto[];
  auditLogs: AdminAuditLogDto[];
}

export interface FeedPostDto {
  id: string;
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  primaryFormat: RenderMode;
  ageRating: string;
  coverUrl?: string | null;
  authorId: string;
  authorUsername: string;
  authorName: string;
  authorAvatarUrl?: string | null;
  chapterSlug: string;
  chapterTitle: string;
  nodeId: string;
  authorQuote: string;
  excerptText: string;
  previewImageUrl?: string | null;
  isAdult: boolean;
  impressionsCount: number;
  clicksCount: number;
  likesCount: number;
  commentsCount: number;
  viewerLiked: boolean;
  canDelete: boolean;
  isOwner: boolean;
  createdAt: string;
}

export interface FeedPostCommentDto {
  id: string;
  postId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  body: string;
  createdAt: string;
}

export const RENDER_MODE_LABELS: Record<RenderMode, string> = {
  mangaPagedRtl: "Манга",
  comicPagedLtr: "Комикс",
  manhwaScroll: "Манхва",
  visualNovel: "Новелла",
  hybridComic: "Интерактив",
  lightNovel: "Ранобэ",
};

export const RENDER_MODE_FULL_LABELS: Record<RenderMode, string> = {
  mangaPagedRtl: "Манга (справа налево)",
  comicPagedLtr: "Комикс / Стрип",
  manhwaScroll: "Вебтун / Манхва",
  visualNovel: "Визуальная новелла",
  hybridComic: "Интерактивный комикс",
  lightNovel: "Ранобэ / Текстовая новелла",
};

export const RELEASE_STATUS_LABELS: Record<string, string> = {
  ongoing: "Онгоинг",
  completed: "Завершён",
  oneshot: "Ваншот",
};

export const SHELF_LABELS: Record<LibraryShelf, string> = {
  none: "Не в списках",
  reading: "Читаю",
  planned: "В планах",
  completed: "Прочитано",
  dropped: "Отложено",
};
