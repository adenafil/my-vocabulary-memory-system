export type CaptureStatus = "inbox" | "in_progress" | "curated" | "archived";
export type Recognition = "unknown" | "familiar" | "uncertain" | "known";
export type ReviewRecognitionFilter = Recognition;

export type User = { id: string; username: string };

export type Term = {
  id: string;
  canonicalForm: string;
  normalizedForm: string;
  partOfSpeech: string;
  generalNote?: string | null;
};

export type CaptureKind = "image" | "text" | "moment";
export type CaptureFrameStatus = "queued" | "processing" | "failed";
export type CaptureContextSource = "manual" | "ocr" | "subtitle" | "subtitle_auto";
export type CaptureOcrStatus =
  | "pending"
  | "applied"
  | "suggested"
  | "empty"
  | "failed"
  | "skipped"
  | "dismissed"
  | "not_applicable";

export type ThreadItemSummary = {
  id: string;
  position: number;
  text: string;
};

export type CaptureThreadItem = ThreadItemSummary & {
  captureId: string;
  /** Manual translation of this paragraph; independent of the capture-level translation. */
  translation: string | null;
  startOffset: number | null;
  endOffset: number | null;
  createdAt: string;
  updatedAt: string;
};

export type TimelineEncounterCapture = {
  id: string;
  status: CaptureStatus;
  kind: CaptureKind;
  textContent: string | null;
  contextText: string | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  /** Subtitle timing is optional because older cached term payloads predate it. */
  subtitleStartMs?: number | null;
  subtitleEndMs?: number | null;
  encounteredAt: string | null;
  uploadedAt: string;
  curatedAt: string | null;
  imageUrl: string | null;
};

export type TimelineEncounter = {
  id: string;
  surfaceForm: string | null;
  meaningInContext: string | null;
  recognition: Recognition | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  /** Optional because older cached term payloads predate frame linking. */
  frameId?: string | null;
  /** Paragraph this encounter is anchored to, when the capture has a Thread. */
  threadItem?: ThreadItemSummary | null;
  capture: TimelineEncounterCapture;
};

export type TermDetail = {
  term: Term;
  encounterCount: number;
  firstSeen: string | null;
  lastSeen: string | null;
  recognitionSequence: Array<Recognition>;
  /** Optional because older cached term payloads predate frame carousels. */
  framesByCapture?: Record<string, CaptureFrame[]>;
  encounters: TimelineEncounter[];
};

export type TermReview = {
  id: string;
  termId: string;
  encounterId: string | null;
  recognition: Recognition;
  note: string | null;
  createdAt: string;
  term: Pick<Term, "id" | "canonicalForm" | "partOfSpeech">;
  encounter: {
    id: string;
    surfaceForm: string | null;
    meaningInContext: string | null;
    recognition: Recognition | null;
    createdAt: string;
  } | null;
};

export type TermReviewList = {
  term: Pick<Term, "id" | "canonicalForm" | "partOfSpeech">;
  reviews: TermReview[];
};

export type ReviewCandidate = {
  term: Pick<Term, "id" | "canonicalForm" | "partOfSpeech"> & { generalNote?: string | null };
  encounter: {
    id: string;
    surfaceForm: string | null;
    meaningInContext: string | null;
    recognition: Recognition | null;
    note: string | null;
    createdAt: string;
    /** Optional because older cached review payloads predate frame linking. */
    frameId?: string | null;
    /** Paragraph this encounter is anchored to, when the capture has a Thread. */
    threadItem?: ThreadItemSummary | null;
    capture: {
      id: string;
      status: CaptureStatus;
      kind: CaptureKind;
      textContent: string | null;
      contextText: string | null;
      /** Optional because older cached review payloads predate capture translations. */
      translation?: string | null;
      sourceType: string | null;
      sourceTitle: string | null;
      sourceDetail: string | null;
      /** Source playback fields are optional because older cached review payloads predate them. */
      sourceUrl?: string | null;
      subtitleStartMs?: number | null;
      subtitleEndMs?: number | null;
      uploadedAt: string;
      imageUrl: string | null;
      /** Optional because older cached review payloads predate frame carousels. */
      frames?: CaptureFrame[];
    };
  };
  /** Optional because older cached review payloads predate other-sense hints. */
  otherEncounters?: Array<{ meaningInContext: string | null }>;
};

