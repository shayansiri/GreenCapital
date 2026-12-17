import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export const ROLES = ["user", "admin"] as const;
export const KYC_STATUSES = ["none", "pending", "verified", "rejected"] as const;
export const ORDER_STATUSES = ["pending", "paid", "failed", "refunded", "demo"] as const;
export const PHASES = ["phase1", "phase2", "funded", "demo", "tournament", "target1", "target2"] as const;
export const TARGET_PHASES = ["target1", "target2"] as const;
export const CHALLENGE_PHASES = ["phase1", "phase2", "funded"] as const;
export const ACCOUNT_STATUSES = ["awaiting_credentials", "active", "passed", "failed", "closed"] as const;
export const TICKET_TYPES = ["phase1_passed", "phase2_passed", "withdrawal", "kyc", "general", "target_prize"] as const;
export const TICKET_STATUSES = ["open", "in_review", "approved", "rejected", "closed"] as const;
export const SIDES = ["buy", "sell"] as const;
export const PENDING_TYPES = ["buy_limit", "sell_limit", "buy_stop", "sell_stop"] as const;
export const CLOSE_REASONS = ["manual", "sl", "tp", "breach", "admin", "profit_cap", "floating_risk", "demo_refill", "tournament_end", "target", "expired", "news"] as const;
export const PLAN_KINDS = ["challenge", "target"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export const TRADE_ORDER_STATUSES = ["pending", "filled", "cancelled"] as const;
export const DISCOUNT_KINDS = ["percent", "fixed"] as const;
export const LOGIN_KINDS = ["site", "register", "platform", "logout", "platform_logout"] as const;

export type Role = (typeof ROLES)[number];
export type KycStatus = (typeof KYC_STATUSES)[number];
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type Phase = (typeof PHASES)[number];
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
export type TicketType = (typeof TICKET_TYPES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type CloseReason = (typeof CLOSE_REASONS)[number];
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];
export type LoginKind = (typeof LOGIN_KINDS)[number];

export const users = sqliteTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ROLES }).notNull().default("user"),
  kycStatus: text("kyc_status", { enum: KYC_STATUSES }).notNull().default("none"),
  bannedAt: integer("banned_at", { mode: "timestamp_ms" }),
  banReason: text("ban_reason"),
  referralCode: text("referral_code").unique(),
  referredBy: text("referred_by"),
  referralVoidedAt: integer("referral_voided_at", { mode: "timestamp_ms" }),
  referralVoidReason: text("referral_void_reason"),
  referralPartnerAt: integer("referral_partner_at", { mode: "timestamp_ms" }),
  referralPartnerNote: text("referral_partner_note"),
  createdAt: createdAt(),
}, (t) => [index("users_referred_by_idx").on(t.referredBy)]);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const plans = sqliteTable("plans", {
  id: id(),
  name: text("name").notNull(),
  accountSize: integer("account_size").notNull(),
  priceCents: integer("price_cents").notNull(),
  phase1Target: real("phase1_target").notNull(),
  phase2Target: real("phase2_target").notNull(),
  maxDailyLoss: real("max_daily_loss").notNull(),
  maxTotalLoss: real("max_total_loss").notNull(),
  minTradingDays: integer("min_trading_days").notNull(),
  leverage: text("leverage").notNull(),
  profitSplit: integer("profit_split").notNull(),
  platform: text("platform").notNull().default("گرین تریدر"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  isPopular: integer("is_popular", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  kind: text("kind", { enum: PLAN_KINDS }).notNull().default("challenge"),
  perUserLimit: integer("per_user_limit"),
  profitCapEnabled: integer("profit_cap_enabled", { mode: "boolean" }).notNull().default(true),
  profitCapPct: real("profit_cap_pct").notNull().default(2),
  profitCapPhases: text("profit_cap_phases").notNull().default("phase1,phase2,funded"),
  floatingRiskEnabled: integer("floating_risk_enabled", { mode: "boolean" }).notNull().default(true),
  floatingRiskPct: real("floating_risk_pct").notNull().default(2),
  floatingRiskPhases: text("floating_risk_phases").notNull().default("phase1,phase2,funded"),
  floatingRiskAction: text("floating_risk_action", { enum: ["close", "fail"] }).notNull().default("close"),
  newsPhases: text("news_phases").notNull().default("funded"),
  createdAt: createdAt(),
});

export const newsEvents = sqliteTable(
  "news_events",
  {
    id: id(),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
    currency: text("currency").notNull(),
    title: text("title").notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("news_events_at_idx").on(t.at)],
);

export const discountCodes = sqliteTable("discount_codes", {
  id: id(),
  code: text("code").notNull().unique(),
  kind: text("kind", { enum: DISCOUNT_KINDS }).notNull(),
  value: integer("value").notNull(),
  maxUses: integer("max_uses"),
  usedCount: integer("used_count").notNull().default(0),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  planIds: text("plan_ids"),
  note: text("note"),
  createdBy: text("created_by").references(() => users.id),
  createdAt: createdAt(),
});

export const orders = sqliteTable(
  "orders",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id),
    amountCents: integer("amount_cents").notNull(),
    listPriceCents: integer("list_price_cents"),
    discountCodeId: text("discount_code_id").references(() => discountCodes.id),
    discountCode: text("discount_code"),
    discountCents: integer("discount_cents").notNull().default(0),
    status: text("status", { enum: ORDER_STATUSES }).notNull().default("pending"),
    paymentMethod: text("payment_method").notNull(),
    paymentRef: text("payment_ref"),
    gatewayRef: text("gateway_ref"),
    gatewayAmountRial: integer("gateway_amount_rial"),
    gatewayCard: text("gateway_card"),
    gatewayTracking: text("gateway_tracking"),
    gatewayUrl: text("gateway_url"),
    termsVersion: text("terms_version").notNull(),
    termsAcceptedAt: integer("terms_accepted_at", { mode: "timestamp_ms" }).notNull(),
    termsIp: text("terms_ip"),
    rulesSnapshot: text("rules_snapshot").notNull(),
    paidAt: integer("paid_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("orders_user_idx").on(t.userId), index("orders_gateway_ref_idx").on(t.gatewayRef)],
);

export const tradingAccounts = sqliteTable(
  "trading_accounts",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id),
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id),
    parentId: text("parent_id").references((): AnySQLiteColumn => tradingAccounts.id),
    phase: text("phase", { enum: PHASES }).notNull(),
    status: text("status", { enum: ACCOUNT_STATUSES }).notNull().default("awaiting_credentials"),
    login: text("login"),
    passwordEnc: text("password_enc"),
    server: text("server"),
    platform: text("platform").notNull(),
    startingBalance: integer("starting_balance").notNull(),
    balanceCents: integer("balance_cents"),
    balanceUpdatedAt: integer("balance_updated_at", { mode: "timestamp_ms" }),
    statusNote: text("status_note"),
    equityCents: integer("equity_cents"),
    equityUpdatedAt: integer("equity_updated_at", { mode: "timestamp_ms" }),
    dayStartBalanceCents: integer("day_start_balance_cents"),
    dayKey: text("day_key"),
    profitCapDay: text("profit_cap_day"),
    targetReachedAt: integer("target_reached_at", { mode: "timestamp_ms" }),
    credentialsAssignedAt: integer("credentials_assigned_at", { mode: "timestamp_ms" }),
    passedAt: integer("passed_at", { mode: "timestamp_ms" }),
    failedAt: integer("failed_at", { mode: "timestamp_ms" }),
    maxDrawdownBp: integer("max_drawdown_bp"),
    maxDailyDrawdownBp: integer("max_daily_drawdown_bp"),
    peakEquityCents: integer("peak_equity_cents"),
    maxTrailingDrawdownBp: integer("max_trailing_drawdown_bp"),
    createdAt: createdAt(),
  },
  (t) => [
    index("accounts_user_idx").on(t.userId),
    index("accounts_order_idx").on(t.orderId),
    uniqueIndex("accounts_parent_unique").on(t.parentId),
    uniqueIndex("accounts_login_unique").on(t.login),
  ],
);

export const positions = sqliteTable(
  "positions",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => tradingAccounts.id),
    symbol: text("symbol").notNull(),
    side: text("side", { enum: SIDES }).notNull(),
    volume: real("volume").notNull(),
    openPrice: real("open_price").notNull(),
    openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
    sl: real("sl"),
    tp: real("tp"),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    closePrice: real("close_price"),
    closeTime: integer("close_time", { mode: "timestamp_ms" }),
    closeReason: text("close_reason", { enum: CLOSE_REASONS }),
    profitCents: integer("profit_cents"),
    voidedProfitCents: integer("voided_profit_cents"),
    commissionCents: integer("commission_cents").notNull().default(0),
    commissionPerLot: real("commission_per_lot"),
    trailPips: real("trail_pips"),
    tpLevels: text("tp_levels"),
    worstCents: integer("worst_cents"),
    fromOrderId: text("from_order_id"),
    openIp: text("open_ip"),
    openUserAgent: text("open_user_agent"),
    openDeviceId: text("open_device_id"),
    openFingerprint: text("open_fingerprint"),
    openHardwareId: text("open_hardware_id"),
    closeIp: text("close_ip"),
    closeUserAgent: text("close_user_agent"),
    closeDeviceId: text("close_device_id"),
    closeFingerprint: text("close_fingerprint"),
  },
  (t) => [index("positions_account_status_idx").on(t.accountId, t.status), index("positions_close_time_idx").on(t.closeTime)],
);