export type ReviewQueue = "waiting" | "never" | "all";

export type ReviewUnavailableReason = "no_rated_encounters" | "no_matches" | "all_seen" | "all_recent" | "no_never_reviewed";

export type ReviewNextResponse = {
  candidate: ReviewCandidate | null;
  reason: ReviewUnavailableReason | null;
};

export type NotificationRunState =
  | "unsupported"
  | "disabled"
  | "no_device"
  | "paused"
  | "quiet"
  | "active"
  | "caught_up_today"
  | "resting"
  | "nothing_to_review";

export type NotificationSubscription = {
  id: string;
  endpoint: string;
  label: string | null;
  userAgent: string | null;
  enabled: boolean;
  createdAt: string;
  lastSuccessAt: string | null;
  failureCount: number;
};

export type NotificationState = {
  supported: boolean;
  vapidPublicKey: string | null;
  settings: {
    enabled: boolean;
    intervalMinutes: number;
    reviewIntervalDays: number;
    quietHours: { start: number; end: number } | null;
    showImage: boolean;
    vagueNotifications: boolean;
    pausedUntil: string | null;
    lastSentAt: string | null;
  };
  subscriptions: NotificationSubscription[];
  status: {
    state: NotificationRunState;
    reason: ReviewUnavailableReason | null;
    nextSendAt: string | null;
    eligible: number;
    servedToday: number;
    todayReviews: number;
    neverReviewed: number;
  };
};

export type NotificationSettingsInput = {
  enabled?: boolean;
  intervalMinutes?: number;
  quietHours?: { start: number; end: number } | null;
  showImage?: boolean;
  vagueNotifications?: boolean;
  pausedUntil?: string | null;
};

export type TermStat = {
  termId: string;
  canonicalForm: string;
  normalizedForm: string;
  partOfSpeech: string;
  encounterCount: number;
  firstSeen: string | null;
  lastSeen: string | null;
  recognitionSequence: Array<Recognition>;
  latestEncounter: {
    meaningInContext: string | null;
    note: string | null;
  } | null;
};

export type TermStatsResponse = {
  terms: TermStat[];
  total: number;
  nextCursor: string | null;
};

export type StatsOverview = {
  learned: Array<{ term: Pick<Term, "id" | "canonicalForm"> }>;
  forgotten: Array<{ term: Pick<Term, "id" | "canonicalForm"> }>;
};

export type StatsActivityDay = {
  date: string;
  captures: number;
  curated: number;
  terms: number;
  encounters: number;
  reviews: number;
};

export type StatsActivity = {
  days: number;
  startDate: string;
  endDate: string;
  totals: { captures: number; curated: number; terms: number; encounters: number; reviews: number };
  buckets: StatsActivityDay[];
};

export type StatsActivityYears = {
  years: number[];
};

export type StatsReviewHealth = {
  intervalDays: number;
  queue: {
    reviewable: number;
    neverReviewed: number;
    inCooldown: number;
    eligible: number;
    eligibleByRecognition: Record<Recognition, number>;
  };
  pace: {
    reviewsTotal: number;
    reviewsToday: number;
    reviewsLast7Days: number;
    reviewsLast30Days: number;
    activeDaysLast30Days: number;
    averagePerActiveDay: number;
    inflowPerDay: { last7Days: number; last30Days: number };
    goal: number;
    goalMet: boolean;
    progressPercent: number;
  };
  spacing: {
    medianRepeatIntervalDays: number | null;
    medianFirstReviewLatencyHours: number | null;
    termsReviewedOnce: number;
    termsReviewedTwiceOrMore: number;
    neverRepeatedPercent: number | null;
  };
  leakage: {
    sameDayRepeats: number;
    sameSittingRepeats: number;
    medianSecondsPerReview: number | null;
  };
  projection: {
    current: { rate: number; turnaroundDays: number | null; backlogDaysToClear: number | null };
    scenarios: Array<{
      reviewsPerDay: number;
      turnaroundDays: number;
      backlogDaysToClear: number | null;
      minutesPerDay: number;
      isGoal: boolean;
    }>;
    suggestedDailyReviews: number;
  };
};

export type StatsRecapDay = {
  date: string;
  reviews: number;
  newTerms: number;
  captures: number;
  curated: number;
  encounters: number;
  sessions: number;
  known: number;
  up: number;
  flat: number;
  down: number;
  gainedKnown: number;
  lostKnown: number;
};

export type StatsRecapTotals = {
  reviews: number;
  newTerms: number;
  captures: number;
  curated: number;
  encounters: number;
  sessions: number;
  activeDays: number;
  known: number;
  up: number;
  flat: number;
  down: number;
  gainedKnown: number;
  lostKnown: number;
};

export type StatsRecapWeek = {
  startDate: string;
  endDate: string;
  daysElapsed: number;
  totals: StatsRecapTotals;
  days: StatsRecapDay[];
};

export type StatsLearningStreak = {
  current: number;
  longest: number;
  activeDaysThisWeek: number;
  lastActiveDate: string | null;
};

export type StatsDueForecast = {
  neverReviewed: number;
  overdue: number;
  dueToday: number;
  readyNow: number;
  days: Array<{ date: string; due: number; isToday: boolean }>;
};

export type StatsMovementSummary = {
  up: number;
  flat: number;
  down: number;
  net: number;
  gainedKnown: number;
  lostKnown: number;
};

export type StatsMovementWeek = StatsMovementSummary & {
  startDate: string;
  isCurrent: boolean;
};

export type StatsMovement = {
  matrix: Record<Recognition, Record<Recognition, number>>;
  allTime: StatsMovementSummary;
  weeks: StatsMovementWeek[];
};

export type StatsLearning = {
  recap: { current: StatsRecapWeek; previous: StatsRecapWeek };
  streak: StatsLearningStreak;
  forecast: StatsDueForecast;
  movement: StatsMovement;
  hours: Array<{ hour: number; reviews: number }>;
  intervalDays: number;
};

export type ReviewProgress = {
  today: number;
  goal: number;
  intervalDays: number;
  eligible: number;
  neverReviewed: number;
  progressPercent: number;
  goalMet: boolean;
};
export type DefaultWorkspace = "sessions" | "inbox" | "terms" | "review" | "stats";
export type UserPreferences = {
  defaultWorkspace: DefaultWorkspace;
  reviewDailyGoal: number;
  reviewIntervalDays: number;
};

export type SessionTermEntry = {
  id: string;
  surfaceForm: string | null;
  meaningInContext: string | null;
  recognition: Recognition;
  note: string | null;
  createdAt: string;
  /** Optional because older cached session term payloads predate frame linking. */
  frameId?: string | null;
  term: Pick<Term, "id" | "canonicalForm" | "normalizedForm" | "partOfSpeech">;
  /** Paragraph this encounter is anchored to, when the capture has a Thread. */
  threadItem?: ThreadItemSummary | null;
  capture: TimelineEncounterCapture;
};

export type SessionTermCounts = {
  termCount: number;
  encounterCount: number;
  captureCount: number;
};

export type SessionTermPage = {
  entries: SessionTermEntry[];
  /** Optional because older cached session term payloads predate frame carousels. */
  framesByCapture?: Record<string, CaptureFrame[]>;
  /** Null after the first page; counts describe the filtered list. */
  counts: SessionTermCounts | null;
  nextCursor: string | null;
};

export type SessionReadingPosition = {
  encounterId: string;
  updatedAt: string;
};

export type SessionTermPositionResponse = {
  position: SessionReadingPosition | null;
};

export type SessionTermSort = "recent" | "alpha";

export type SessionTermSortResponse = {
  sort: SessionTermSort;
};

export type SearchHit = {
  id: string;
  surfaceForm: string | null;
  meaningInContext: string | null;
  recognition: Recognition | null;
  note: string | null;
  createdAt: string;
  /** Frame resolved for this encounter on a merged image capture. */
  frameId?: string | null;
  term: Pick<Term, "id" | "canonicalForm" | "normalizedForm" | "partOfSpeech">;
  /** Paragraph this encounter is anchored to, when the capture has a Thread. */
  threadItem?: ThreadItemSummary | null;
  capture: {
    id: string;
    status: CaptureStatus;
    kind: CaptureKind;
    textContent: string | null;
    contextText: string | null;
    translation: string | null;
    personalNote: string | null;
    sourceTitle: string | null;
    encounteredAt: string | null;
    uploadedAt: string;
  };
};