export const balanceAdjustments = sqliteTable(
  "balance_adjustments",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => tradingAccounts.id),
    amountCents: integer("amount_cents").notNull(),
    reason: text("reason").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("balance_adjustments_account_idx").on(t.accountId)],
);

export const instrumentSettings = sqliteTable("instrument_settings", {
  symbol: text("symbol").primaryKey(),
  commissionPerLot: real("commission_per_lot"),
  askMarkupPips: real("ask_markup_pips").notNull().default(0),
  updatedBy: text("updated_by").references(() => users.id),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const siteSettings = sqliteTable("site_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedBy: text("updated_by").references(() => users.id),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tradeOrders = sqliteTable(
  "trade_orders",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => tradingAccounts.id),
    symbol: text("symbol").notNull(),
    type: text("type", { enum: PENDING_TYPES }).notNull(),
    volume: real("volume").notNull(),
    price: real("price").notNull(),
    sl: real("sl"),
    tp: real("tp"),
    status: text("status", { enum: TRADE_ORDER_STATUSES }).notNull().default("pending"),
    positionId: text("position_id"),
    cancelReason: text("cancel_reason"),
    placedIp: text("placed_ip"),
    placedUserAgent: text("placed_user_agent"),
    placedDeviceId: text("placed_device_id"),
    placedFingerprint: text("placed_fingerprint"),
    placedHardwareId: text("placed_hardware_id"),
    createdAt: createdAt(),
    doneAt: integer("done_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("trade_orders_account_status_idx").on(t.accountId, t.status)],
);

export const terminalSessions = sqliteTable(
  "terminal_sessions",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => tradingAccounts.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("terminal_sessions_account_idx").on(t.accountId)],
);

export const loginEvents = sqliteTable(
  "login_events",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: LOGIN_KINDS }).notNull(),
    accountId: text("account_id").references(() => tradingAccounts.id, { onDelete: "set null" }),
    ip: text("ip"),
    userAgent: text("user_agent"),
    deviceId: text("device_id"),
    fingerprint: text("fingerprint"),
    hardwareId: text("hardware_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("login_events_user_idx").on(t.userId, t.createdAt),
    index("login_events_ip_idx").on(t.ip),
    index("login_events_device_idx").on(t.deviceId),
    index("login_events_fingerprint_idx").on(t.fingerprint),
    index("login_events_hardware_idx").on(t.hardwareId),
  ],
);