export type Encounter = {
  id: string;
  captureId: string;
  /** Set when the encounter came from one frame of a merged capture. */
  captureMediaId?: string | null;
  /** Set when the encounter is anchored to one paragraph of a Thread. */
  threadItemId?: string | null;
  termId: string;
  surfaceForm: string | null;
  meaningInContext: string | null;
  recognition: Recognition | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  term: Term;
};

export type CaptureFrame = {
  id: string;
  isPrimary: boolean;
  sourceCaptureId: string;
  imageUrl: string | null;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  subtitleStartMs: number | null;
  subtitleEndMs: number | null;
  contextText: string | null;
  sourceUrl: string | null;
};

type CaptureBase = {
  id: string;
  status: CaptureStatus;
  kind: CaptureKind;
  /** False when the capture has been cleared and has no image or text content. Older cached payloads may omit it. */
  hasContent?: boolean;
  originalFilename: string | null;
  subtitleStartMs: number | null;
  subtitleEndMs: number | null;
  contextText: string | null;
  contextSource: CaptureContextSource | null;
  /** On-demand still frame state. Only set on `moment` captures. */
  frameStatus?: CaptureFrameStatus | null;
  frameRequestedAt?: string | null;
  frameAttemptedAt?: string | null;
  frameError?: string | null;
  ocrStatus: CaptureOcrStatus;
  ocrText: string | null;
  ocrConfidence: number | null;
  ocrWeakWords: number | null;
  translation: string | null;
  personalNote: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: string | null;
  uploadedAt: string;
  curatedAt: string | null;
  updatedAt: string;
  encounters?: Encounter[];
  /** Ordered paragraphs when the capture has a Thread. Present on detail responses. */
  threadItems?: CaptureThreadItem[];
  /** Number of frames folded into this capture. Older cached payloads may omit it. */
  frameCount?: number;
  /** Present when this capture comes from a video import cue. */
  videoImportId?: string | null;
  /** Position of this capture's cue inside its video import. */
  videoCuePosition?: number | null;
  /** False when the source video disallows embedding; older cached payloads may omit it. */
  playableInEmbed?: boolean | null;
  /** Present on capture detail responses. */
  frames?: CaptureFrame[];
  captureSessionId: string | null;
  sessionName: string | null;
  sourceOverrides: {
    sourceType: string | null;
    sourceTitle: string | null;
    sourceDetail: string | null;
    sourceUrl: string | null;
    encounteredAt: string | null;
  };
};

/** One selectable text run on a rendered PDF page, in page fractions (0–1). */
export type PdfTextSpan = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
};

export type ImageCapture = CaptureBase & {
  kind: "image";
  textContent: null;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  imageUrl: string | null;
  /** PDF page metadata; null or absent unless this image is a rendered PDF page. */
  pdfPageNumber?: number | null;
  pdfPageCount?: number | null;
  pdfDocumentName?: string | null;
  pdfPageText?: string | null;
  pdfTextSpans?: PdfTextSpan[] | null;
};

export type TextCapture = CaptureBase & {
  kind: "text";
  /** Null when the saved passage has been cleared and awaits refilling. */
  textContent: string | null;
  mimeType: null;
  byteSize: null;
  width: null;
  height: null;
  imageUrl: null;
};

/** A timestamp-only YouTube capture that has not been turned into an image yet. */
export type MomentCapture = CaptureBase & {
  kind: "moment";
  textContent: null;
  mimeType: null;
  byteSize: null;
  width: null;
  height: null;
  imageUrl: null;
};

export type Capture = ImageCapture | TextCapture | MomentCapture;

export type ExploreCapture = Capture & {
  encounters: Array<Encounter & { term: Term }>;
};