export const passwordResets = sqliteTable(
  "password_resets",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    requestedIp: text("requested_ip"),
    createdBy: text("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("password_resets_user_idx").on(t.userId)],
);

export const tickets = sqliteTable(
  "tickets",
  {
    id: id(),
    number: integer("number").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    accountId: text("account_id").references(() => tradingAccounts.id),
    type: text("type", { enum: TICKET_TYPES }).notNull(),
    subject: text("subject").notNull(),
    status: text("status", { enum: TICKET_STATUSES }).notNull().default("open"),
    amountCents: integer("amount_cents"),
    requestedAmountCents: integer("requested_amount_cents"),
    payoutMethod: text("payout_method"),
    payoutAddress: text("payout_address"),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
    resolvedById: text("resolved_by_id").references(() => users.id),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    createdAt: createdAt(),
  },
  (t) => [
    index("tickets_user_idx").on(t.userId),
    index("tickets_account_idx").on(t.accountId),
    index("tickets_status_idx").on(t.status),
  ],
);

export const ticketMessages = sqliteTable(
  "ticket_messages",
  {
    id: id(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => users.id),
    kind: text("kind", { enum: ["message", "system"] })
      .notNull()
      .default("message"),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ticket_messages_ticket_idx").on(t.ticketId)],
);

export const attachments = sqliteTable(
  "attachments",
  {
    id: id(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    messageId: text("message_id").references(() => ticketMessages.id, { onDelete: "cascade" }),
    uploaderId: text("uploader_id")
      .notNull()
      .references(() => users.id),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("attachments_ticket_idx").on(t.ticketId)],
);

export const CERTIFICATE_KINDS = ["challenge", "payout"] as const;

export const certificates = sqliteTable("certificates", {
  id: id(),
  ticketId: text("ticket_id")
    .notNull()
    .unique()
    .references(() => tickets.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  accountId: text("account_id").references(() => tradingAccounts.id),
  kind: text("kind", { enum: CERTIFICATE_KINDS }).notNull(),
  holderName: text("holder_name").notNull(),
  issuedOn: text("issued_on").notNull(),
  amountCents: integer("amount_cents"),
  accountSize: integer("account_size"),
  number: text("number").notNull().unique(),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").references(() => users.id),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  createdAt: createdAt(),
});

export const FRAUD_KINDS = [
  "shared_device",
  "shared_fingerprint",
  "shared_hardware",
  "shared_ip",
  "shared_phone",
  "shared_card",
  "shared_payout",
  "hedging",
  "account_passing",
  "profit_concentration",
  "short_trades",
  "bot",
] as const;
export const FRAUD_SEVERITIES = ["low", "medium", "high"] as const;
export const FRAUD_STATUSES = ["new", "confirmed", "dismissed"] as const;

export const fraudAlerts = sqliteTable(
  "fraud_alerts",
  {
    id: id(),
    kind: text("kind", { enum: FRAUD_KINDS }).notNull(),
    severity: text("severity", { enum: FRAUD_SEVERITIES }).notNull(),
    key: text("key").notNull().unique(),
    title: text("title").notNull(),
    evidence: text("evidence").notNull().default("{}"),
    accountIds: text("account_ids").notNull().default("[]"),
    status: text("status", { enum: FRAUD_STATUSES }).notNull().default("new"),
    note: text("note"),
    reviewedBy: text("reviewed_by").references(() => users.id),
    reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
    firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("fraud_alerts_status_idx").on(t.status)],
);

export const fraudAlertUsers = sqliteTable(
  "fraud_alert_users",
  {
    alertId: text("alert_id")
      .notNull()
      .references(() => fraudAlerts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("fraud_alert_users_pk").on(t.alertId, t.userId), index("fraud_alert_users_user_idx").on(t.userId)],
);

export const deviceProfiles = sqliteTable(
  "device_profiles",
  {
    fingerprint: text("fingerprint").primaryKey(),
    hardwareId: text("hardware_id"),
    profile: text("profile").notNull(),
    webdriver: integer("webdriver", { mode: "boolean" }).notNull().default(false),
    lastIp: text("last_ip"),
    reports: integer("reports").notNull().default(1),
    firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("device_profiles_hardware_idx").on(t.hardwareId)],
);

export const MEDIA_KINDS = ["image", "video"] as const;
export const ANNOUNCEMENT_AUDIENCES = ["everyone", "users"] as const;
export const ANNOUNCEMENT_PLACEMENTS = ["site", "app", "both"] as const;

export const media = sqliteTable("media", {
  id: id(),
  kind: text("kind", { enum: MEDIA_KINDS }).notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  name: text("name").notNull(),
  storageKey: text("storage_key").notNull(),
  uploadedBy: text("uploaded_by").references(() => users.id),
  createdAt: createdAt(),
});

export const BLOG_STATUSES = ["draft", "published"] as const;
export type BlogStatus = (typeof BLOG_STATUSES)[number];

export const blogPosts = sqliteTable(
  "blog_posts",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    body: text("body").notNull().default(""),
    coverMediaId: text("cover_media_id").references(() => media.id),
    coverAlt: text("cover_alt").notNull().default(""),
    category: text("category").notNull().default(""),
    tags: text("tags").notNull().default(""),
    focusKeyword: text("focus_keyword").notNull().default(""),
    seoTitle: text("seo_title").notNull().default(""),
    metaDescription: text("meta_description").notNull().default(""),
    status: text("status", { enum: BLOG_STATUSES }).notNull().default("draft"),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    authorId: text("author_id").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("blog_posts_status_published_idx").on(t.status, t.publishedAt)],
);

export const announcements = sqliteTable(
  "announcements",
  {
    id: id(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    mediaId: text("media_id").references(() => media.id, { onDelete: "set null" }),
    buttonLabel: text("button_label"),
    buttonUrl: text("button_url"),
    audience: text("audience", { enum: ANNOUNCEMENT_AUDIENCES }).notNull().default("everyone"),
    placement: text("placement", { enum: ANNOUNCEMENT_PLACEMENTS }).notNull().default("both"),
    startsAt: text("starts_at"),
    endsAt: text("ends_at"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    version: integer("version").notNull().default(1),
    views: integer("views").notNull().default(0),
    createdBy: text("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("announcements_active_idx").on(t.isActive)],
);

export const ruleSets = sqliteTable(
  "rule_sets",
  {
    id: id(),
    version: text("version").notNull().unique(),
    items: text("items").notNull(),
    createdBy: text("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("rule_sets_created_idx").on(t.createdAt)],
);

export const clusterLeases = sqliteTable("cluster_leases", {
  name: text("name").primaryKey(),
  nodeId: text("node_id").notNull(),
  nodeUrl: text("node_url").notNull(),
  term: integer("term").notNull(),
  expiresAt: integer("expires_at").notNull(),
  acquiredAt: integer("acquired_at").notNull(),
});

export const TOURNAMENT_STATUSES = ["draft", "open", "finalized", "published", "cancelled"] as const;
export const ENTRY_STATUSES = ["pending", "active", "disqualified"] as const;
export const PRIZE_PAYOUT_STATUSES = ["none", "pending", "paid"] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];
export type EntryStatus = (typeof ENTRY_STATUSES)[number];
export type PrizePayoutStatus = (typeof PRIZE_PAYOUT_STATUSES)[number];

export const tournaments = sqliteTable(
  "tournaments",
  {
    id: id(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status", { enum: TOURNAMENT_STATUSES }).notNull().default("draft"),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
    registrationEndsAt: integer("registration_ends_at", { mode: "timestamp_ms" }),
    startingBalance: integer("starting_balance").notNull(),
    leverage: text("leverage").notNull(),
    entryFeeCents: integer("entry_fee_cents").notNull().default(0),
    maxEntries: integer("max_entries"),
    jackpotBaseCents: integer("jackpot_base_cents").notNull().default(0),
    secondaryBaseCents: integer("secondary_base_cents").notNull().default(0),
    jackpotCarryCents: integer("jackpot_carry_cents").notNull().default(0),
    secondaryCarryCents: integer("secondary_carry_cents").notNull().default(0),
    jackpotFeePct: real("jackpot_fee_pct").notNull().default(0),
    secondaryFeePct: real("secondary_fee_pct").notNull().default(0),
    rules: text("rules").notNull(),
    results: text("results"),
    carriedFromId: text("carried_from_id"),
    createdBy: text("created_by").references(() => users.id),
    finalizedAt: integer("finalized_at", { mode: "timestamp_ms" }),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    createdAt: createdAt(),
  },
  (t) => [index("tournaments_status_idx").on(t.status)],
);

export const tournamentEntries = sqliteTable(
  "tournament_entries",
  {
    id: id(),
    tournamentId: text("tournament_id")
      .notNull()
      .references(() => tournaments.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    orderId: text("order_id")
      .notNull()
      .unique()
      .references(() => orders.id),
    accountId: text("account_id").references(() => tradingAccounts.id),
    bonusOrderId: text("bonus_order_id").references(() => orders.id),
    retriesUsed: integer("retries_used").notNull().default(0),
    status: text("status", { enum: ENTRY_STATUSES }).notNull().default("pending"),
    disqualifiedReason: text("disqualified_reason"),
    disqualifiedBy: text("disqualified_by").references(() => users.id),
    rank: integer("rank"),
    prizeCents: integer("prize_cents"),
    perk: text("perk"),
    payoutStatus: text("payout_status", { enum: PRIZE_PAYOUT_STATUSES }).notNull().default("none"),
    payoutMethod: text("payout_method"),
    payoutAddress: text("payout_address"),
    payoutRef: text("payout_ref"),
    paidAt: integer("paid_at", { mode: "timestamp_ms" }),
    certificateName: text("certificate_name"),
    certificateIssuedOn: text("certificate_issued_on"),
    certificateNumber: text("certificate_number"),
    certificatePublic: integer("certificate_public", { mode: "boolean" }).notNull().default(false),
    certificateVersion: integer("certificate_version").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("tournament_entries_tournament_idx").on(t.tournamentId, t.status),
    index("tournament_entries_user_idx").on(t.userId),
    uniqueIndex("tournament_entries_account_unique").on(t.accountId),
    uniqueIndex("tournament_entries_certificate_unique").on(t.certificateNumber),
  ],
);

export const activity = sqliteTable(
  "activity",
  {
    id: id(),
    actorId: text("actor_id").references(() => users.id),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    summary: text("summary").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("activity_created_idx").on(t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Plan = typeof plans.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type TradingAccount = typeof tradingAccounts.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
export type TicketMessage = typeof ticketMessages.$inferSelect;
export type Attachment = typeof attachments.$inferSelect;
export type Position = typeof positions.$inferSelect;
export type TradeOrder = typeof tradeOrders.$inferSelect;
export type InstrumentSetting = typeof instrumentSettings.$inferSelect;
export const REFERRAL_REWARD_KINDS = ["threshold", "monthly"] as const;
export const referralRewards = sqliteTable(
  "referral_rewards",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    kind: text("kind", { enum: REFERRAL_REWARD_KINDS }).notNull(),
    period: text("period").notNull(),
    rank: integer("rank"),
    invites: integer("invites").notNull(),
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id),
    orderId: text("order_id").references(() => orders.id),
    createdBy: text("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("referral_rewards_once").on(t.kind, t.period, t.userId), uniqueIndex("referral_rewards_rank").on(t.kind, t.period, t.rank), index("referral_rewards_user_idx").on(t.userId)],
);

export type ReferralReward = typeof referralRewards.$inferSelect;
export type DiscountCode = typeof discountCodes.$inferSelect;
export type BalanceAdjustment = typeof balanceAdjustments.$inferSelect;
export type LoginEvent = typeof loginEvents.$inferSelect;
export type Announcement = typeof announcements.$inferSelect;
export type Media = typeof media.$inferSelect;
export type Certificate = typeof certificates.$inferSelect;
export type FraudAlert = typeof fraudAlerts.$inferSelect;
export type DeviceProfileRow = typeof deviceProfiles.$inferSelect;
export type Tournament = typeof tournaments.$inferSelect;
export type TournamentEntry = typeof tournamentEntries.$inferSelect;
export type FraudKind = (typeof FRAUD_KINDS)[number];
export type FraudSeverity = (typeof FRAUD_SEVERITIES)[number];
export type FraudStatus = (typeof FRAUD_STATUSES)[number];


export const varizaLinks = sqliteTable("variza_links", {
  orderId: text("order_id").primaryKey().references(() => orders.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["creating", "open", "creation_unknown", "failed", "paid"] }).notNull(),
  amountToman: integer("amount_toman").notNull(),
  returnUrl: text("return_url").notNull(),
  title: text("title").notNull(),
  expiresIn: text("expires_in").notNull(),
  request: text("request").notNull(),
  slug: text("slug").unique(),
  payUrl: text("pay_url"),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  reason: text("reason"),
  paidAmount: integer("paid_amount"),
  attemptCode: text("attempt_code"),
  paidAt: integer("paid_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

export const varizaDeliveries = sqliteTable("variza_deliveries", {
  id: text("id").primaryKey(),
  event: text("event"),
  slug: text("slug"),
  body: text("body").notNull(),
  status: text("status", { enum: ["pending", "processing", "processed", "ignored", "failed"] }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  reason: text("reason"),
  orderId: text("order_id"),
  createdAt: createdAt(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