export type CaptureSession = {
  id: string;
  name: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: string | null;
  pinnedAt: string | null;
  createdAt: string;
  updatedAt: string;
  captureCount?: number;
  inboxCount?: number;
  inProgressCount?: number;
  curatedCount?: number;
  archivedCount?: number;
};

export type SubtitleImportStatus = "queued" | "processing" | "completed" | "failed" | "canceled";

export type SubtitleImport = {
  id: string;
  captureSessionId: string | null;
  uploadBatchId: string;
  originalFilename: string;
  status: SubtitleImportStatus;
  totalCues: number;
  importedCues: number;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  sessionName: string | null;
};

export type VideoImportStatus = "queued" | "preparing" | "processing" | "completed" | "failed" | "canceled";

export type VideoCueStatus = "pending" | "processing" | "completed" | "failed" | "skipped";

export type RemoteCue = {
  id: string;
  position: number;
  startMs: number;
  endMs: number;
  sampleTimeMs: number;
  text: string;
  status: VideoCueStatus;
  errorMessage: string | null;
};

export type RemoteCuePage = {
  cues: RemoteCue[];
  nextPosition: number | null;
};

export type RemoteFrameResult = {
  status: "recorded" | "duplicate";
  import: VideoImport;
};

export type VideoSubtitleTrack = {
  index: number;
  codec: string;
  language: string | null;
  title: string | null;
  textBased: boolean;
  forced: boolean;
  default: boolean;
};

export type VideoFile = {
  filename: string;
  sizeBytes: number;
  modifiedAt: string;
  inUse: boolean;
};

export type VideoProbe = {
  filename: string;
  durationMs: number;
  width: number;
  height: number;
  videoCodec: string;
  pixFmt: string | null;
  colorTransfer: string | null;
  colorPrimaries: string | null;
  isHdr: boolean;
  hasAudio: boolean;
  subtitleTracks: VideoSubtitleTrack[];
};

export type YouTubeCaptionOrigin = "manual" | "auto";

export type YouTubeCaptionTrack = {
  language: string;
  name: string | null;
  origin: YouTubeCaptionOrigin;
  formats: string[];
};

export type YouTubeCookieStatus = {
  configured: boolean;
  writable: boolean;
  updatedAt: string | null;
  sizeBytes: number | null;
};

export type YouTubeInspection = {
  video: {
    videoId: string;
    url: string;
    title: string;
    channel: string | null;
    durationMs: number;
    publishedAt: string | null;
    isLive: boolean;
    /** False when the channel owner disallows embedding this video. */
    playableInEmbed: boolean;
  };
  tracks: YouTubeCaptionTrack[];
  selectedTrack: YouTubeCaptionTrack;
  /** Highest quality this server will download, in short-side pixels. */
  maxHeight: number;
  cueCount: number;
  sampleCues: Array<{ position: number; startMs: number; endMs: number; text: string }>;
  soundCueCount: number;
  duplicateCueCount: number;
};

export type VideoImport = {
  id: string;
  captureSessionId: string | null;
  uploadBatchId: string | null;
  sourceKind: "server_inbox" | "device_remote" | "youtube_url";
  sourceFilename: string;
  sourceSizeBytes: number;
  sourceTitle: string | null;
  sourceUrl: string | null;
  sourceVideoId: string | null;
  sourceChannel: string | null;
  sourceDurationMs: number | null;
  playableInEmbed?: boolean | null;
  videoHeight: 480 | 720 | null;
  downloadedAt: string | null;
  subtitleSource: "embedded" | "upload" | "youtube";
  subtitleTrackIndex: number | null;
  subtitleLanguage: string | null;
  subtitleFilename: string | null;
  subtitleOrigin: "manual" | "auto" | null;
  subtitleTranslated: boolean;
  status: VideoImportStatus;
  totalCues: number;
  processedCues: number;
  failedCues: number;
  skippedCues: number;
  offsetMs: number;
  burnSubtitle: boolean;
  captureFrames: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  sourceDeletedAt: string | null;
  runRequestedAt: string | null;
  sessionName: string | null;
};

export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: Array<"video_import">;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type ApiErrorDetail = {
  path?: string;
  message?: string;
};

export type ApiErrorPayload = {
  error?: { code?: string; message?: string; requestId?: string; details?: ApiErrorDetail[] };
};
