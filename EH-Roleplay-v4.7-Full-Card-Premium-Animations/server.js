require("dotenv").config();

(async function startApplication() {
const express = require("express");
const session = require("express-session");
const cookieParser = require("cookie-parser");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { MongoClient, Binary } = require("mongodb");
const ehGameApi = require("./eh-game-api");
const { PREMIUM_FRAMES, premiumCodeHash } = require("./premium-utils");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const MEMBER_SESSION_MS = 365 * 24 * 60 * 60 * 1000;
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;
const ROOT = __dirname;
// Railway mounts persistent volumes at RAILWAY_VOLUME_MOUNT_PATH. Keep SQLite,
// session storage and user uploads on that volume when no explicit path is set.
const RAILWAY_VOLUME_DIR = String(process.env.RAILWAY_VOLUME_MOUNT_PATH || "").trim();
const DATA_DIR = RAILWAY_VOLUME_DIR
  ? path.resolve(path.isAbsolute(String(process.env.DATA_DIR || "")) ? process.env.DATA_DIR : RAILWAY_VOLUME_DIR)
  : path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const DEFAULT_UPLOAD_DIR = RAILWAY_VOLUME_DIR ? path.join(DATA_DIR, "uploads") : path.join(ROOT, "uploads");
const UPLOAD_DIR = RAILWAY_VOLUME_DIR
  ? path.resolve(path.isAbsolute(String(process.env.UPLOAD_DIR || "")) ? process.env.UPLOAD_DIR : DEFAULT_UPLOAD_DIR)
  : path.resolve(process.env.UPLOAD_DIR || DEFAULT_UPLOAD_DIR);
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
console.info(`[storage] data=${DATA_DIR} uploads=${UPLOAD_DIR} railwayVolume=${Boolean(RAILWAY_VOLUME_DIR)}`);

// MongoDB-backed durable snapshots for the existing SQLite application.
// The app continues using SQLite locally, while the database file and uploads
// are restored from and periodically backed up to MongoDB Atlas.
const mongoUri = process.env.MONGODB_URI;
let mongoClient = null;
let mongoDb = null;
let snapshotBusy = Promise.resolve();
const sqliteFile = path.join(DATA_DIR, "eh-roleplay.sqlite");
if (mongoUri) {
  mongoClient = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 15000 });
  await mongoClient.connect();
  mongoDb = mongoClient.db(process.env.MONGODB_DATABASE || "ehroleplay");
  const saved = await mongoDb.collection("app_state").findOne({ _id: "sqlite-database" });
  if (saved && saved.data && saved.data.buffer && !fs.existsSync(sqliteFile)) {
    fs.writeFileSync(sqliteFile, Buffer.from(saved.data.buffer));
    console.log("Datenbank-Snapshot aus MongoDB wiederhergestellt (lokale Datenbank fehlte).");
  } else if (saved && fs.existsSync(sqliteFile)) {
    console.log("Persistente lokale Datenbank gefunden; MongoDB-Snapshot wird nicht darübergeschrieben.");
  }
  const storedUploads = await mongoDb.collection("uploads").find({}).toArray();
  for (const item of storedUploads) {
    if (item.filename && /^[a-zA-Z0-9._-]+$/.test(item.filename) && item.data) {
      const destination = path.join(UPLOAD_DIR, item.filename);
      if (!fs.existsSync(destination)) fs.writeFileSync(destination, Buffer.from(item.data.buffer || item.data));
    }
  }
  console.log("MongoDB Atlas verbunden; Daten-Snapshots aktiviert.");
}

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  console.warn("WARNUNG: SESSION_SECRET fehlt oder ist zu kurz. Für Produktion einen zufälligen Wert mit mindestens 32 Zeichen setzen.");
}

const db = new Database(sqliteFile);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS servers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 description TEXT NOT NULL,
 server_code TEXT NOT NULL,
 logo_path TEXT,
 banner_path TEXT,
 discord_url TEXT,
 rp_tag TEXT NOT NULL DEFAULT '' CHECK(rp_tag IN ('','Hardcore RP','Midcore RP','Lowcore RP')),
 communication_tag TEXT NOT NULL DEFAULT '' CHECK(communication_tag IN ('','VC Only','VC/Chat','Chat only')),
 extra_tag TEXT CHECK(extra_tag IN ('Race Server','Minigame','Money Farm','Andere')),
 custom_tags TEXT NOT NULL DEFAULT '[]',
 verified INTEGER NOT NULL DEFAULT 0,
 quality_checked INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','hidden')),
 votes INTEGER NOT NULL DEFAULT 0,
 views INTEGER NOT NULL DEFAULT 0,
 discord_clicks INTEGER NOT NULL DEFAULT 0,
 game_clicks INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL,
 email TEXT,
 email_verified_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS device_registrations (
 device_hash TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS votes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
 voter_hash TEXT NOT NULL,
 voted_at INTEGER NOT NULL,
 UNIQUE(server_id, voter_hash)
);
CREATE INDEX IF NOT EXISTS idx_servers_status_votes ON servers(status, votes DESC);
CREATE INDEX IF NOT EXISTS idx_votes_time ON votes(voted_at);
CREATE TABLE IF NOT EXISTS server_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, comment TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_comments_server ON server_comments(server_id, created_at DESC);
CREATE TABLE IF NOT EXISTS admin_users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'admin',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS admin_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT NOT NULL,
 action TEXT NOT NULL,
 server_id INTEGER,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS partnerships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  image_url TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
// 4.2: retired social counters and monthly awards; Premium cosmetics replace them.
// Remove their legacy tables so the obsolete features cannot reappear in the UI or API.
db.exec("DROP TABLE IF EXISTS server_likes; DROP TABLE IF EXISTS server_ratings; DROP TABLE IF EXISTS monthly_server_awards;");
db.exec(`
CREATE TABLE IF NOT EXISTS premium_codes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 code_hash TEXT NOT NULL UNIQUE,
 code_suffix TEXT NOT NULL,
 duration_days INTEGER NOT NULL DEFAULT 30 CHECK(duration_days IN (30,90,365,0)),
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 redeemed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
 redeemed_server_id INTEGER REFERENCES servers(id) ON DELETE SET NULL,
 redeemed_at TEXT,
 revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_premium_codes_redeemed ON premium_codes(redeemed_at, revoked_at);
CREATE TABLE IF NOT EXISTS premium_code_discord_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, code_id INTEGER, code_suffix TEXT NOT NULL DEFAULT '',
 actor_id TEXT NOT NULL, actor_tag TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_premium_code_discord_audit_created ON premium_code_discord_audit(created_at);
CREATE TABLE IF NOT EXISTS server_premium (
 server_id INTEGER PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
 starts_at INTEGER NOT NULL,
 expires_at INTEGER,
 frame_key TEXT NOT NULL DEFAULT 'aurora',
 premium_code_id INTEGER REFERENCES premium_codes(id) ON DELETE SET NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_server_premium_expiry ON server_premium(expires_at);
CREATE TABLE IF NOT EXISTS premium_discord_guild_roles (
 guild_id TEXT PRIMARY KEY,
 role_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS premium_discord_role_assignments (
 guild_id TEXT NOT NULL,
 user_discord_id TEXT NOT NULL,
 server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
 assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 removed_at TEXT,
 last_error TEXT,
 PRIMARY KEY(guild_id,user_discord_id,server_id)
);
CREATE INDEX IF NOT EXISTS idx_premium_discord_role_assignments_active
 ON premium_discord_role_assignments(guild_id,removed_at);
`);
// v4.4: keep old duration_days for backward compatibility, but use exact seconds for all new code.
const premiumCodeColumns = db.prepare("PRAGMA table_info(premium_codes)").all().map(column => column.name);
if (!premiumCodeColumns.includes('duration_seconds')) {
  db.exec("ALTER TABLE premium_codes ADD COLUMN duration_seconds INTEGER NOT NULL DEFAULT -1");
}
db.exec("UPDATE premium_codes SET duration_seconds=CASE WHEN duration_days=0 THEN 0 ELSE duration_days*86400 END WHERE duration_seconds<0 OR duration_seconds IS NULL");
// Email-account migration: existing users are preserved and can add/verify an email later.
const userColumns = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
if (!userColumns.includes("email")) db.exec("ALTER TABLE users ADD COLUMN email TEXT");
if (!userColumns.includes("email_verified_at")) db.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT");
if (!userColumns.includes("role")) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
if (!userColumns.includes("banned_until")) db.exec("ALTER TABLE users ADD COLUMN banned_until INTEGER");
if (!userColumns.includes("ban_reason")) db.exec("ALTER TABLE users ADD COLUMN ban_reason TEXT");
if (!userColumns.includes("ban_admin")) db.exec("ALTER TABLE users ADD COLUMN ban_admin TEXT");
if (!userColumns.includes("ban_created_at")) db.exec("ALTER TABLE users ADD COLUMN ban_created_at TEXT");
if (!userColumns.includes("discord_id")) db.exec("ALTER TABLE users ADD COLUMN discord_id TEXT");
if (!userColumns.includes("discord_username")) db.exec("ALTER TABLE users ADD COLUMN discord_username TEXT");
if (!userColumns.includes("discord_global_name")) db.exec("ALTER TABLE users ADD COLUMN discord_global_name TEXT");
if (!userColumns.includes("discord_avatar")) db.exec("ALTER TABLE users ADD COLUMN discord_avatar TEXT");
if (!userColumns.includes("auth_provider")) db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'legacy'");
if (!userColumns.includes("support_guild_join_status")) db.exec("ALTER TABLE users ADD COLUMN support_guild_join_status TEXT NOT NULL DEFAULT 'pending'");
if (!userColumns.includes("support_guild_joined_at")) db.exec("ALTER TABLE users ADD COLUMN support_guild_joined_at TEXT");
if (!userColumns.includes("support_guild_join_attempted_at")) db.exec("ALTER TABLE users ADD COLUMN support_guild_join_attempted_at INTEGER");
if (!userColumns.includes("upvote_reminders")) db.exec("ALTER TABLE users ADD COLUMN upvote_reminders INTEGER NOT NULL DEFAULT 0");
if (!userColumns.includes("upvote_reminder_sent_vote_id")) db.exec("ALTER TABLE users ADD COLUMN upvote_reminder_sent_vote_id INTEGER NOT NULL DEFAULT 0");
if (!userColumns.includes("upvote_reminder_last_attempt_at")) db.exec("ALTER TABLE users ADD COLUMN upvote_reminder_last_attempt_at INTEGER");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_discord_id_unique ON users(discord_id) WHERE discord_id IS NOT NULL");
db.exec(`CREATE TABLE IF NOT EXISTS moderation_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', admin_username TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
db.exec(`
CREATE TABLE IF NOT EXISTS support_tickets (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 guild_id TEXT NOT NULL,
 channel_id TEXT UNIQUE,
 user_id TEXT NOT NULL,
 username TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'creating' CHECK(status IN ('creating','open','closed','failed')),
 claimed_by TEXT,
 claimed_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 closed_at TEXT,
 closed_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(guild_id, user_id, status);
CREATE TABLE IF NOT EXISTS support_bot_config (
 guild_id TEXT PRIMARY KEY,
 log_channel_id TEXT NOT NULL,
 status_panel_channel_id TEXT,
 status_panel_message_id TEXT,
 updated_by TEXT,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS server_discord_integrations (
 server_id INTEGER PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
 guild_id TEXT NOT NULL UNIQUE,
 guild_name TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','connected','disconnected')),
 created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
 pending_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 connected_at TEXT,
 last_verified_at TEXT,
 last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_server_discord_integrations_status ON server_discord_integrations(status,guild_id);
CREATE TABLE IF NOT EXISTS bot_guild_welcomes (
 guild_id TEXT PRIMARY KEY,
 channel_id TEXT,
 message_id TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS support_ticket_transcripts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 ticket_id INTEGER NOT NULL UNIQUE REFERENCES support_tickets(id) ON DELETE CASCADE,
 guild_id TEXT NOT NULL,
 channel_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 transcript_text TEXT NOT NULL,
 message_count INTEGER NOT NULL DEFAULT 0,
 filename TEXT NOT NULL,
 dm_sent INTEGER NOT NULL DEFAULT 0,
 dm_error TEXT,
 log_message_id TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_support_ticket_transcripts_created ON support_ticket_transcripts(created_at DESC);
CREATE TABLE IF NOT EXISTS support_profile_access_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
 guild_id TEXT NOT NULL,
 channel_id TEXT NOT NULL,
 owner_discord_id TEXT NOT NULL,
 staff_discord_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','denied','expired','revoked')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at TEXT NOT NULL,
 responded_at TEXT,
 view_count INTEGER NOT NULL DEFAULT 0,
 last_viewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_support_profile_access_ticket ON support_profile_access_requests(ticket_id, status, created_at DESC);
CREATE TABLE IF NOT EXISTS support_impersonation_links (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 request_id INTEGER NOT NULL REFERENCES support_profile_access_requests(id) ON DELETE CASCADE,
 ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
 staff_discord_id TEXT NOT NULL,
 target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at TEXT NOT NULL,
 used_at TEXT,
 revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_support_impersonation_links_request ON support_impersonation_links(request_id, staff_discord_id, expires_at);
CREATE TABLE IF NOT EXISTS support_impersonation_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 ticket_id INTEGER NOT NULL,
 request_id INTEGER NOT NULL,
 staff_discord_id TEXT NOT NULL,
 target_user_id INTEGER NOT NULL,
 action TEXT NOT NULL,
 details TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_support_impersonation_audit_created ON support_impersonation_audit(created_at DESC);
`);
const supportConfigColumns = db.prepare("PRAGMA table_info(support_bot_config)").all().map(c => c.name);
if (!supportConfigColumns.includes("status_panel_channel_id")) db.exec("ALTER TABLE support_bot_config ADD COLUMN status_panel_channel_id TEXT");
if (!supportConfigColumns.includes("status_panel_message_id")) db.exec("ALTER TABLE support_bot_config ADD COLUMN status_panel_message_id TEXT");
const profileAccessColumns = db.prepare("PRAGMA table_info(support_profile_access_requests)").all().map(c => c.name);
if (!profileAccessColumns.includes("view_count")) db.exec("ALTER TABLE support_profile_access_requests ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0");
if (!profileAccessColumns.includes("last_viewed_at")) db.exec("ALTER TABLE support_profile_access_requests ADD COLUMN last_viewed_at TEXT");
const ticketColumns = db.prepare("PRAGMA table_info(support_tickets)").all().map(c => c.name);
if (!ticketColumns.includes("claimed_by")) db.exec("ALTER TABLE support_tickets ADD COLUMN claimed_by TEXT");
if (!ticketColumns.includes("claimed_at")) db.exec("ALTER TABLE support_tickets ADD COLUMN claimed_at TEXT");
// Server-side permissions for dashboard accounts. Existing accounts are preserved.
db.exec(`
CREATE TABLE IF NOT EXISTS admin_role_permissions (
 role TEXT NOT NULL, permission TEXT NOT NULL, allowed INTEGER NOT NULL DEFAULT 0,
 updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(role, permission)
);
CREATE TABLE IF NOT EXISTS admin_team_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor_username TEXT NOT NULL, action TEXT NOT NULL,
 target_username TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
const ADMIN_PERMISSIONS = ["delete_comments","review_requests","view_users","manage_users","manage_servers","change_roles","view_logs","manage_team"];
const ADMIN_ROLES = ["Moderator","Supporter","Admin","Developer"];
const permissionDefaults = {
  Moderator: ["delete_comments","review_requests"],
  Supporter: [],
  Admin: ["delete_comments","review_requests","view_users","manage_users","manage_servers","change_roles","view_logs"],
  Developer: ADMIN_PERMISSIONS
};
const saveDefaultPermission = db.prepare("INSERT OR IGNORE INTO admin_role_permissions(role,permission,allowed,updated_by) VALUES(?,?,?, 'system-default')");
for (const role of ADMIN_ROLES) for (const permission of ADMIN_PERMISSIONS) saveDefaultPermission.run(role,permission,permissionDefaults[role].includes(permission)?1:0);
db.prepare('DELETE FROM admin_role_permissions WHERE permission=?').run('manage_premium');

db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(email COLLATE NOCASE) WHERE email IS NOT NULL;
CREATE TABLE IF NOT EXISTS email_actions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, purpose TEXT NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
 email TEXT NOT NULL, code_hash TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', expires_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_actions_lookup ON email_actions(purpose,email,created_at);
CREATE TABLE IF NOT EXISTS pending_registrations (
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL COLLATE NOCASE UNIQUE, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
 password_hash TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
`);
// Add ownership/edit columns safely for both fresh and existing databases.
const serverColumns = db.prepare("PRAGMA table_info(servers)").all().map(c => c.name);
if (!serverColumns.includes('owner_user_id')) db.exec("ALTER TABLE servers ADD COLUMN owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL");
if (!serverColumns.includes('last_user_edit_at')) db.exec("ALTER TABLE servers ADD COLUMN last_user_edit_at INTEGER");
// Migrate older databases so RP and communication tags can be left empty.
const serverCreateSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='servers'").get()?.sql || "";
if (serverCreateSql.includes("rp_tag TEXT NOT NULL CHECK(rp_tag IN ('Hardcore RP'")) {
  db.pragma("foreign_keys = OFF");
  db.exec(`
    CREATE TABLE servers_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL, description TEXT NOT NULL, server_code TEXT NOT NULL,
      logo_path TEXT, banner_path TEXT, discord_url TEXT,
      rp_tag TEXT NOT NULL DEFAULT '' CHECK(rp_tag IN ('','Hardcore RP','Midcore RP','Lowcore RP')),
      communication_tag TEXT NOT NULL DEFAULT '' CHECK(communication_tag IN ('','VC Only','VC/Chat','Chat only')),
      extra_tag TEXT CHECK(extra_tag IN ('Race Server','Minigame','Money Farm','Andere')),
      custom_tags TEXT NOT NULL DEFAULT '[]', verified INTEGER NOT NULL DEFAULT 0,
      quality_checked INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','hidden')),
      votes INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0,
      discord_clicks INTEGER NOT NULL DEFAULT 0, game_clicks INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, last_user_edit_at INTEGER
    );
    INSERT INTO servers_new SELECT id,name,description,server_code,logo_path,banner_path,discord_url,
      rp_tag,communication_tag,extra_tag,custom_tags,verified,quality_checked,status,votes,views,
      discord_clicks,game_clicks,created_at,updated_at,owner_user_id,last_user_edit_at FROM servers;
    DROP TABLE servers;
    ALTER TABLE servers_new RENAME TO servers;
    CREATE INDEX IF NOT EXISTS idx_servers_status_votes ON servers(status, votes DESC);
  `);
  db.pragma("foreign_keys = ON");
}
const migratedServerColumns = db.prepare("PRAGMA table_info(servers)").all().map(c => c.name);
if (!migratedServerColumns.includes("ingame_server_id")) db.exec("ALTER TABLE servers ADD COLUMN ingame_server_id TEXT");
const voteColumns = db.prepare("PRAGMA table_info(votes)").all().map(c => c.name);
if (!voteColumns.includes("voter_user_id")) db.exec("ALTER TABLE votes ADD COLUMN voter_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL");
if (!voteColumns.includes("voter_discord_id")) db.exec("ALTER TABLE votes ADD COLUMN voter_discord_id TEXT");
if (!voteColumns.includes("cooldown_seconds")) db.exec("ALTER TABLE votes ADD COLUMN cooldown_seconds INTEGER NOT NULL DEFAULT 86400");
db.exec("CREATE INDEX IF NOT EXISTS idx_votes_user_time ON votes(voter_user_id,voted_at DESC)");
db.exec("CREATE INDEX IF NOT EXISTS idx_votes_discord_time ON votes(voter_discord_id,voted_at DESC)");

const adminUser = process.env.ADMIN_USERNAME;
const adminPass = process.env.ADMIN_PASSWORD;
// Preserve existing bootstrap access and make the environment owner the protected Developer.
if (adminUser) db.prepare("UPDATE admin_users SET role='Developer' WHERE username=?").run(adminUser);
if (adminUser && adminPass && !db.prepare("SELECT id FROM admin_users WHERE username=?").get(adminUser)) {
  db.prepare("INSERT INTO admin_users(username,password_hash,role) VALUES(?,?,?)")
    .run(adminUser, bcrypt.hashSync(adminPass, 12), "Developer");
  console.log(`Initialer Admin "${adminUser}" angelegt. Passwort nach dem ersten Login ändern (im MVP noch per .env).`);
}

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: false, limit: "50kb" }));
app.use(express.json({ limit: "50kb" }));
// Request diagnostics for Render: log method/path/status/duration, never query strings or secrets.
app.use((req, res, next) => {
  const startedAt = Date.now();
  const safePath = /^\/support\/assist\/[A-Za-z0-9_-]{43}(?:\/redeem)?$/.test(req.path)
    ? req.path.replace(/[A-Za-z0-9_-]{43}/, '[token]')
    : req.path;
  console.info(`[http] -> ${req.method} ${safePath}`);
  res.on("finish", () => {
    console.info(`[http] <- ${req.method} ${safePath} status=${res.statusCode} durationMs=${Date.now() - startedAt}`);
  });
  next();
});
app.use(cookieParser());
app.use(session({
  name: "ehroleplay.sid",
  store: new SQLiteStore({ db: "sessions.sqlite", dir: DATA_DIR }),
  secret: process.env.SESSION_SECRET || crypto.randomBytes(48).toString("hex"),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 30 * 24 * 60 * 60 * 1000 }
}));
app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "1d" }));
app.use(express.static(path.join(ROOT, "public")));
app.get("/health", (_req, res) => {
  try {
    db.prepare("SELECT 1 AS ok").get();
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ status: "online", service: "eh-roleplay", timestamp: new Date().toISOString() });
  } catch (error) {
    return res.status(503).json({ status: "offline", service: "eh-roleplay" });
  }
});

// Persistent browser binding: a random HttpOnly cookie maps to one account.
// This is a browser-level deterrent, not reliable physical-device identification.
const DEVICE_COOKIE = "ehroleplay.device";
function hashDeviceToken(token) { return crypto.createHash("sha256").update(String(token)).digest("hex"); }
app.use((req, res, next) => {
  const token = req.cookies && req.cookies[DEVICE_COOKIE];
  if (req.session.supportImpersonation) {
    const supportMode = req.session.supportImpersonation;
    const activeGrant = db.prepare(`SELECT r.status AS grant_status,r.expires_at,r.staff_discord_id,r.owner_discord_id,
        t.status AS ticket_status,t.claimed_by,t.user_id AS ticket_owner_discord_id,u.discord_id AS target_discord_id
      FROM support_profile_access_requests r
      JOIN support_tickets t ON t.id=r.ticket_id
      JOIN users u ON u.id=?
      WHERE r.id=? AND t.id=?`).get(supportMode.targetUserId, supportMode.requestId, supportMode.ticketId);
    const staffAccount = db.prepare('SELECT discord_id FROM users WHERE id=?').get(supportMode.staffMember?.id);
    const staffSuspended = supportMode.staffMember?.id ? Boolean(activeBan(supportMode.staffMember.id)) : true;
    const timeExpired = Number(supportMode.expiresAt) <= Date.now();
    const permissionRevoked = !activeGrant || !staffAccount || staffAccount.discord_id !== supportMode.staffDiscordId || staffSuspended ||
      req.session.member?.id !== supportMode.targetUserId || activeGrant.grant_status !== 'approved' || Date.parse(activeGrant.expires_at) <= Date.now() ||
      activeGrant.ticket_status !== 'open' || activeGrant.claimed_by !== supportMode.staffDiscordId ||
      activeGrant.staff_discord_id !== supportMode.staffDiscordId ||
      activeGrant.owner_discord_id !== activeGrant.target_discord_id ||
      activeGrant.ticket_owner_discord_id !== activeGrant.target_discord_id;
    if (timeExpired || permissionRevoked) {
      const action = permissionRevoked ? 'revoked' : 'expired';
      db.prepare(`INSERT INTO support_impersonation_audit(ticket_id,request_id,staff_discord_id,target_user_id,action,details)
        VALUES(?,?,?,?,?,?)`)
        .run(supportMode.ticketId, supportMode.requestId, supportMode.staffDiscordId, supportMode.targetUserId, action,
          permissionRevoked ? 'Support-Zustimmung, Claim oder Ticketstatus nicht mehr gültig' : 'Support-Sitzung zeitlich abgelaufen');
      req.session.member = supportMode.staffMember;
      delete req.session.supportImpersonation;
      req.session.cookie.maxAge = MEMBER_SESSION_MS;
      return req.session.save(() => res.redirect('/profile'));
    }
    req.session.cookie.maxAge = Math.max(1000, Number(supportMode.expiresAt) - Date.now());
    res.setHeader('Cache-Control', 'no-store, private');
    return next();
  }
  if (req.session.member) {
    req.session.cookie.maxAge = MEMBER_SESSION_MS;
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      const binding = db.prepare("SELECT user_id FROM device_registrations WHERE device_hash=?").get(hashDeviceToken(token));
      if (binding && binding.user_id === req.session.member.id) {
        res.cookie(DEVICE_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: MEMBER_SESSION_MS, path: "/" });
      }
    }
    return next();
  }
  if (req.session.admin || req.path.startsWith("/admin")) {
    if (req.session.admin) req.session.cookie.maxAge = ADMIN_SESSION_MS;
    return next();
  }
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return next();
  const binding = db.prepare("SELECT users.id, users.username FROM device_registrations JOIN users ON users.id=device_registrations.user_id WHERE device_registrations.device_hash=?").get(hashDeviceToken(token));
  if (binding) {
    req.session.member = { id: binding.id, username: binding.username };
    req.session.cookie.maxAge = MEMBER_SESSION_MS;
    res.cookie(DEVICE_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: MEMBER_SESSION_MS, path: "/" });
  }
  next();
});
// Support sessions imitate the member's website view but remain read-only and time-limited.
app.use((req, res, next) => {
  if (!req.session?.supportImpersonation) return next();
  if (req.method === 'POST' && req.path === '/support/assist/exit') return next();
  const allowedRead = req.method === 'GET' && (
    req.path === '/profile' ||
    /^\/profile\/server\/\d+\/edit$/.test(req.path)
  );
  if (allowedRead) return next();
  return res.status(403).send(renderPage('Support-Modus', `<section class="notice"><h1>Nur Ansicht</h1><p>Diese zeitlich begrenzte Support-Sitzung ist schreibgeschützt. Änderungen und Aktionen sind deaktiviert.</p><form method="post" action="/support/assist/exit"><button class="button">Support-Modus beenden</button></form></section>`, '', req.session.supportImpersonation));
});
// Enforce account suspensions centrally: suspended members may browse public pages only.
app.use((req,res,next)=>{
  if(!req.session?.member || req.session.supportImpersonation || req.path.startsWith("/admin")) return next();
  const ban=activeBan(req.session.member.id);
  if(!ban) return next();
  const isPublicBrowse = req.method === "GET" && (req.path === "/" || req.path === "/servers" || req.path.startsWith("/server/") || req.path === "/partners" || req.path === "/legal" || req.path === "/styles.css" || req.path === "/app.js" || req.path.startsWith("/uploads/"));
  if(isPublicBrowse) return next();
  return res.status(403).send(renderPage("Konto gesperrt",`<section class="login-wrap"><div class="login-card"><h1>Konto <span>gesperrt.</span></h1><p>Du kannst weiterhin Server und deren Details ansehen. Andere Aktionen sind während der Sperre deaktiviert.</p><p><b>Grund:</b> ${escapeHtml(ban.ban_reason||"Nicht angegeben")}</p><p><b>Von:</b> ${escapeHtml(ban.ban_admin||"EH Roleplay Moderation")}</p><p><b>Beginn:</b> ${escapeHtml(ban.ban_created_at||"Unbekannt")}</p><p><b>Ende:</b> ${ban.banned_until===-1?"Unbefristet":new Date(ban.banned_until*1000).toLocaleString("de-DE")}</p><p>Bitte bewahre die Sperr-E-Mail für einen möglichen Einspruch auf.</p><a class="button" href="/servers">Server ansehen</a></div></section>`));
});

async function persistSnapshot() {
  if (!mongoDb) return;
  snapshotBusy = snapshotBusy.then(async () => {
    try {
      // Ensure WAL changes are included before uploading the SQLite file.
      db.pragma("wal_checkpoint(FULL)");
      const bytes = fs.readFileSync(sqliteFile);
      await mongoDb.collection("app_state").replaceOne(
        { _id: "sqlite-database" },
        { _id: "sqlite-database", data: new Binary(bytes), updatedAt: new Date(), size: bytes.length },
        { upsert: true }
      );
      const present = new Set();
      for (const filename of fs.readdirSync(UPLOAD_DIR)) {
        const full = path.join(UPLOAD_DIR, filename);
        if (!fs.statSync(full).isFile() || filename.startsWith(".")) continue;
        present.add(filename);
        const data = fs.readFileSync(full);
        await mongoDb.collection("uploads").replaceOne(
          { _id: filename },
          { _id: filename, filename, data: new Binary(data), updatedAt: new Date(), size: data.length },
          { upsert: true }
        );
      }
      await mongoDb.collection("uploads").deleteMany({ _id: { $nin: [...present] } });
    } catch (error) {
      console.error("MongoDB-Sicherung fehlgeschlagen:", error.message);
    }
  });
  return snapshotBusy;
}

if (mongoDb) {
  app.use((req, res, next) => {
    res.once("finish", () => { void persistSnapshot(); });
    next();
  });
  setInterval(() => { void persistSnapshot(); }, 30000).unref();
}

const formLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false });
const voteLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false });
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
  }),
  limits: { fileSize: 4 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => {
    const ok = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.mimetype);
    cb(ok ? null : new Error("Nur PNG, JPG, WEBP oder GIF sind erlaubt."), ok);
  }
});

function cleanText(value, max) { return String(value || "").trim().slice(0, max); }
const emailTransport = process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS ? require("nodemailer").createTransport({
 host: process.env.SMTP_HOST,
 port: Number(process.env.SMTP_PORT || 587),
 secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
 auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
 // Fail promptly instead of leaving the registration request spinning forever.
 connectionTimeout: 10000,
 greetingTimeout: 10000,
 socketTimeout: 15000,
 logger: false,
 debug: false
}) : null;
const SITE_URL = String(process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
const DISCORD_CLIENT_ID = String(process.env.DISCORD_CLIENT_ID || "").trim();
const DISCORD_CLIENT_SECRET = String(process.env.DISCORD_CLIENT_SECRET || "").trim();
const DISCORD_REDIRECT_URI = String(process.env.DISCORD_REDIRECT_URI || `${SITE_URL}/profile/auth/discord/callback`).trim();
const DISCORD_GUILD_CONNECT_REDIRECT_URI = String(process.env.DISCORD_GUILD_CONNECT_REDIRECT_URI || `${SITE_URL}/profile/discord-guild/callback`).trim();
const DISCORD_SERVER_BOT_PERMISSIONS = String(process.env.DISCORD_SERVER_BOT_PERMISSIONS || "19456").trim();
const DISCORD_BOT_TOKEN = String(process.env.DISCORD_BOT_TOKEN || "").trim();
const DISCORD_SUPPORT_GUILD_ID = String(process.env.DISCORD_SUPPORT_GUILD_ID || "").trim();
const discordSupportJoinReady = () => Boolean(DISCORD_BOT_TOKEN && /^\d{17,22}$/.test(DISCORD_SUPPORT_GUILD_ID));
const DISCORD_SUPPORT_CATEGORY_ID = String(process.env.DISCORD_SUPPORT_CATEGORY_ID || "").trim();
const DISCORD_SUPPORT_ROLE_ID = String(process.env.DISCORD_SUPPORT_ROLE_ID || "").trim();
const DISCORD_TICKET_LOG_CHANNEL_ID = String(process.env.DISCORD_TICKET_LOG_CHANNEL_ID || "").trim();
const DISCORD_ENABLE_AUTO_REPLIES = String(process.env.DISCORD_ENABLE_AUTO_REPLIES || "false").toLowerCase() === "true";

const supportMembershipCache = new Map();
async function checkDiscordSupportMembership(discordId) {
  if (!DISCORD_BOT_TOKEN || !DISCORD_SUPPORT_GUILD_ID || !discordId) return false;
  const cached = supportMembershipCache.get(discordId);
  if (cached && Date.now() - cached.checkedAt < 5 * 60 * 1000) return cached.isMember;
  try {
    const response = await fetch(`https://discord.com/api/v10/guilds/${DISCORD_SUPPORT_GUILD_ID}/members/${discordId}`, {
      headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, Accept: "application/json" },
      signal: AbortSignal.timeout(7000)
    });
    const isMember = response.status === 200;
    if (response.status !== 200 && response.status !== 404) {
      console.warn(`[upvote] Discord-Mitgliedschaft konnte nicht verifiziert werden (HTTP ${response.status}); 24h-Cooldown wird verwendet.`);
    }
    supportMembershipCache.set(discordId, { isMember, checkedAt: Date.now() });
    return isMember;
  } catch (error) {
    console.warn("[upvote] Mitgliedschaftsprüfung fehlgeschlagen; 24h-Cooldown wird verwendet:", error.message);
    return false;
  }
}

// Shared vote identity for a signed-in Discord account. This allows website votes
// and /upvote commands in linked partner guilds to share one cooldown.
function discordVoteHash(discordId) {
  return crypto.createHash("sha256").update(`eh-discord-voter:${String(discordId)}`).digest("hex");
}

async function castDiscordGuildUpvote(guildId, discordId) {
  const integration = db.prepare(`SELECT i.server_id,i.status,s.name,s.votes,s.status AS server_status,
      s.owner_user_id,u.discord_id AS owner_discord_id
    FROM server_discord_integrations i
    JOIN servers s ON s.id=i.server_id
    LEFT JOIN users u ON u.id=s.owner_user_id
    WHERE i.guild_id=? LIMIT 1`).get(String(guildId));
  if (!integration || integration.status !== "connected") return { ok: false, code: "not_linked" };
  if (integration.server_status !== "approved") return { ok: false, code: "not_approved", serverName: integration.name };
  const voterAccount = db.prepare("SELECT id FROM users WHERE discord_id=? LIMIT 1").get(String(discordId));
  if (!voterAccount) return { ok: false, code: "account_required" };

  const isSupportMember = await checkDiscordSupportMembership(String(discordId));
  const cooldownSeconds = isSupportMember ? 12 * 60 * 60 : 24 * 60 * 60;
  const voterHash = discordVoteHash(discordId);
  const now = Date.now();
  const tx = db.transaction(() => {
    const recent = db.prepare(`SELECT id,server_id,voted_at,cooldown_seconds FROM votes
      WHERE voter_user_id=? OR voter_discord_id=? OR voter_hash=? ORDER BY voted_at DESC,id DESC LIMIT 1`).get(voterAccount.id, String(discordId), voterHash);
    if (recent) {
      const previousCooldown = Math.max(60, Number(recent.cooldown_seconds) || 24 * 60 * 60);
      const availableAt = Number(recent.voted_at) + previousCooldown * 1000;
      if (availableAt > now) return { blocked: true, serverId: Number(recent.server_id), remaining: Math.max(1, Math.ceil((availableAt-now)/1000)), cooldownSeconds: previousCooldown };
    }
    db.prepare("DELETE FROM votes WHERE server_id=? AND (voter_hash=? OR voter_user_id=? OR voter_discord_id=?)").run(integration.server_id, voterHash, voterAccount.id, String(discordId));
    db.prepare(`INSERT INTO votes(server_id,voter_hash,voted_at,voter_user_id,voter_discord_id,cooldown_seconds)
      VALUES(?,?,?,?,?,?)`).run(integration.server_id, voterHash, now, voterAccount.id, String(discordId), cooldownSeconds);
    db.prepare("UPDATE servers SET votes=votes+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(integration.server_id);
    const votes = db.prepare("SELECT votes FROM servers WHERE id=?").get(integration.server_id)?.votes || 0;
    return { blocked: false, serverId: integration.server_id, serverName: integration.name, votes, cooldownSeconds, nextVoteAt: now + cooldownSeconds * 1000 };
  });
  try {
    const result = tx();
    if (result.blocked) return { ok: false, code: "cooldown", ...result };
    void sendDiscordLog("Discord-Server-Upvote", "Ein Upvote wurde über einen verknüpften Discord-Server abgegeben.", [
      { name: "EH-Server", value: result.serverName.slice(0,100) },
      { name: "EH-Server-ID", value: String(result.serverId) },
      { name: "Discord-Guild-ID", value: String(guildId) },
      { name: "Neue Upvotes", value: String(result.votes) },
      { name: "Cooldown", value: `${cooldownSeconds/3600} Stunden` }
    ]);
    return { ok: true, ...result };
  } catch (error) {
    console.error("[upvote] Discord-Upvote konnte nicht gespeichert werden:", error.message);
    return { ok: false, code: "storage_error" };
  }
}

async function sendDiscordBotDm(discordId, content) {
  if (!DISCORD_BOT_TOKEN || !discordId) return { ok: false, permanent: true, reason: "Bot nicht konfiguriert" };
  const headers = { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" };
  const channelResponse = await fetch("https://discord.com/api/v10/users/@me/channels", {
    method: "POST", headers, body: JSON.stringify({ recipient_id: discordId }), signal: AbortSignal.timeout(8000)
  });
  if (!channelResponse.ok) return { ok: false, permanent: [400,403,404].includes(channelResponse.status), reason: `Discord DM-Kanal HTTP ${channelResponse.status}` };
  const channel = await channelResponse.json();
  const messageResponse = await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, {
    method: "POST", headers, body: JSON.stringify({ content, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(8000)
  });
  if (!messageResponse.ok) return { ok: false, permanent: [400,403,404].includes(messageResponse.status), reason: `Discord Nachricht HTTP ${messageResponse.status}` };
  return { ok: true };
}

async function processUpvoteReminders() {
  if (!DISCORD_BOT_TOKEN) return;
  const rows = db.prepare(`SELECT u.id AS user_id,u.discord_id,u.upvote_reminder_sent_vote_id,u.upvote_reminder_last_attempt_at,
      v.id AS vote_id,v.server_id,v.voted_at,COALESCE(v.cooldown_seconds,86400) AS cooldown_seconds,s.name AS server_name
    FROM users u JOIN votes v ON v.voter_user_id=u.id JOIN servers s ON s.id=v.server_id
    WHERE u.upvote_reminders=1 AND u.discord_id IS NOT NULL
      AND v.id=(SELECT v2.id FROM votes v2 WHERE v2.voter_user_id=u.id ORDER BY v2.voted_at DESC,v2.id DESC LIMIT 1)
      AND v.id>COALESCE(u.upvote_reminder_sent_vote_id,0)
    LIMIT 100`).all();
  const now = Date.now();
  for (const row of rows) {
    const readyAt = row.voted_at + Math.max(60, Number(row.cooldown_seconds)||86400) * 1000;
    if (readyAt > now) continue;
    if (row.upvote_reminder_last_attempt_at && now - row.upvote_reminder_last_attempt_at < 20 * 60 * 1000) continue;
    db.prepare("UPDATE users SET upvote_reminder_last_attempt_at=? WHERE id=?").run(now,row.user_id);
    const result = await sendDiscordBotDm(row.discord_id, `🔔 **Dein nächster EH-Upvote ist wieder bereit!**\nDu kannst wieder für **${row.server_name}** oder einen anderen Server auf EH Roleplay abstimmen.\n\n${SITE_URL}/servers`);
    if (result.ok || result.permanent) {
      db.prepare("UPDATE users SET upvote_reminder_sent_vote_id=?,upvote_reminder_last_attempt_at=NULL WHERE id=?").run(row.vote_id,row.user_id);
    } else {
      console.warn(`[upvote] Erinnerung für User ${row.user_id} fehlgeschlagen: ${result.reason}`);
    }
  }
}
setInterval(() => { void processUpvoteReminders().catch(error => console.error("[upvote] Reminder-Job fehlgeschlagen:", error.message)); }, 60 * 1000).unref();

void ehGameApi.refresh(true);
setInterval(() => { void ehGameApi.refresh(true); }, 30 * 1000).unref();

let discordBotStatus = { status: "not_configured", username: null, error: null, autoReplies: DISCORD_ENABLE_AUTO_REPLIES };
const { startSupportBot } = require("./support-bot");
const supportBot = startSupportBot({
  token: DISCORD_BOT_TOKEN,
  applicationId: DISCORD_CLIENT_ID,
  guildId: DISCORD_SUPPORT_GUILD_ID,
  categoryId: DISCORD_SUPPORT_CATEGORY_ID,
  supportRoleId: DISCORD_SUPPORT_ROLE_ID,
  premiumAdminRoleId: process.env.DISCORD_PREMIUM_ADMIN_ROLE_ID || "",
  premiumRoleName: process.env.DISCORD_PREMIUM_ROLE_NAME || "EH Premium",
  premiumRoleId: process.env.DISCORD_PREMIUM_ROLE_ID || "",
  logChannelId: DISCORD_TICKET_LOG_CHANNEL_ID,
  siteUrl: SITE_URL,
  db,
  enableAutoReplies: DISCORD_ENABLE_AUTO_REPLIES,
  castGuildUpvote: castDiscordGuildUpvote,
  onStatus: status => { discordBotStatus = status; }
});
const discordOAuthReady = () => {
  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET || !DISCORD_REDIRECT_URI) return false;
  try {
    const redirect = new URL(DISCORD_REDIRECT_URI);
    return process.env.NODE_ENV !== "production" || redirect.protocol === "https:";
  } catch { return false; }
};

const discordGuildConnectReady = () => {
  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET || !DISCORD_GUILD_CONNECT_REDIRECT_URI || !DISCORD_BOT_TOKEN) return false;
  try {
    const redirect = new URL(DISCORD_GUILD_CONNECT_REDIRECT_URI);
    return process.env.NODE_ENV !== "production" || redirect.protocol === "https:";
  } catch { return false; }
};

function getActiveServerPremium(serverId, now = Math.floor(Date.now()/1000)) {
  const row = db.prepare("SELECT * FROM server_premium WHERE server_id=?").get(Number(serverId));
  if (!row) return null;
  if (row.expires_at !== null && Number(row.expires_at) <= now) return null;
  return row;
}
function renderDiscordIntegrationPanel(server, supportMode = false) {
  if (!server || supportMode) return "";
  const integration = db.prepare("SELECT * FROM server_discord_integrations WHERE server_id=?").get(server.id);
  if (integration?.status === "connected") {
    return `<section class="hub-account-card server-discord-integration"><div class="hub-integration-copy"><strong>Discord-Bot verbunden</strong><small>${escapeHtml(integration.guild_name)} · /upvote ist aktiviert</small></div><span class="hub-connected"><i></i> Verbunden</span><form method="post" action="/profile/server/${server.id}/discord/disconnect" onsubmit="return confirm('Discord-Verknüpfung wirklich trennen?')"><button class="button ghost small">Trennen</button></form></section>`;
  }
  const statusText = integration?.status === "pending" ? `Bot-Einladung für ${integration.guild_name} wurde vorbereitet. Füge den Bot hinzu und prüfe anschließend die Verbindung.` : integration?.status === "disconnected" ? `Der Bot ist nicht mehr auf ${integration.guild_name}. Du kannst ihn erneut hinzufügen.` : "Verbinde den Discord-Server deiner Community, damit Mitglieder dort /upvote verwenden können.";
  return `<section class="hub-account-card server-discord-integration"><div class="hub-integration-copy"><strong>Discord-Server verbinden</strong><small>${escapeHtml(statusText)}</small></div><a class="button secondary small" href="/profile/server/${server.id}/discord/connect">${integration?.status === "pending" || integration?.status === "disconnected" ? "Verbindung fortsetzen" : "Discord hinzufügen"}</a>${integration?.status === "pending" || integration?.status === "disconnected" ? `<form method="post" action="/profile/server/${server.id}/discord/verify"><button class="button small">Verbindung prüfen</button></form>` : ""}</section>`;
}

app.get("/profile/server/:id/discord/connect", (req, res) => {
  if (req.session.supportImpersonation) return res.status(403).send("Diese Aktion ist in der schreibgeschützten Supportansicht gesperrt.");
  if (!req.session.member) return res.redirect(`/profile/login?next=${encodeURIComponent(`/profile/server/${req.params.id}/discord/connect`)}`);
  const server = db.prepare("SELECT id,name FROM servers WHERE id=? AND owner_user_id=?").get(Number(req.params.id), req.session.member.id);
  if (!server) return res.status(404).send(renderPage("Server nicht gefunden", `<div class="notice"><h1>Server nicht gefunden</h1><a class="button" href="/profile">Zurück zum Profil</a></div>`));
  if (!discordGuildConnectReady()) return pageMessage(res, "Discord-Verbindung nicht bereit", "Discord-Bot kann noch nicht verbunden werden", "Prüfe DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN und DISCORD_GUILD_CONNECT_REDIRECT_URI. Die Guild-Callback-Adresse muss außerdem im Discord Developer Portal unter OAuth2 → Redirects eingetragen sein.", 503, `<a class="button" href="/profile">Zurück zum Profil</a>`);
  const state = crypto.randomBytes(32).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  req.session.discordGuildConnectOAuth = { state, verifier, serverId: server.id, userId: req.session.member.id, createdAt: Date.now() };
  const authorize = new URL("https://discord.com/oauth2/authorize");
  authorize.search = new URLSearchParams({ client_id: DISCORD_CLIENT_ID, redirect_uri: DISCORD_GUILD_CONNECT_REDIRECT_URI, response_type: "code", scope: "identify guilds", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
  req.session.save(error => error ? res.status(500).send("OAuth-Sitzung konnte nicht gespeichert werden.") : res.redirect(authorize.toString()));
});

app.get("/profile/discord-guild/callback", loginLimiter, async (req, res) => {
  if (req.session.supportImpersonation) return res.status(403).send("Diese Aktion ist in der schreibgeschützten Supportansicht gesperrt.");
  const pending = req.session.discordGuildConnectOAuth;
  delete req.session.discordGuildConnectOAuth;
  const state = String(req.query.state || "");
  if (!req.session.member || !pending || pending.userId !== req.session.member.id || !state || pending.createdAt < Date.now() - 10 * 60 * 1000 || state.length !== pending.state.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(pending.state))) {
    return pageMessage(res, "Discord-Verbindung abgebrochen", "Sicherheitsprüfung fehlgeschlagen", "Die Verbindung ist abgelaufen oder konnte nicht bestätigt werden. Bitte starte sie erneut aus deinem EH-Profil.", 400, `<a class="button" href="/profile">Zum Profil</a>`);
  }
  if (req.query.error) return pageMessage(res, "Discord-Verbindung abgebrochen", "Keine Änderungen vorgenommen", "Du hast die Discord-Auswahl abgebrochen. Du kannst es jederzeit erneut versuchen.", 400, `<a class="button" href="/profile/server/${pending.serverId}/discord/connect">Erneut versuchen</a>`);
  if (req.query.iss && String(req.query.iss) !== "https://discord.com") return pageMessage(res, "Discord-Verbindung fehlgeschlagen", "Ungültiger Aussteller", "Die Rückleitung konnte nicht Discord zugeordnet werden.", 400, `<a class="button" href="/profile">Zurück</a>`);
  try {
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ client_id: DISCORD_CLIENT_ID, client_secret: DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code: String(req.query.code || ""), redirect_uri: DISCORD_GUILD_CONNECT_REDIRECT_URI, code_verifier: pending.verifier }),
      signal: AbortSignal.timeout(10000)
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token || !String(tokenData.scope || "").split(/\s+/).includes("guilds")) throw new Error("Discord hat die Guild-Auswahl nicht freigegeben.");
    const [userResponse, guildResponse] = await Promise.all([
      fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10000) }),
      fetch("https://discord.com/api/v10/users/@me/guilds?with_counts=true", { headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10000) })
    ]);
    const discordUser = await userResponse.json().catch(() => ({}));
    const guildRows = await guildResponse.json().catch(() => []);
    if (!userResponse.ok || String(discordUser.id || "") !== String(db.prepare("SELECT discord_id FROM users WHERE id=?").get(req.session.member.id)?.discord_id || "")) throw new Error("Bitte verbinde den Discord-Server mit genau dem Discord-Konto, das in deinem EH-Profil verknüpft ist.");
    if (!guildResponse.ok || !Array.isArray(guildRows)) throw new Error("Deine Discord-Server konnten nicht geladen werden.");
    const manageableGuilds = guildRows.filter(guild => {
      try {
        const permissions = BigInt(guild.permissions || "0");
        const MANAGE_GUILD = 1n << 5n;
        const ADMINISTRATOR = 1n << 3n;
        return guild.owner === true || (permissions & MANAGE_GUILD) === MANAGE_GUILD || (permissions & ADMINISTRATOR) === ADMINISTRATOR;
      } catch { return guild.owner === true; }
    }).map(guild => ({ id: String(guild.id), name: cleanText(guild.name, 100) || "Discord-Server", icon: guild.icon || null }));
    req.session.discordGuildChoices = { serverId: pending.serverId, userId: pending.userId, createdAt: Date.now(), guilds: manageableGuilds };
    return req.session.save(error => error ? res.status(500).send("Server-Auswahl konnte nicht gespeichert werden.") : res.redirect(`/profile/server/${pending.serverId}/discord/select`));
  } catch (error) {
    console.warn("[discord-guild-connect] OAuth fehlgeschlagen:", error.message);
    return pageMessage(res, "Discord-Verbindung fehlgeschlagen", "Server konnten nicht geladen werden", escapeHtml(error.message), 502, `<a class="button" href="/profile/server/${pending.serverId}/discord/connect">Erneut versuchen</a>`);
  }
});

app.get("/profile/server/:id/discord/select", (req, res) => {
  if (req.session.supportImpersonation) return res.status(403).send("Diese Aktion ist in der schreibgeschützten Supportansicht gesperrt.");
  if (!req.session.member) return res.redirect("/profile/login");
  const server = db.prepare("SELECT id,name FROM servers WHERE id=? AND owner_user_id=?").get(Number(req.params.id), req.session.member.id);
  const choices = req.session.discordGuildChoices;
  if (!server || !choices || choices.serverId !== server.id || choices.userId !== req.session.member.id || Date.now() - choices.createdAt > 15 * 60 * 1000) return res.redirect(`/profile/server/${req.params.id}/discord/connect`);
  if (!choices.guilds.length) return pageMessage(res, "Keine passenden Discord-Server", "Kein Server mit Verwaltungsrechten gefunden", "Du musst Besitzer oder Administrator des Discord-Servers sein, um den Bot hinzuzufügen.", 403, `<a class="button" href="/profile">Zurück zum Profil</a>`);
  const options = choices.guilds.map(guild => `<option value="${escapeHtml(guild.id)}">${escapeHtml(guild.name)}</option>`).join("");
  res.send(renderPage("Discord-Server auswählen", `<section class="page-intro"><h1>Discord-Server <span>verbinden.</span></h1><p>Wähle den Discord-Server aus, der zu <strong>${escapeHtml(server.name)}</strong> gehört. Du musst dort Besitzer oder Administrator sein.</p></section><form class="form-panel" method="post" action="/profile/server/${server.id}/discord/install"><label>Dein Discord-Server<select name="guild_id" required>${options}</select></label><p class="form-note">Es werden nur Server angezeigt, auf denen dein Discord-Konto Verwaltungsrechte besitzt.</p><button class="button wide">Server auswählen und Bot hinzufügen</button></form>`, "profile"));
});

app.post("/profile/server/:id/discord/install", (req, res) => {
  if (req.session.supportImpersonation) return res.status(403).send("Diese Aktion ist in der schreibgeschützten Supportansicht gesperrt.");
  if (!req.session.member) return res.redirect("/profile/login");
  const server = db.prepare("SELECT id,name FROM servers WHERE id=? AND owner_user_id=?").get(Number(req.params.id), req.session.member.id);
  const choices = req.session.discordGuildChoices;
  const selected = choices?.guilds?.find(guild => guild.id === String(req.body.guild_id || ""));
  if (!server || !choices || choices.serverId !== server.id || choices.userId !== req.session.member.id || Date.now() - choices.createdAt > 15 * 60 * 1000 || !selected) return res.status(400).send(renderPage("Ungültige Auswahl", `<div class="notice error"><h1>Bitte starte die Verbindung erneut.</h1><a class="button" href="/profile">Zum Profil</a></div>`, "profile"));
  const other = db.prepare("SELECT server_id FROM server_discord_integrations WHERE guild_id=?").get(selected.id);
  if (other && Number(other.server_id) !== Number(server.id)) return pageMessage(res, "Discord-Server bereits verbunden", "Dieser Discord-Server ist bereits verknüpft", "Ein Discord-Server kann nur einem EH-Servereintrag zugeordnet werden. Trenne zuerst die andere Verknüpfung.", 409, `<a class="button" href="/profile">Zum Profil</a>`);
  db.prepare(`INSERT INTO server_discord_integrations(server_id,guild_id,guild_name,status,created_by,pending_at,last_error)
    VALUES(?,?,?,'pending',?,CURRENT_TIMESTAMP,NULL)
    ON CONFLICT(server_id) DO UPDATE SET guild_id=excluded.guild_id,guild_name=excluded.guild_name,status='pending',created_by=excluded.created_by,pending_at=CURRENT_TIMESTAMP,connected_at=NULL,last_error=NULL`)
    .run(server.id, selected.id, selected.name, req.session.member.id);
  delete req.session.discordGuildChoices;
  const invite = new URL("https://discord.com/oauth2/authorize");
  invite.search = new URLSearchParams({ client_id: DISCORD_CLIENT_ID, scope: "bot applications.commands", permissions: DISCORD_SERVER_BOT_PERMISSIONS, guild_id: selected.id, disable_guild_select: "true", integration_type: "0" }).toString();
  const inviteUrl = invite.toString();
  const isAlreadyThere = supportBot.isInGuild(selected.id);
  res.send(renderPage("Bot hinzufügen", `<section class="page-intro"><h1>Bot hinzufügen<span>.</span></h1><p>Füge EH Roleplay deinem Discord-Server <strong>${escapeHtml(selected.name)}</strong> hinzu.</p></section><section class="form-panel"><h2>1. Bot installieren</h2><p>Discord öffnet eine Bestätigung. Wähle den vorbereiteten Server aus und bestätige die angeforderten begrenzten Berechtigungen. Administratorrechte werden nicht verlangt.</p><a class="button wide" href="${escapeHtml(inviteUrl)}" target="_blank" rel="noopener noreferrer">EH Roleplay zu Discord hinzufügen ↗</a><h2 style="margin-top:24px">2. Verbindung prüfen</h2><p>Gehe nach der Installation zurück auf diese Seite und prüfe die Verbindung.</p><form method="post" action="/profile/server/${server.id}/discord/verify"><button class="button wide">${isAlreadyThere ? "Bot ist bereits auf dem Server – verbinden" : "Bot wurde hinzugefügt – Verbindung prüfen"}</button></form><a class="button ghost wide" href="/profile">Später erledigen</a></section>`, "profile"));
});

app.post("/profile/server/:id/discord/verify", (req, res) => {
  if (req.session.supportImpersonation) return res.status(403).send("Diese Aktion ist in der schreibgeschützten Supportansicht gesperrt.");
  if (!req.session.member) return res.redirect("/profile/login");
  const server = db.prepare("SELECT id FROM servers WHERE id=? AND owner_user_id=?").get(Number(req.params.id), req.session.member.id);
  const integration = server && db.prepare("SELECT * FROM server_discord_integrations WHERE server_id=?").get(server.id);
  if (!server || !integration) return res.redirect("/profile");
  const guild = supportBot.getGuild(integration.guild_id);
  if (!guild) {
    db.prepare("UPDATE server_discord_integrations SET status='pending',last_error='Bot wurde noch nicht in diesem Discord-Server erkannt',last_verified_at=CURRENT_TIMESTAMP WHERE server_id=?").run(server.id);
    return pageMessage(res, "Bot noch nicht gefunden", "Discord-Verbindung noch nicht aktiv", "Der Bot wurde noch nicht auf dem ausgewählten Discord-Server erkannt. Öffne zuerst den Einladungslink, bestätige die Installation und prüfe danach erneut.", 409, `<a class="button" href="/profile">Zurück zum Profil</a>`);
  }
  db.prepare("UPDATE server_discord_integrations SET status='connected',guild_name=?,connected_at=COALESCE(connected_at,CURRENT_TIMESTAMP),last_verified_at=CURRENT_TIMESTAMP,last_error=NULL WHERE server_id=?").run(guild.name, server.id);
  return pageMessage(res, "Discord verbunden", "Dein Discord-Server ist verbunden", `Der Bot ist jetzt auf ${escapeHtml(guild.name)}. Mitglieder können dort /upvote verwenden.`, 200, `<a class="button" href="/profile">Zum Profil</a>`);
});

app.post("/profile/server/:id/discord/disconnect", (req, res) => {
  if (req.session.supportImpersonation) return res.status(403).send("Diese Aktion ist in der schreibgeschützten Supportansicht gesperrt.");
  if (!req.session.member) return res.redirect("/profile/login");
  db.prepare("DELETE FROM server_discord_integrations WHERE server_id IN (SELECT id FROM servers WHERE id=? AND owner_user_id=?)").run(Number(req.params.id), req.session.member.id);
  res.redirect("/profile");
});
function safeDiscordNextPath(value) {
  const candidate = cleanText(value, 120);
  if (["/submit", "/profile", "/support/assist/continue"].includes(candidate)) return candidate;
  if (/^\/server\/\d+$/.test(candidate)) return candidate;
  if (/^\/support\/assist\/[A-Za-z0-9_-]{43}$/.test(candidate)) return candidate;
  return "/profile";
}
function supportTokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
function findSupportLoginLink(token) {
  return db.prepare(`SELECT l.*, r.status AS grant_status, r.expires_at AS grant_expires_at,
      r.staff_discord_id AS grant_staff_discord_id, r.owner_discord_id AS grant_owner_discord_id,
      r.ticket_id AS grant_ticket_id, t.status AS ticket_status, t.claimed_by, t.user_id AS ticket_owner_discord_id,
      u.username AS target_username, u.discord_id AS target_discord_id
    FROM support_impersonation_links l
    JOIN support_profile_access_requests r ON r.id=l.request_id
    JOIN support_tickets t ON t.id=l.ticket_id
    JOIN users u ON u.id=l.target_user_id
    WHERE l.token_hash=? LIMIT 1`).get(supportTokenHash(token));
}
function supportLoginLinkIsValid(link) {
  return Boolean(link && !link.used_at && !link.revoked_at && Date.parse(link.expires_at) > Date.now() &&
    link.grant_status === 'approved' && Date.parse(link.grant_expires_at) > Date.now() &&
    link.grant_staff_discord_id === link.staff_discord_id && link.grant_ticket_id === link.ticket_id &&
    link.grant_owner_discord_id === link.target_discord_id &&
    link.ticket_status === 'open' && link.claimed_by === link.staff_discord_id &&
    link.ticket_owner_discord_id === link.target_discord_id);
}
function safeDiscordUsername(discordUser) {
  const base = String(discordUser.global_name || discordUser.username || "Discord")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_]/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "")
    .slice(0, 13) || "Discord";
  const suffix = String(discordUser.id).slice(-8);
  let candidate = `${base}_${suffix}`.slice(0, 24);
  if (!db.prepare("SELECT 1 FROM users WHERE username=? COLLATE NOCASE").get(candidate)) return candidate;
  candidate = `discord_${String(discordUser.id).slice(-12)}`.slice(0, 24);
  let counter = 1;
  while (db.prepare("SELECT 1 FROM users WHERE username=? COLLATE NOCASE").get(candidate)) {
    candidate = `d_${String(discordUser.id).slice(-10)}_${counter++}`.slice(0, 24);
  }
  return candidate;
}
function discordAvatarUrl(user) {
  if (!user?.avatar || !user?.id) return null;
  const extension = String(user.avatar).startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.${extension}?size=128`;
}
function discordDefaultAvatarUrl(user) {
  try {
    if (!user?.id || !/^\d{17,22}$/.test(String(user.id))) return null;
    const index = Number((BigInt(String(user.id)) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch (_) {
    return null;
  }
}
function bindBrowserToMember(req, res, userId) {
  const currentToken = req.cookies && req.cookies[DEVICE_COOKIE];
  if (currentToken && /^[a-f0-9]{64}$/.test(currentToken)) {
    const binding = db.prepare("SELECT user_id FROM device_registrations WHERE device_hash=?").get(hashDeviceToken(currentToken));
    if (binding && binding.user_id !== userId) return false;
    if (!binding) db.prepare("INSERT INTO device_registrations(device_hash,user_id) VALUES(?,?)").run(hashDeviceToken(currentToken), userId);
    return true;
  }
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO device_registrations(device_hash,user_id) VALUES(?,?)").run(hashDeviceToken(token), userId);
  res.cookie(DEVICE_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 365 * 24 * 60 * 60 * 1000, path: "/" });
  return true;
}
async function addUserToSupportGuild(userId, discordUserId, accessToken, grantedScopes) {
  if (!discordSupportJoinReady()) {
    db.prepare("UPDATE users SET support_guild_join_status='not_configured' WHERE id=? AND support_guild_join_status NOT IN ('joined','already_member')").run(userId);
    return { status: "not_configured" };
  }
  const existing = db.prepare("SELECT support_guild_join_status,support_guild_join_attempted_at FROM users WHERE id=?").get(userId);
  if (existing && ["joined", "already_member"].includes(existing.support_guild_join_status)) {
    return { status: existing.support_guild_join_status };
  }
  const scopes = String(grantedScopes || "").split(/\s+/).filter(Boolean);
  if (!scopes.includes("guilds.join")) {
    db.prepare("UPDATE users SET support_guild_join_status='missing_scope' WHERE id=?").run(userId);
    console.warn(`[discord-support] guilds.join scope fehlt für User ${discordUserId}.`);
    return { status: "missing_scope" };
  }
  const lastAttempt = Number(existing?.support_guild_join_attempted_at || 0);
  if (lastAttempt && Date.now() - lastAttempt < 60 * 60 * 1000) {
    return { status: existing.support_guild_join_status || "pending" };
  }
  db.prepare("UPDATE users SET support_guild_join_status='pending',support_guild_join_attempted_at=? WHERE id=?").run(Date.now(), userId);
  try {
    const response = await fetch(`https://discord.com/api/v10/guilds/${DISCORD_SUPPORT_GUILD_ID}/members/${discordUserId}`, {
      method: "PUT",
      headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ access_token: accessToken }),
      signal: AbortSignal.timeout(10000)
    });
    if (response.status === 201 || response.status === 204) {
      const status = response.status === 204 ? "already_member" : "joined";
      db.prepare("UPDATE users SET support_guild_join_status=?,support_guild_joined_at=COALESCE(support_guild_joined_at,?) WHERE id=?").run(status, new Date().toISOString(), userId);
      console.info(`[discord-support] User ${discordUserId}: ${status}.`);
      return { status };
    }
    const detail = await response.text().catch(() => "");
    db.prepare("UPDATE users SET support_guild_join_status='failed' WHERE id=?").run(userId);
    console.warn(`[discord-support] Discord API HTTP ${response.status} für User ${discordUserId}: ${detail.slice(0, 400)}`);
    return { status: "failed" };
  } catch (error) {
    db.prepare("UPDATE users SET support_guild_join_status='failed' WHERE id=?").run(userId);
    console.warn(`[discord-support] Anfrage fehlgeschlagen für User ${discordUserId}: ${error.message}`);
    return { status: "failed" };
  }
}

function finishDiscordSignIn(req, res, user, nextPath = "/profile") {
  if (!bindBrowserToMember(req, res, user.id)) {
    return pageMessage(res, "Browser bereits gebunden", "Dieses Gerät ist bereits verknüpft", "Dieser Browser ist noch mit einem anderen EH-Roleplay-Konto verbunden. Melde dich dort zuerst ab oder nutze ein separates Browser-Profil.", 403,
      `<a class="button" href="/profile">Zurück</a>`);
  }
  req.session.regenerate(err => {
    if (err) return res.status(500).send("Session konnte nicht erstellt werden.");
    req.session.member = { id: user.id, username: user.username };
    req.session.cookie.maxAge = MEMBER_SESSION_MS;
    req.session.save(saveError => {
      if (saveError) return res.status(500).send("Session konnte nicht gespeichert werden.");
      res.redirect(nextPath);
    });
  });
}
const emailConfigured = Boolean(process.env.BREVO_API_KEY || emailTransport);
console.info("[startup] Konfiguration", {
  nodeVersion: process.version,
  portConfigured: Boolean(process.env.PORT),
  siteUrlConfigured: Boolean(process.env.SITE_URL),
  emailFromConfigured: Boolean(process.env.EMAIL_FROM),
  emailProvider: process.env.BREVO_API_KEY ? "Brevo HTTPS API" : (emailTransport ? "SMTP" : "nicht konfiguriert"),
  brevoApiKeyPresent: Boolean(process.env.BREVO_API_KEY),
  smtpConfigured: Boolean(emailTransport),
  mongodbConfigured: Boolean(process.env.MONGODB_URI),
  sessionSecretConfigured: Boolean(process.env.SESSION_SECRET),
  discordOAuthConfigured: discordOAuthReady(),
  discordRedirectHttps: (() => { try { return new URL(DISCORD_REDIRECT_URI).protocol === "https:"; } catch { return false; } })()
});
function makeCode(length=4) { const max = 10 ** length; return String(crypto.randomInt(0,max)).padStart(length,"0"); }
function codeHash(code, purpose, email) { return crypto.createHash("sha256").update(`${purpose}:${String(email).toLowerCase()}:${code}:${process.env.SESSION_SECRET || "eh-roleplay"}`).digest("hex"); }
async function sendCodeEmail(to, code, subject, body) {
 const from = String(process.env.EMAIL_FROM || "").trim();
 if (!from) throw new Error("EMAIL_FROM fehlt in Render Environment.");
 const textBody = `${body}\n\nDein Code: ${code}\n\nDer Code ist 10 Minuten gültig. Wenn du das nicht angefordert hast, ignoriere diese E-Mail.\n${SITE_URL}`;
 const htmlBody = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px"><h2>EH Roleplay</h2><p>${escapeHtml(body)}</p><div style="font-size:32px;letter-spacing:8px;font-weight:bold;padding:18px;background:#f2f4f8;border-radius:10px;text-align:center">${escapeHtml(code)}</div><p>Der Code ist 10 Minuten gültig. Wenn du das nicht angefordert hast, ignoriere diese E-Mail.</p><p><a href="${escapeHtml(SITE_URL)}">EH Roleplay öffnen</a></p></div>`;
 // Prefer Brevo's HTTPS API: some hosting platforms block outbound SMTP ports (including 587).
 if (process.env.BREVO_API_KEY) {
   console.info("[email] Brevo-API-Versand startet", { fromConfigured: true, recipientDomain: String(to).split("@")[1] || "unknown" });
   const match = from.match(/^(.*?)\s*<([^<>]+)>$/);
   const sender = match ? { name: match[1].replace(/^['"]|['"]$/g, "").trim(), email: match[2].trim() } : { email: from };
   const controller = new AbortController();
   const timeout = setTimeout(() => controller.abort(), 12000);
   try {
     const response = await fetch("https://api.brevo.com/v3/smtp/email", {
       method: "POST",
       headers: { "accept": "application/json", "api-key": process.env.BREVO_API_KEY, "content-type": "application/json" },
       body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: textBody, htmlContent: htmlBody }),
       signal: controller.signal
     });
     const resultText = await response.text();
     if (!response.ok) {
       console.error("[email] Brevo-API Fehler", { status: response.status, response: resultText.slice(0, 800) });
       const err = new Error(`Brevo API request failed with HTTP ${response.status}`); err.code = "BREVO_API_ERROR"; err.status = response.status; throw err;
     }
     let result = {}; try { result = JSON.parse(resultText); } catch {}
     console.info("[email] Brevo-API hat Nachricht angenommen", { messageId: result.messageId || "accepted" });
     return result;
   } catch (err) {
     if (err.name === "AbortError") { console.error("[email] Brevo-API Timeout", { timeoutMs: 12000 }); throw new Error("Brevo API Timeout nach 12000 ms"); }
     throw err;
   } finally { clearTimeout(timeout); }
 }
 if (!emailTransport) throw new Error("E-Mail-Versand nicht konfiguriert: setze BREVO_API_KEY (empfohlen) oder SMTP_HOST/SMTP_USER/SMTP_PASS.");
 console.info("[email] SMTP-Versand startet", { host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true", fromConfigured: true });
 try {
   const info = await emailTransport.sendMail({ from, to, subject, text: textBody, html: htmlBody });
   console.info("[email] SMTP-Server hat Nachricht angenommen", { messageId: info.messageId, response: info.response });
   return info;
 } catch (err) {
   console.error("[email] SMTP-Fehler beim Senden", { message: err.message, code: err.code, command: err.command, responseCode: err.responseCode, response: err.response });
   throw err;
 }
}

async function sendModerationEmail(to, subject, details) {
 const from=String(process.env.EMAIL_FROM||"").trim();
 if(!to || !from) throw new Error("E-Mail oder EMAIL_FROM fehlt");
 const body=`${details}\n\nBITTE DIESE E-MAIL NICHT LÖSCHEN. Wenn du Einspruch erheben möchtest, benötigst du diese E-Mail als Nachweis.\n\nEH Roleplay`;
 const html=`<div style="font-family:Arial,sans-serif;max-width:650px;margin:auto;padding:24px;color:#111"><h1>EH Roleplay</h1><p>${escapeHtml(details).replace(/\n/g,"<br>")}</p><div style="border:3px solid #c62828;padding:18px;margin:24px 0;font-size:22px;font-weight:900;text-align:center;color:#b71c1c">BITTE DIESE E-MAIL NICHT LÖSCHEN</div><p style="font-size:18px;font-weight:bold">Wenn du Einspruch erheben möchtest, benötigst du diese E-Mail als Nachweis.</p><p>${escapeHtml(SITE_URL)}</p></div>`;
 if(process.env.BREVO_API_KEY){const match=from.match(/^(.*?)\s*<([^<>]+)>$/);const sender=match?{name:match[1].trim(),email:match[2].trim()}:{email:from};const r=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{accept:"application/json","api-key":process.env.BREVO_API_KEY,"content-type":"application/json"},body:JSON.stringify({sender,to:[{email:to}],subject,textContent:body,htmlContent:html})});const txt=await r.text();if(!r.ok)throw new Error(`Brevo HTTP ${r.status}: ${txt.slice(0,300)}`);console.info("[moderation-email] Brevo akzeptierte Nachricht",{subject});return;}
 if(emailTransport){await emailTransport.sendMail({from,to,subject,text:body,html});console.info("[moderation-email] SMTP akzeptierte Nachricht",{subject});return;}throw new Error("E-Mail-Versand nicht konfiguriert");
}
function createEmailAction({purpose,userId=null,email,payload={},codeLength=4}) {
 const code=makeCode(codeLength), now=Math.floor(Date.now()/1000);
 db.prepare("DELETE FROM email_actions WHERE expires_at < ? OR created_at < ?").run(now,now-86400);
 const info=db.prepare("INSERT INTO email_actions(purpose,user_id,email,code_hash,payload,expires_at,created_at) VALUES(?,?,?,?,?,?,?)")
 .run(purpose,userId,String(email).toLowerCase(),codeHash(code,purpose,email),JSON.stringify(payload),now+600,now);
 return { id:Number(info.lastInsertRowid), code };
}
function actionForm(action,codeLength=4,extra='') { return `<section class="login-wrap"><div class="login-card"><div class="brand-mark large">EH</div><div class="eyebrow">SICHERHEIT</div><h1>Code <span>bestätigen.</span></h1><form method="post" action="${action}">${extra}<label>${codeLength}-stelliger Code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{${codeLength}}" minlength="${codeLength}" maxlength="${codeLength}" required></label><button class="button wide">Bestätigen</button></form><p class="form-note">Der Code ist 10 Minuten gültig.</p></div></section>`; }
function validHttpUrl(value) {
  if (!value) return true;
  try { const u = new URL(value); return u.protocol === "https:" || u.protocol === "http:"; }
  catch { return false; }
}
function isAdmin(req, res, next) {
  if (!req.session?.admin?.id) return res.redirect("/admin/login");
  const current = db.prepare("SELECT id,username,role FROM admin_users WHERE id=?").get(req.session.admin.id);
  if (!current) { delete req.session.admin; return res.redirect("/admin/login"); }
  // Refresh role from DB each request so role changes and account revocation take effect immediately.
  req.session.admin = { id: current.id, username: current.username, role: current.role };
  return next();
}
function dashboardRole(req) {
  const role = String(req.session?.admin?.role || "Supporter").toLowerCase();
  return role === "developer" ? "Developer" : role === "admin" ? "Admin" : role === "moderator" ? "Moderator" : "Supporter";
}
function hasAdminPermission(req, permission) {
  if (!req.session?.admin) return false;
  if (dashboardRole(req) === "Developer") return true;
  const row = db.prepare("SELECT allowed FROM admin_role_permissions WHERE role=? AND permission=?").get(dashboardRole(req), permission);
  return row?.allowed === 1;
}
function requirePermission(permission) {
  return (req,res,next) => {
    if (!req.session?.admin) return res.redirect("/admin/login");
    if (hasAdminPermission(req, permission)) return next();
    return res.status(403).send(renderPage("Keine Berechtigung", `<section class="login-wrap"><div class="login-card"><h1>Zugriff <span>verweigert.</span></h1><p>Deine Dashboard-Rolle darf diese Aktion nicht ausführen.</p><a class="button" href="/admin">Zurück zum Dashboard</a></div></section>`));
  };
}
function activeBan(userId) {
 const u=db.prepare("SELECT banned_until,ban_reason,ban_admin,ban_created_at FROM users WHERE id=?").get(userId);
 if(!u || !u.banned_until) return null;
 if(u.banned_until!==-1 && u.banned_until<=Math.floor(Date.now()/1000)){db.prepare("UPDATE users SET banned_until=NULL,ban_reason=NULL,ban_admin=NULL,ban_created_at=NULL WHERE id=?").run(userId);return null;}
 return u;
}
function requireUnbanned(req,res,next){
 if(!req.session.member)return next();
 const ban=activeBan(req.session.member.id); if(!ban)return next();
 return res.status(403).send(renderPage("Konto gesperrt",`<section class="login-wrap"><div class="login-card"><h1>Konto <span>gesperrt.</span></h1><p>Du kannst weiterhin Server ansehen, aber keine Aktionen ausführen.</p><p><b>Grund:</b> ${escapeHtml(ban.ban_reason||"Nicht angegeben")}</p><p><b>Von:</b> ${escapeHtml(ban.ban_admin||"EH Roleplay Moderation")}</p><p><b>Beginn:</b> ${escapeHtml(ban.ban_created_at||"Unbekannt")}</p><p><b>Ende:</b> ${ban.banned_until===-1?"Unbefristet":new Date(ban.banned_until*1000).toLocaleString("de-DE")}</p><p>Bitte bewahre die Sperr-E-Mail für einen möglichen Einspruch auf.</p><a class="button" href="/servers">Server ansehen</a></div></section>`));
}
function logAdmin(req, action, serverId = null) {
  db.prepare("INSERT INTO admin_logs(username,action,server_id) VALUES(?,?,?)")
    .run(req.session.admin.username, action, serverId);
}

async function sendDiscordLog(title, description, fields = []) {
  const webhook = process.env.DISCORD_LOG_WEBHOOK;
  if (!webhook) return;
  try {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ embeds: [{
        title: String(title).slice(0, 256),
        description: String(description || "").slice(0, 4000),
        color: 0x4f8cff,
        fields: fields.slice(0, 20).map(f => ({
          name: String(f.name || "Info").slice(0, 256),
          value: String(f.value || "—").slice(0, 1024),
          inline: Boolean(f.inline)
        })),
        timestamp: new Date().toISOString(),
        footer: { text: "EH Roleplay · Protokoll" }
      }] }),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) console.error("Discord-Webhook HTTP", response.status);
  } catch (error) {
    console.error("Discord-Log fehlgeschlagen:", error.message);
  }
}

function requestAuditData(req) {
  return {
    ip: cleanText(req.headers["x-forwarded-for"]?.split(",")[0] || req.socket?.remoteAddress || req.ip || "unbekannt", 100),
    userAgent: cleanText(req.get("user-agent") || "unbekannt", 300)
  };
}
function logAdminAuth(req, event, username, success, adminId = null) {
  const { ip, userAgent } = requestAuditData(req);
  const action = `${event}:${success ? "SUCCESS" : "FAILED"}; ip=${ip}; ua=${userAgent}`;
  db.prepare("INSERT INTO admin_logs(username,action,server_id) VALUES(?,?,?)")
    .run(cleanText(username || "unknown", 80), action.slice(0, 1000), adminId);
  void sendDiscordLog(`Admin ${event === "LOGIN" ? "Login" : "Logout"} ${success ? "erfolgreich" : "fehlgeschlagen"}`,
    `Ein Admin-Authentifizierungsereignis wurde erfasst.`,
    [
      { name: "Ereignis", value: event },
      { name: "Status", value: success ? "Erfolgreich" : "Fehlgeschlagen" },
      { name: "Benutzername", value: cleanText(username || "unbekannt", 80) },
      { name: "Admin-ID", value: adminId == null ? "—" : String(adminId) },
      { name: "IP-Adresse", value: ip },
      { name: "User-Agent", value: userAgent }
    ]);
}
function publicServer(row) {
  return {
    id: row.id, name: row.name, description: row.description, serverCode: row.server_code,
    logo: row.logo_path, banner: row.banner_path, discord: row.discord_url,
    rpTag: row.rp_tag, communicationTag: row.communication_tag, extraTag: row.extra_tag,
    customTags: JSON.parse(row.custom_tags || "[]"), verified: !!row.verified,
    qualityChecked: !!row.quality_checked, votes: row.votes, createdAt: row.created_at
  };
}
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function renderPage(title, content, active = "", supportMode = null) {
  const supportBanner = supportMode ? `<aside class="support-impersonation-banner"><div><strong>Support-Modus · ${escapeHtml(supportMode.targetUsername || 'EH-Profil')}</strong><span>Du siehst dieses Profil mit Zustimmung des Nutzers. Nur lesend · endet automatisch.</span></div><form method="post" action="/support/assist/exit"><button class="button small">Support-Modus beenden</button></form></aside>` : "";
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#0d1018"><meta name="description" content="EH Roleplay – entdecke Notruf-Hamburg-RP-Server, finde deine Community oder präsentiere deinen eigenen Server.">
  <title>${escapeHtml(title)} · EH Roleplay</title>
  <link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/polish.css"><link rel="stylesheet" href="/unified.css"></head><body>
  <header class="topbar"><a class="brand" href="/" aria-label="EH Roleplay Startseite"><span class="brand-mark">EH</span><span>EH <b>ROLEPLAY</b><small>COMMUNITY SERVER LIST</small></span></a>
  <nav aria-label="Hauptnavigation"><a class="${active==="servers"?"active":""}" href="/servers">Server</a><a class="${active==="top10"?"active":""}" href="/top10">Top 10</a><a class="${active==="premium"?"active":""}" href="/premium">Premium</a><a href="/submit">Server eintragen</a><a class="${active==="partners"?"active":""}" href="/partners">Partnerschaften</a><a class="${active==="profile"?"active":""}" href="/profile">Profil</a><a class="${active==="support"?"active":""}" href="/support">Support ↗</a><a href="/admin/login">Admin</a></nav></header>
  <main>${supportBanner}${content}</main><footer><div class="brand smallbrand"><span class="brand-mark">EH</span><span>EH <b>ROLEPLAY</b></span></div><p>Eine unabhängige Community-Plattform für Notruf Hamburg. Nicht offiziell mit Roblox oder Notruf Hamburg verbunden.</p><p><a href="/legal">Datenschutz & Hinweise</a></p></footer>
  <script src="/app.js" defer></script></body></html>`;
}
function pageMessage(res, title, heading, message, status=400, extraHtml="") {
  const content = `<section class="login-wrap"><div class="login-card"><div class="brand-mark large">EH</div><h1>${escapeHtml(heading || title)}</h1><p>${escapeHtml(message || "Bitte versuche es erneut.")}</p>${extraHtml || `<a class="button" href="/">Zur Startseite</a>`}</div></section>`;
  return res.status(status).send(renderPage(title, content));
}

function normalizeEhPrivateServerId(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const match = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0].toLowerCase() : null;
}

function gameServerStatusHtml(server) {
  if (!server?.ingame_server_id) return "";
  const live = ehGameApi.get(server.ingame_server_id);
  const meta = ehGameApi.getMeta();
  if (!live) {
    const label = meta.lastError && !meta.refreshedAt ? "Live-Status nicht verfügbar" : "Nicht in der aktuellen EH-Live-Liste";
    return `<div class="game-live game-live-unknown"><span class="game-live-dot"></span><span>${label}</span></div>`;
  }
  const capacity = live.currentPlayers !== null && live.maxPlayers !== null ? `${live.currentPlayers}/${live.maxPlayers} Spieler` : "Spielerzahl unbekannt";
  const queue = live.queueLength > 0 ? ` · ${live.queueLength} in Warteschlange` : "";
  const state = live.full ? "Voll" : "Online";
  return `<div class="game-live ${live.full ? "game-live-full" : "game-live-online"}"><span class="game-live-dot"></span><strong>${state}</strong><span>${escapeHtml(capacity + queue)}</span></div>`;
}

function ehGameServerPickerHtml(selectedId = "", disabled = false) {
  const selected = String(selectedId || "").trim();
  const lock = disabled ? "disabled" : "";
  return `<div class="eh-game-picker" data-eh-game-picker data-selected-id="${escapeHtml(selected)}" data-locked="${disabled ? "true" : "false"}">
    <div class="eh-game-picker-selected" data-eh-picker-selected>${selected ? `<span class="eh-picker-selected-name">Verknüpfter Ingame-Server</span><span class="eh-picker-selected-id">${escapeHtml(selected)}</span>` : `<span class="eh-picker-placeholder">Noch kein Ingame-Server ausgewählt</span>`}</div>
    <input class="eh-game-picker-search" type="search" data-eh-picker-search placeholder="Ingame-Server suchen …" autocomplete="off" ${lock}>
    <input type="hidden" name="ingame_server_id" data-eh-picker-id value="${escapeHtml(selected)}" ${lock}>
    <div class="eh-game-picker-results" data-eh-picker-results role="listbox" aria-label="Aktive Emergency-Hamburg-Server"><div class="eh-picker-loading">Lade aktive Ingame-Server …</div></div>
    <div class="eh-game-picker-footer"><span data-eh-picker-meta>Live-Daten werden geladen.</span><button type="button" class="eh-picker-clear" data-eh-picker-clear ${lock} ${selected ? "" : "hidden"}>Auswahl entfernen</button></div>
  </div>`;
}

function topTenRows() {
  return db.prepare("SELECT s.id,s.name,s.votes,s.ingame_server_id FROM servers s WHERE s.status='approved' ORDER BY s.votes DESC, s.created_at ASC LIMIT 10").all();
}

function premiumCardDecoration(frameKey) {
  // Decorative layers cover the complete card. They are pointer-transparent and sit below text/actions.
  const decorations = {
    aurora: '<span class="premium-deco-wave wave-a"></span><span class="premium-deco-wave wave-b"></span><span class="premium-deco-wave wave-c"></span><span class="premium-deco-orb orb-a"></span><span class="premium-deco-orb orb-b"></span><span class="premium-deco-star star-a">✦</span><span class="premium-deco-star star-b">✧</span><span class="premium-deco-star star-c">✦</span>',
    snow: '<span class="premium-deco-flake flake-a">❄</span><span class="premium-deco-flake flake-b">✦</span><span class="premium-deco-flake flake-c">❅</span><span class="premium-deco-flake flake-d">❄</span><span class="premium-deco-flake flake-e">❆</span><span class="premium-deco-flake flake-f">❄</span><span class="premium-deco-flake flake-g">✧</span><span class="premium-deco-flake flake-h">❅</span><span class="premium-deco-flake flake-i">❄</span><span class="premium-deco-flake flake-j">✦</span><span class="premium-deco-ice ice-a"></span><span class="premium-deco-ice ice-b"></span>',
    christmas: '<span class="premium-deco-lights"></span><span class="premium-deco-garland"></span><span class="premium-deco-santa">🎅</span><span class="premium-deco-gift gift-a">🎁</span><span class="premium-deco-gift gift-b">🎁</span><span class="premium-deco-tree tree-a">🎄</span><span class="premium-deco-tree tree-b">🎄</span><span class="premium-deco-star star-a">✦</span><span class="premium-deco-star star-b">✧</span><span class="premium-deco-snowdot snow-a"></span><span class="premium-deco-snowdot snow-b"></span><span class="premium-deco-snowdot snow-c"></span>',
    gold: '<span class="premium-deco-gold-wash"></span><span class="premium-deco-gold-ribbon ribbon-a"></span><span class="premium-deco-gold-ribbon ribbon-b"></span><span class="premium-deco-spark spark-a">✦</span><span class="premium-deco-spark spark-b">✧</span><span class="premium-deco-spark spark-c">✦</span><span class="premium-deco-spark spark-d">✧</span><span class="premium-deco-spark spark-e">✦</span><span class="premium-deco-coin coin-a">✧</span><span class="premium-deco-coin coin-b">✦</span>',
    neon: '<span class="premium-deco-neon-wash"></span><span class="premium-deco-scan"></span><span class="premium-deco-neon-orb orb-a"></span><span class="premium-deco-neon-orb orb-b"></span><span class="premium-deco-bolt bolt-a">⚡</span><span class="premium-deco-bolt bolt-b">✦</span><span class="premium-deco-neon-line line-a"></span><span class="premium-deco-neon-line line-b"></span>'
  };
  return `<div class="premium-card-decoration premium-decoration-${escapeHtml(frameKey)}" aria-hidden="true">${decorations[frameKey] || decorations.aurora}</div>`;
}

function serverCard(s) {
  const tags = [s.rp_tag, s.communication_tag, s.extra_tag, ...(JSON.parse(s.custom_tags || "[]"))].filter(Boolean);
  const image = s.banner_path || s.logo_path;
  const premium = getActiveServerPremium(s.id);
  const frameKey = premium && PREMIUM_FRAMES[premium.frame_key] ? premium.frame_key : null;
  const frame = frameKey ? PREMIUM_FRAMES[frameKey] : null;
  const classes = `server-card${frame ? ` premium-server-card ${frame.className}` : ""}`;
  return `<article class="${classes}">
    ${frameKey ? premiumCardDecoration(frameKey) : ""}
    ${image ? `<img class="server-banner" src="${escapeHtml(image)}" alt="">` : `<div class="server-banner placeholder"><span>EH</span></div>`}
    <div class="server-body"><div class="server-heading"><div class="server-logo">${s.logo_path ? `<img src="${escapeHtml(s.logo_path)}" alt="">` : `<span>${escapeHtml(s.name.slice(0,1).toUpperCase())}</span>`}</div>
    <div class="server-title"><h3>${escapeHtml(s.name)}</h3><div class="badges">${premium?'<span class="badge premium-badge">✦ Premium</span>':''}${s.verified?'<span class="badge verified">✓ Verifiziert</span>':''}${s.quality_checked?'<span class="badge quality">★ Qualität geprüft</span>':''}</div></div>
    <div class="server-card-social"><div class="vote-box"><button class="vote-button" data-vote="${s.id}" aria-label="Upvote">▲</button><b>${s.votes}</b><small>Upvotes</small></div></div></div>
    ${gameServerStatusHtml(s)}<p class="server-description">${escapeHtml(s.description)}</p><div class="tags">${tags.map(t=>`<span class="tag">${escapeHtml(t)}</span>`).join("")}</div>
    <div class="server-actions"><a class="button secondary" href="/server/${s.id}">Details</a><button class="button" data-copy="${escapeHtml(s.server_code)}">Code kopieren</button>${s.discord_url?`<a class="button ghost" href="/out/discord/${s.id}" target="_blank" rel="noopener noreferrer">Discord ↗</a>`:""}</div>
    </div></article>`;
}

app.get("/", (_req, res) => {
  const top = db.prepare("SELECT * FROM servers WHERE status='approved' ORDER BY votes DESC, created_at DESC LIMIT 3").all();
  const premiumTop = db.prepare(`SELECT s.* FROM servers s JOIN server_premium p ON p.server_id=s.id
    WHERE s.status='approved' AND (p.expires_at IS NULL OR p.expires_at > unixepoch())
    ORDER BY p.created_at DESC LIMIT 3`).all();
  const total = db.prepare("SELECT COUNT(*) AS n FROM servers WHERE status='approved'").get().n;
  const registeredUsers = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  res.send(renderPage("Server entdecken", `<section class="hero">
    <div class="eyebrow"><span class="pulse"></span> DIE NOTRUF-HAMBURG-COMMUNITY</div>
    <div class="release-pill">Dein Platz in der Community</div>
    <h1>Finde deinen<br><span>nächsten RP-Server.</span></h1>
    <p>Entdecke Communitys, vergleiche Spielstile und finde den Server, der zu dir passt.</p>
    <div class="hero-actions"><a class="button" href="/servers">Server entdecken <span>→</span></a><a class="button secondary" href="/profile/login?next=/submit">Server eintragen</a><a class="button ghost" href="/premium">Premium entdecken</a></div>
    <div class="hero-stats"><div><b>${total}</b><span>gelistete Server</span></div><div><b>${registeredUsers}</b><span>Community-Profile</span></div><div><b>Discord</b><span>ein Login für dein Profil</span></div></div>
  </section>
  ${premiumTop.length?`<section class="section premium-spotlight"><div class="section-heading"><div><div class="eyebrow">EXKLUSIVE SERVER-PROFILE</div><h2>Premium Community</h2></div><a href="/premium" class="text-link">Premium entdecken →</a></div><div class="server-grid">${premiumTop.map(serverCard).join("")}</div></section>`:""}
  <section class="section"><div class="section-heading"><div><div class="eyebrow">COMMUNITY</div><h2>Beliebte Server</h2></div><a href="/top10" class="text-link">Top 10 ansehen →</a></div>
  ${top.length?`<div class="server-grid">${top.map(serverCard).join("")}</div>`:`<div class="empty"><div class="empty-icon">✦</div><h3>Die ersten Server fehlen noch.</h3><p>Trag deinen Server ein und mach den Anfang.</p><a class="button" href="/profile/login?next=/submit">Server eintragen</a></div>`}</section>
  <section class="callout"><div><div class="eyebrow">DEINE COMMUNITY GEHÖRT HIERHER</div><h2>Mach deinen Server sichtbar.</h2><p>Erstelle einen Eintrag und lass Spieler deine Community entdecken.</p></div><a class="button" href="/profile/login?next=/submit">Jetzt kostenlos eintragen →</a></section>`));
});

app.get("/api/eh-game-servers", async (_req, res) => {
  try {
    const rows = await ehGameApi.refresh();
    const meta = ehGameApi.getMeta();
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    return res.json({
      servers: rows.map(row => ({
        privateServerId: row.privateServerId,
        serverName: row.serverName,
        ownerName: row.ownerName,
        currentPlayers: row.currentPlayers,
        maxPlayers: row.maxPlayers,
        queueLength: row.queueLength,
        full: row.full,
        tags: row.tags || []
      })),
      refreshedAt: meta.refreshedAt || null,
      ageMs: meta.ageMs,
      stale: Boolean(meta.lastError),
      error: meta.lastError || null
    });
  } catch (error) {
    return res.status(503).json({ servers: [], error: "Die EH-Live-Serverliste ist gerade nicht erreichbar." });
  }
});

app.get("/top10", (_req,res)=>{
  const rows = topTenRows();
  const cards = rows.map((row,index)=>{
    const premium = getActiveServerPremium(row.id);
    const frame = premium ? (PREMIUM_FRAMES[premium.frame_key] || PREMIUM_FRAMES.aurora) : null;
    return `<article class="top10-row${frame?` premium-server-card ${frame.className}`:""}">
      <span class="top10-rank">${index+1}</span>
      <div class="top10-copy"><strong>${escapeHtml(row.name)} ${premium?'<span class="badge premium-badge">✦ Premium</span>':''}</strong>${gameServerStatusHtml(row)}</div>
      <span class="top10-votes">▲ ${Number(row.votes)||0} Upvotes</span>
      <a class="button secondary small" href="/server/${row.id}">Ansehen</a>
    </article>`;
  }).join("");
  const content = `<section class="page-intro"><h1>Top 10 <span>Server.</span></h1><p>Die zehn freigegebenen Community-Server mit den meisten Upvotes.</p></section>
    <section class="top10-list">${cards || '<div class="empty"><h3>Noch keine Server gelistet.</h3><p>Sobald Server freigegeben sind, erscheinen sie hier.</p><a class="button" href="/submit">Server eintragen</a></div>'}</section>`;
  res.send(renderPage("Top 10 Server", content, "top10"));
});

app.get("/servers", (req, res) => {
  const q = cleanText(req.query.q, 100);
  const rp = cleanText(req.query.rp, 30);
  const comm = cleanText(req.query.comm, 30);
  const extra = cleanText(req.query.extra, 30);
  let sql = "SELECT * FROM servers WHERE status='approved'";
  const params = [];
  if (q) { sql += " AND (name LIKE ? OR description LIKE ?)"; params.push(`%${q}%`,`%${q}%`); }
  if (["Hardcore RP","Midcore RP","Lowcore RP"].includes(rp)) { sql += " AND rp_tag=?"; params.push(rp); }
  if (["VC Only","VC/Chat","Chat only"].includes(comm)) { sql += " AND communication_tag=?"; params.push(comm); }
  if (["Race Server","Minigame","Money Farm","Andere"].includes(extra)) { sql += " AND extra_tag=?"; params.push(extra); }
  sql += " ORDER BY votes DESC, created_at DESC";
  const servers = db.prepare(sql).all(...params);
  const opts = (items, value) => items.map(x=>`<option ${value===x?"selected":""}>${escapeHtml(x)}</option>`).join("");
  const content = `<section class="page-intro"><div class="eyebrow">SERVER VERZEICHNIS</div><h1>Server entdecken<span>.</span></h1><p>Finde deinen nächsten RP-Server – sortiert nach Community-Upvotes.</p></section>
  <form class="filters" action="/servers" method="get"><input name="q" value="${escapeHtml(q)}" placeholder="Server suchen …"><select name="rp"><option value="">Alle RP-Stile</option>${opts(["Hardcore RP","Midcore RP","Lowcore RP"],rp)}</select><select name="comm"><option value="">Alle Kommunikationsarten</option>${opts(["VC Only","VC/Chat","Chat only"],comm)}</select><select name="extra"><option value="">Alle weiteren Tags</option>${opts(["Race Server","Minigame","Money Farm","Andere"],extra)}</select><noscript><button class="button">Filtern</button></noscript></form>
  <div class="results-row"><span>${servers.length} Server gefunden</span><span>Sortierung: meiste Upvotes zuerst</span></div>
  ${servers.length?`<div class="server-grid">${servers.map(serverCard).join("")}</div>`:`<div class="empty"><div class="empty-icon">⌕</div><h3>Keine Server gefunden</h3><p>Ändere deine Filter oder trag einen neuen Server ein.</p><a class="button" href="/submit">Server eintragen</a></div>`}`;
  res.send(renderPage("Server", content, "servers"));
});

app.get("/submit", requireUnbanned, (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login?next=/submit");
  const owned = db.prepare("SELECT id FROM servers WHERE owner_user_id=?").get(req.session.member.id);
  if (owned) return res.redirect("/profile");
  res.send(renderPage("Server eintragen", `<section class="page-intro"><div class="eyebrow">KOSTENLOS & EINFACH</div><h1>Deinen Server <span>eintragen.</span></h1><p>Fülle die Pflichtfelder aus. Neue Einträge werden vor der Veröffentlichung geprüft.</p></section>
  <form class="form-panel" action="/submit" method="post" enctype="multipart/form-data">
    <div class="form-section"><h2>Grundinformationen</h2>
    <label>Servername <em>*</em><input name="name" maxlength="70" required placeholder="Name deiner Community"></label>
    <label>Serverbeschreibung <em>*</em><textarea name="description" maxlength="1200" rows="5" required placeholder="Was erwartet Spieler auf deinem Server?"></textarea><small>Maximal 1.200 Zeichen.</small></label>
    <label>Server-Code <em>*</em><input name="server_code" maxlength="200" required placeholder="Privater Roblox-Server-Code oder Link"></label></div>
    <div class="form-section"><h2>Bilder & Links <span class="optional">Optional</span></h2>
    <div class="form-two"><label class="upload-field"><span>Cover / Logo</span><span class="upload-dropzone"><input type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/gif"><span class="upload-icon">＋</span><strong>Bild auswählen</strong><small class="upload-filename">PNG, JPG, WEBP oder GIF · max. 4 MB</small></span></label>
    <label class="upload-field"><span>Banner</span><span class="upload-dropzone"><input type="file" name="banner" accept="image/png,image/jpeg,image/webp,image/gif"><span class="upload-icon">＋</span><strong>Banner auswählen</strong><small class="upload-filename">PNG, JPG, WEBP oder GIF · max. 4 MB</small></span></label></div>
    <label>Discord-Einladungslink<input name="discord_url" maxlength="300" placeholder="https://discord.gg/..."></label><div class="eh-game-picker-field"><label>Emergency-Hamburg-Ingame-Server <span class="optional">Optional</span></label>${ehGameServerPickerHtml()}<small>Suche deinen aktiven Ingame-Server und wähle ihn aus. Spielerzahl, Warteschlange und Live-Status werden automatisch synchronisiert.</small></div></div>
    <div class="form-section"><h2>Server-Tags <span class="optional">Alles optional</span></h2>
    <label>RP-Stil <span class="optional">Optional</span><select name="rp_tag"><option value="">Kein RP-Stil angegeben</option><option>Hardcore RP</option><option>Midcore RP</option><option>Lowcore RP</option></select><small>Genau ein RP-Stil.</small></label>
    <label>Kommunikation <span class="optional">Optional</span><select name="communication_tag"><option value="">Keine Angabe</option><option>VC Only</option><option>VC/Chat</option><option>Chat only</option></select><small>Genau eine Kommunikationsart.</small></label>
    <label>Weiterer Tag <span class="optional">Optional</span><select name="extra_tag"><option value="">Keiner</option><option>Race Server</option><option>Minigame</option><option>Money Farm</option><option>Andere</option></select></label></div>
    <label class="checkline"><input type="checkbox" name="rules" required> Ich bestätige, dass ich den Server eintragen darf und die Angaben korrekt sind.</label>
    <button class="button wide" type="submit">Eintrag zur Prüfung senden →</button><p class="form-note">Der Server wird erst nach Freigabe durch einen Admin öffentlich angezeigt.</p>
  </form>`));
});

app.post("/submit", formLimiter, upload.fields([{name:"logo",maxCount:1},{name:"banner",maxCount:1}]), async (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login?next=/submit");
  const owned = db.prepare("SELECT id FROM servers WHERE owner_user_id=?").get(req.session.member.id);
  if (owned) return res.redirect("/profile");
  const name = cleanText(req.body.name,70), description = cleanText(req.body.description,1200), code = cleanText(req.body.server_code,200);
  const rpTag = cleanText(req.body.rp_tag,30), commTag = cleanText(req.body.communication_tag,30), extraTag = cleanText(req.body.extra_tag,30);
  const discord = cleanText(req.body.discord_url,300);
  const rawIngameId = cleanText(req.body.ingame_server_id,160);
  const ingameServerId = normalizeEhPrivateServerId(rawIngameId);
  if (ingameServerId) await ehGameApi.refresh();
  const validIngameSelection = !ingameServerId || Boolean(ehGameApi.get(ingameServerId));
  const validRp = !rpTag || ["Hardcore RP","Midcore RP","Lowcore RP"].includes(rpTag);
  const validComm = !commTag || ["VC Only","VC/Chat","Chat only"].includes(commTag);
  const validExtra = !extraTag || ["Race Server","Minigame","Money Farm","Andere"].includes(extraTag);
  if (!name || !description || !code || !validRp || !validComm || !validExtra || !validHttpUrl(discord) || (rawIngameId && !ingameServerId) || !validIngameSelection || !req.body.rules) {
    return res.status(400).send(renderPage("Fehler", `<div class="notice error"><h2>Bitte prüfe deine Angaben.</h2><p>Pflichtfelder, Tags oder Links sind ungültig.</p><a href="/submit" class="button">Zurück zum Formular</a></div>`));
  }
  const logo = req.files?.logo?.[0] ? "/uploads/"+path.basename(req.files.logo[0].filename) : null;
  const banner = req.files?.banner?.[0] ? "/uploads/"+path.basename(req.files.banner[0].filename) : null;
  const createdServer = db.prepare(`INSERT INTO servers(name,description,server_code,logo_path,banner_path,discord_url,ingame_server_id,rp_tag,communication_tag,extra_tag,status,owner_user_id)
    VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?)`).run(name,description,code,logo,banner,discord||null,ingameServerId,rpTag,commTag,extraTag||null,req.session.member.id);
  const createdServerId = Number(createdServer.lastInsertRowid);
  void sendDiscordLog("Neuer Server wartet auf Freigabe", "Ein Server wurde zur Moderation eingereicht.", [{name:"Server",value:name},{name:"Status",value:"Wartet auf Freigabe"}]);
  res.send(renderPage("Eintrag eingereicht", `<div class="notice success"><div class="empty-icon">✓</div><h1>Danke für deinen Eintrag!</h1><p>Dein Server wurde gespeichert und wartet auf die Freigabe durch einen Admin.</p><p>Verbinde jetzt optional deinen Discord-Server, damit Mitglieder dort per <strong>/upvote</strong> für deinen EH-Eintrag abstimmen können.</p><a class="button" href="/profile/server/${createdServerId}/discord/connect">Discord-Bot hinzufügen</a><a class="button secondary" href="/profile">Später im Profil erledigen</a></div>`));
});

app.get("/profile/login", (req,res) => {
  if (req.session.member) return res.redirect("/profile");
  const configured = discordOAuthReady();
  const supportJoinConfigured = discordSupportJoinReady();
  const safeNext = safeDiscordNextPath(req.query.next);
  const discordSvg = `<svg class="discord-button-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.73 5.1a18.7 18.7 0 0 0-4.6-1.42.07.07 0 0 0-.07.04c-.2.36-.42.83-.58 1.2a17.2 17.2 0 0 0-5.16 0c-.16-.38-.38-.84-.59-1.2a.07.07 0 0 0-.07-.04A18.65 18.65 0 0 0 4.06 5.1a.06.06 0 0 0-.03.03C1.1 9.5.3 13.77.7 17.98a.08.08 0 0 0 .03.05 18.8 18.8 0 0 0 5.65 2.85.07.07 0 0 0 .08-.03c.44-.6.83-1.23 1.17-1.9a.07.07 0 0 0-.04-.1 12.4 12.4 0 0 1-1.77-.85.07.07 0 0 1-.01-.12l.36-.28a.07.07 0 0 1 .07-.01c3.72 1.7 7.76 1.7 11.43 0a.07.07 0 0 1 .07.01l.36.28a.07.07 0 0 1-.01.12c-.57.34-1.16.62-1.78.85a.07.07 0 0 0-.04.1c.34.67.73 1.3 1.17 1.9a.07.07 0 0 0 .08.03 18.75 18.75 0 0 0 5.66-2.85.07.07 0 0 0 .03-.05c.47-4.86-.79-9.09-3.34-12.85a.06.06 0 0 0-.03-.03ZM8.1 14.78c-1.1 0-2-.99-2-2.2s.88-2.2 2-2.2c1.13 0 2.02 1 2 2.2 0 1.22-.88 2.2-2 2.2Zm7.8 0c-1.1 0-2-.99-2-2.2s.87-2.2 2-2.2c1.13 0 2.02 1 2 2.2 0 1.22-.87 2.2-2 2.2Z"/></svg>`;
  res.send(renderPage("Mit Discord anmelden", `<section class="login-wrap login-wrap-clean">
    <div class="login-card discord-login-card discord-login-compact">
      <div class="discord-login-brand"><span class="brand-mark large">EH</span><span class="discord-brand-plus">+</span><span class="discord-brand-icon" aria-label="Discord">${discordSvg}</span></div>
      <div class="eyebrow">EH ROLEPLAY</div>
      <h1>Einloggen<span>.</span></h1>
      ${configured ? `<a class="button discord-button wide" href="/profile/auth/discord?next=${encodeURIComponent(safeNext)}">${discordSvg}<span>Mit Discord fortfahren</span><span class="button-arrow">→</span></a>` : `<div class="setup-warning"><b>Discord-Login nicht verfügbar</b><span>Die Discord-OAuth-Zugangsdaten sind auf dem Server noch nicht vollständig eingerichtet.</span></div>`}
      ${supportJoinConfigured ? `<p class="login-quiet-note">Beim Login kannst du dem EH-Support-Server direkt beitreten.</p>` : ""}
      <p class="legacy-note">Altes Konto? <a href="/profile/legacy-login">Hier anmelden</a>.</p>
    </div></section>`));
});
app.get("/profile/register", (_req,res) => res.redirect("/profile/login"));
app.get("/profile/legacy-login", (req,res) => res.send(renderPage("Bestehendes Konto anmelden", `<section class="login-wrap"><div class="login-card"><div class="brand-mark large">EH</div><div class="eyebrow">BESTEHENDE KONTEN</div><h1>Mit deinem alten<br><span>Konto anmelden.</span></h1><p>Dieser Login ist nur für Konten gedacht, die vor der Discord-Anmeldung erstellt wurden.</p><form method="post" action="/profile/login"><label>Benutzername<input name="username" autocomplete="username" required maxlength="24"></label><label>Passwort<input type="password" name="password" autocomplete="current-password" required maxlength="200"></label><input type="hidden" name="next" value="${escapeHtml(cleanText(req.query.next,80))}"><button class="button wide">Einloggen</button></form><p class="form-note"><a href="/profile/forgot">Passwort vergessen?</a></p><p class="form-note"><a href="/profile/login">Zur Discord-Anmeldung</a></p></div></section>`)));
app.get("/profile/auth/discord", (req,res) => {
  if (!discordOAuthReady()) return pageMessage(res, "Discord nicht eingerichtet", "Discord-Login ist noch nicht aktiv", "Der Betreiber muss im Hosting die Discord-OAuth-Zugangsdaten hinterlegen und die Callback-URL im Discord Developer Portal eintragen.", 503, `<a class="button" href="/profile/login">Zurück</a>`);
  const state = crypto.randomBytes(32).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const nextPath = safeDiscordNextPath(req.query.next);
  req.session.discordOAuth = { state, verifier, createdAt: Date.now(), next: nextPath };
  const authorize = new URL("https://discord.com/oauth2/authorize");
  const isSupportAssist = /^\/support\/assist\/[A-Za-z0-9_-]{43}$/.test(nextPath);
  const requestedScopes = isSupportAssist ? "identify" : (discordSupportJoinReady() ? "identify guilds.join" : "identify");
  authorize.search = new URLSearchParams({ client_id: DISCORD_CLIENT_ID, redirect_uri: DISCORD_REDIRECT_URI, response_type: "code", scope: requestedScopes, state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
  req.session.save(err => { if (err) return res.status(500).send("OAuth-Sitzung konnte nicht gespeichert werden."); res.redirect(authorize.toString()); });
});
app.get("/profile/auth/discord/callback", loginLimiter, async (req,res) => {
  const pending = req.session.discordOAuth;
  delete req.session.discordOAuth;
  const state = String(req.query.state || "");
  if (!pending || !state || pending.createdAt < Date.now() - 10 * 60 * 1000 || state.length !== pending.state.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(pending.state))) {
    return pageMessage(res, "Anmeldung abgebrochen", "Sicherheitsprüfung fehlgeschlagen", "Die Discord-Anmeldung ist abgelaufen oder konnte nicht bestätigt werden. Bitte starte sie erneut.", 400, `<a class="button" href="/profile/login">Erneut versuchen</a>`);
  }
  if (String(req.query.iss || "") !== "https://discord.com") return pageMessage(res, "Discord-Anmeldung fehlgeschlagen", "Discord-Aussteller konnte nicht bestätigt werden", "Die Rückleitung kam nicht von dem erwarteten Discord-Aussteller. Bitte starte die Anmeldung erneut.", 400, `<a class="button" href="/profile/login">Erneut versuchen</a>`);
  if (req.query.error) return pageMessage(res, "Discord-Anmeldung abgebrochen", "Anmeldung nicht abgeschlossen", "Du hast die Verbindung bei Discord abgebrochen. Es wurden keine Änderungen an deinem Profil vorgenommen.", 400, `<a class="button" href="/profile/login">Erneut versuchen</a>`);
  const code = String(req.query.code || "");
  if (!code || !discordOAuthReady()) return pageMessage(res, "Discord-Anmeldung fehlgeschlagen", "Code fehlt", "Discord hat keinen gültigen Anmeldecode zurückgegeben. Bitte versuche es erneut.", 400, `<a class="button" href="/profile/login">Zur Anmeldung</a>`);
  try {
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
      body: new URLSearchParams({ client_id: DISCORD_CLIENT_ID, client_secret: DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: DISCORD_REDIRECT_URI, code_verifier: pending.verifier }),
      signal: AbortSignal.timeout(10000)
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error("Der Discord-Token konnte nicht bestätigt werden.");
    const userResponse = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    const discordUser = await userResponse.json().catch(() => ({}));
    if (!userResponse.ok || !/^\d{17,22}$/.test(String(discordUser.id || "")) || !discordUser.username) throw new Error("Discord hat kein gültiges Nutzerprofil zurückgegeben.");

    const avatar = discordUser.avatar || null;
    const supportAssistMatch = String(pending.next || '').match(/^\/support\/assist\/([A-Za-z0-9_-]{43})$/);
    if (supportAssistMatch) {
      const supportLink = findSupportLoginLink(supportAssistMatch[1]);
      if (!supportLoginLinkIsValid(supportLink)) {
        return pageMessage(res, 'Support-Link ungültig', 'Support-Link nicht mehr gültig', 'Der Link wurde bereits verwendet, ist abgelaufen oder die Zustimmung wurde widerrufen. Bitte das Support-Team um einen neuen Link.', 410, `<a class="button" href="/profile/login">Zum Login</a>`);
      }
      if (String(discordUser.id) !== supportLink.staff_discord_id) {
        return pageMessage(res, 'Falsches Discord-Konto', 'Mit dem Support-Discord anmelden', 'Dieser Speziallink ist an das Discord-Konto des zuständigen Teammitglieds gebunden. Melde dich mit genau diesem Konto an.', 403, `<a class="button" href="/profile/login">Zum Login</a>`);
      }
      const staffUser = db.prepare("SELECT id,username,discord_id FROM users WHERE discord_id=?").get(String(discordUser.id));
      if (!staffUser) {
        return pageMessage(res, 'EH-Profil erforderlich', 'Zuerst eigenes EH-Profil erstellen', 'Das Teammitglied muss sich zuerst einmal regulär mit Discord bei EH Roleplay anmelden und ein eigenes Profil anlegen.', 403, `<a class="button" href="/profile/login">Eigenes Profil erstellen</a>`);
      }
      db.prepare("UPDATE users SET discord_username=?,discord_global_name=?,discord_avatar=? WHERE id=?")
        .run(cleanText(discordUser.username, 100), cleanText(discordUser.global_name, 100) || null, avatar, staffUser.id);
      return finishDiscordSignIn(req, res, staffUser, pending.next);
    }

    let user = db.prepare("SELECT id,username,discord_id FROM users WHERE discord_id=?").get(String(discordUser.id));
    if (req.session.member) {
      const current = db.prepare("SELECT id,username,discord_id FROM users WHERE id=?").get(req.session.member.id);
      if (!current) return res.redirect("/profile/login");
      if (user && user.id !== current.id) return pageMessage(res, "Discord bereits verbunden", "Dieses Discord-Konto wird schon genutzt", "Dieses Discord-Konto ist bereits mit einem anderen EH-Roleplay-Profil verbunden. Bitte melde dich mit dem zugehörigen Konto an.", 409, `<a class="button" href="/profile">Zurück zum Profil</a>`);
      db.prepare("UPDATE users SET discord_id=?,discord_username=?,discord_global_name=?,discord_avatar=?,auth_provider='discord' WHERE id=?")
        .run(String(discordUser.id), cleanText(discordUser.username, 100), cleanText(discordUser.global_name, 100) || null, avatar, current.id);
      user = { id: current.id, username: current.username };
    } else if (user) {
      db.prepare("UPDATE users SET discord_username=?,discord_global_name=?,discord_avatar=? WHERE id=?")
        .run(cleanText(discordUser.username, 100), cleanText(discordUser.global_name, 100) || null, avatar, user.id);
    } else {
      const username = safeDiscordUsername(discordUser);
      const passwordHash = bcrypt.hashSync(crypto.randomBytes(48).toString("base64"), 12);
      const result = db.prepare("INSERT INTO users(username,password_hash,discord_id,discord_username,discord_global_name,discord_avatar,auth_provider) VALUES(?,?,?,?,?,?,'discord')")
        .run(username, passwordHash, String(discordUser.id), cleanText(discordUser.username, 100), cleanText(discordUser.global_name, 100) || null, avatar);
      user = { id: Number(result.lastInsertRowid), username };
      void sendDiscordLog("Neues EH-Roleplay-Profil", "Ein neues Profil wurde über Discord erstellt.", [{ name: "Discord-Nutzer", value: cleanText(discordUser.global_name || discordUser.username, 100) }]);
    }
    await addUserToSupportGuild(user.id, String(discordUser.id), tokenData.access_token, tokenData.scope);
    return finishDiscordSignIn(req, res, user, pending.next || "/profile");
  } catch (error) {
    console.error("[discord-oauth] Anmeldung fehlgeschlagen:", error.message);
    return pageMessage(res, "Discord-Anmeldung fehlgeschlagen", "Verbindung nicht möglich", "Die Anmeldung bei Discord konnte gerade nicht abgeschlossen werden. Bitte prüfe deine Verbindung und versuche es erneut.", 502, `<a class="button" href="/profile/login">Erneut versuchen</a>`);
  }
});
app.post("/profile/register", (_req,res) => res.redirect(303, "/profile/login"));
app.post("/profile/login", loginLimiter, (req,res) => {
 const username=cleanText(req.body.username,24), password=String(req.body.password||""); const member=db.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(username);
 if(!member||!bcrypt.compareSync(password,member.password_hash)) return pageMessage(res,"Login fehlgeschlagen","Login fehlgeschlagen","Benutzername oder Passwort stimmt nicht.",401,`<a class="button" href="/profile/login">Erneut versuchen</a><p><a href="/profile/forgot">Passwort vergessen?</a></p>`);
 const deviceToken=req.cookies && req.cookies[DEVICE_COOKIE]; if(deviceToken && /^[a-f0-9]{64}$/.test(deviceToken)){ const binding=db.prepare("SELECT user_id FROM device_registrations WHERE device_hash=?").get(hashDeviceToken(deviceToken)); if(binding && binding.user_id!==member.id) return pageMessage(res,"Gerät gebunden","Dieses Gerät ist mit einem anderen Konto verbunden","Ein Browser kann nur an ein Konto gebunden sein.",403); if(!binding) db.prepare("INSERT INTO device_registrations(device_hash,user_id) VALUES(?,?)").run(hashDeviceToken(deviceToken),member.id); } else { const newToken=crypto.randomBytes(32).toString("hex"); db.prepare("INSERT INTO device_registrations(device_hash,user_id) VALUES(?,?)").run(hashDeviceToken(newToken),member.id); res.cookie(DEVICE_COOKIE,newToken,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",maxAge:365*24*60*60*1000,path:"/"}); } req.session.regenerate(err=>{if(err)return res.status(500).send("Session-Fehler");req.session.member={id:member.id,username:member.username};req.session.cookie.maxAge=MEMBER_SESSION_MS;req.session.save(saveError=>{if(saveError)return res.status(500).send("Session konnte nicht gespeichert werden.");res.redirect(safeDiscordNextPath(req.body.next));});});
});
app.post("/profile/logout", (req,res) => { const token=req.cookies && req.cookies[DEVICE_COOKIE]; if(token && /^[a-f0-9]{64}$/.test(token)) db.prepare("DELETE FROM device_registrations WHERE device_hash=?").run(hashDeviceToken(token)); res.clearCookie(DEVICE_COOKIE,{path:"/"}); if(!req.session.member)return res.redirect("/"); req.session.destroy(()=>res.redirect("/")); });
app.get("/profile/forgot", (_req,res)=>res.send(renderPage("Passwort vergessen",`<section class="login-wrap"><div class="login-card"><div class="brand-mark large">EH</div><h1>Passwort <span>zurücksetzen.</span></h1><form method="post" action="/profile/forgot"><label>Verifizierte E-Mail-Adresse<input type="email" name="email" required maxlength="254"></label><button class="button wide">Code senden</button></form><p class="form-note"><a href="/profile/login">Zurück zum Login</a></p></div></section>`)));
app.post("/profile/forgot",loginLimiter,async(req,res)=>{const email=cleanText(req.body.email,254).toLowerCase();const user=db.prepare("SELECT id FROM users WHERE email=? COLLATE NOCASE AND email_verified_at IS NOT NULL").get(email);if(user&&emailConfigured&&process.env.EMAIL_FROM){try{const {code}=createEmailAction({purpose:"password_reset",userId:user.id,email,codeLength:6});await sendCodeEmail(email,code,"EH Roleplay – Passwort zurücksetzen","Du hast das Zurücksetzen deines EH Roleplay Passworts angefordert.");}catch(e){console.error("Reset-Mail fehlgeschlagen:",e.message);return pageMessage(res,"E-Mail nicht verfügbar","E-Mail konnte nicht gesendet werden","Bitte versuche es später erneut.",503);}}return res.send(renderPage("Passwort-Code",`<section class="login-wrap"><div class="login-card"><h1>Code <span>eingeben.</span></h1><p>Falls für diese verifizierte E-Mail ein Konto existiert, wurde ein Code gesendet.</p><form method="post" action="/profile/forgot/verify"><label>E-Mail-Adresse<input type="email" name="email" required value="${escapeHtml(email)}"></label><label>6-stelliger Code<input name="code" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label><label>Neues Passwort<input type="password" name="password" minlength="6" maxlength="50" required></label><label>Neues Passwort bestätigen<input type="password" name="password_confirm" minlength="6" maxlength="50" required></label><button class="button wide">Passwort zurücksetzen</button></form></div></section>`));});
app.post("/profile/forgot/verify",loginLimiter,(req,res)=>{const email=cleanText(req.body.email,254).toLowerCase(),code=String(req.body.code||""),password=String(req.body.password||""),confirm=String(req.body.password_confirm||"");if(password.length<6||password.length>50||password!==confirm)return pageMessage(res,"Passwort prüfen","Passwörter stimmen nicht überein","Beide Passwörter müssen gleich sein und 6–50 Zeichen lang sein.",400);const action=db.prepare("SELECT * FROM email_actions WHERE purpose='password_reset' AND email=? ORDER BY id DESC LIMIT 1").get(email);if(!action||action.expires_at<Math.floor(Date.now()/1000)||action.attempts>=5||!crypto.timingSafeEqual(Buffer.from(action.code_hash),Buffer.from(codeHash(code,"password_reset",email)))){if(action)db.prepare("UPDATE email_actions SET attempts=attempts+1 WHERE id=?").run(action.id);return pageMessage(res,"Code ungültig","Code ungültig oder abgelaufen","Fordere bei Bedarf einen neuen Code an.",400,`<a class="button" href="/profile/forgot">Neuen Code anfordern</a>`);}db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(bcrypt.hashSync(password,12),action.user_id);db.prepare("DELETE FROM email_actions WHERE user_id=? AND purpose IN ('password_reset','password_change')").run(action.user_id);return pageMessage(res,"Passwort geändert","Passwort erfolgreich geändert","Du kannst dich jetzt mit deinem neuen Passwort anmelden.",200,`<a class="button" href="/profile/login">Zum Login</a>`);});
app.post("/profile/password/change",loginLimiter,async(req,res)=>{if(!req.session.member)return res.redirect("/profile/login");const password=String(req.body.password||""),confirm=String(req.body.password_confirm||"");if(password.length<6||password.length>50||password!==confirm)return pageMessage(res,"Passwort prüfen","Passwörter stimmen nicht überein","Beide Passwörter müssen gleich sein und 6–50 Zeichen lang sein.",400,`<a class="button" href="/profile">Zurück</a>`);const user=db.prepare("SELECT email,email_verified_at FROM users WHERE id=?").get(req.session.member.id);if(!user?.email||!user.email_verified_at)return pageMessage(res,"E-Mail bestätigen","Zuerst E-Mail bestätigen","Füge zuerst eine E-Mail hinzu und bestätige sie, bevor du das Passwort änderst.",400,`<a class="button" href="/profile">Zurück</a>`);try{const {code}=createEmailAction({purpose:"password_change",userId:req.session.member.id,email:user.email,payload:{password_hash:bcrypt.hashSync(password,12)},codeLength:4});await sendCodeEmail(user.email,code,"EH Roleplay – Passwortänderung bestätigen","Bestätige die Passwortänderung in deinem EH Roleplay Profil.");return res.send(renderPage("Passwortänderung bestätigen",`<section class="login-wrap"><div class="login-card"><h1>Passwort <span>bestätigen.</span></h1><p>Ein 4-stelliger Code wurde an ${escapeHtml(user.email)} gesendet.</p><form method="post" action="/profile/password/verify"><label>4-stelliger Code<input name="code" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" required></label><button class="button wide">Passwort ändern</button></form></div></section>`));}catch(e){console.error(e.message);return pageMessage(res,"E-Mail fehlgeschlagen","Code konnte nicht gesendet werden","Bitte SMTP-Konfiguration prüfen.",503);}});
app.post("/profile/password/verify",loginLimiter,(req,res)=>{if(!req.session.member)return res.redirect("/profile/login");const user=db.prepare("SELECT email FROM users WHERE id=?").get(req.session.member.id);const code=String(req.body.code||"");const action=user?.email&&db.prepare("SELECT * FROM email_actions WHERE purpose='password_change' AND user_id=? AND email=? ORDER BY id DESC LIMIT 1").get(req.session.member.id,user.email);if(!action||action.expires_at<Math.floor(Date.now()/1000)||action.attempts>=5||!crypto.timingSafeEqual(Buffer.from(action.code_hash),Buffer.from(codeHash(code,"password_change",user.email)))){if(action)db.prepare("UPDATE email_actions SET attempts=attempts+1 WHERE id=?").run(action.id);return pageMessage(res,"Code ungültig","Code ungültig oder abgelaufen","Bitte versuche es erneut.",400,`<a class="button" href="/profile">Zum Profil</a>`);}const payload=JSON.parse(action.payload||"{}");db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(payload.password_hash,req.session.member.id);db.prepare("DELETE FROM email_actions WHERE user_id=? AND purpose='password_change'").run(req.session.member.id);return pageMessage(res,"Passwort geändert","Passwort geändert","Dein neues Passwort ist jetzt aktiv.",200,`<a class="button" href="/profile">Zum Profil</a>`);});
app.post("/profile/email/add",loginLimiter,async(req,res)=>{if(!req.session.member)return res.redirect("/profile/login");const email=cleanText(req.body.email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return pageMessage(res,"E-Mail ungültig","E-Mail-Adresse prüfen","Bitte eine gültige Adresse eingeben.",400);if(db.prepare("SELECT 1 FROM users WHERE email=? COLLATE NOCASE AND id<>?").get(email,req.session.member.id))return pageMessage(res,"E-Mail vergeben","E-Mail bereits verwendet","Diese Adresse gehört bereits zu einem Konto.",409);try{const {code}=createEmailAction({purpose:"email_verify_existing",userId:req.session.member.id,email,codeLength:4});await sendCodeEmail(email,code,"EH Roleplay – E-Mail bestätigen","Bestätige diese E-Mail-Adresse für dein bestehendes Konto.");return res.send(renderPage("E-Mail bestätigen",`<section class="login-wrap"><div class="login-card"><h1>E-Mail <span>bestätigen.</span></h1><p>Ein 4-stelliger Code wurde an ${escapeHtml(email)} gesendet.</p><form method="post" action="/profile/email/add/verify"><input type="hidden" name="email" value="${escapeHtml(email)}"><label>4-stelliger Code<input name="code" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" required></label><button class="button wide">E-Mail bestätigen</button></form></div></section>`));}catch(e){console.error(e.message);return pageMessage(res,"E-Mail fehlgeschlagen","Code konnte nicht gesendet werden","Bitte SMTP-Konfiguration prüfen.",503);}});
app.post("/profile/email/add/verify",loginLimiter,(req,res)=>{if(!req.session.member)return res.redirect("/profile/login");const email=cleanText(req.body.email,254).toLowerCase(),code=String(req.body.code||"");const action=db.prepare("SELECT * FROM email_actions WHERE purpose='email_verify_existing' AND user_id=? AND email=? ORDER BY id DESC LIMIT 1").get(req.session.member.id,email);if(!action||action.expires_at<Math.floor(Date.now()/1000)||action.attempts>=5||!crypto.timingSafeEqual(Buffer.from(action.code_hash),Buffer.from(codeHash(code,"email_verify_existing",email)))){if(action)db.prepare("UPDATE email_actions SET attempts=attempts+1 WHERE id=?").run(action.id);return pageMessage(res,"Code ungültig","Code ungültig oder abgelaufen","Bitte fordere einen neuen Code an.",400,`<a class="button" href="/profile">Zum Profil</a>`);}try{db.prepare("UPDATE users SET email=?,email_verified_at=CURRENT_TIMESTAMP WHERE id=?").run(email,req.session.member.id);db.prepare("DELETE FROM email_actions WHERE user_id=? AND purpose='email_verify_existing'").run(req.session.member.id);return res.redirect("/profile");}catch(e){return pageMessage(res,"E-Mail vergeben","E-Mail bereits verwendet","Diese E-Mail-Adresse gehört bereits einem anderen Konto.",409);}});
app.post("/profile/email/change",loginLimiter,async(req,res)=>{if(!req.session.member)return res.redirect("/profile/login");const email=cleanText(req.body.email,254).toLowerCase();const user=db.prepare("SELECT email,email_verified_at FROM users WHERE id=?").get(req.session.member.id);if(!user?.email||!user.email_verified_at)return pageMessage(res,"E-Mail nicht bestätigt","Bitte zuerst E-Mail bestätigen","Für eine sichere Änderung muss zuerst eine verifizierte alte E-Mail-Adresse hinterlegt sein.",400,`<a class="button" href="/profile">Zurück</a>`);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return pageMessage(res,"E-Mail ungültig","E-Mail-Adresse prüfen","Bitte eine gültige Adresse eingeben.",400);if(email===user.email.toLowerCase())return pageMessage(res,"Keine Änderung","Das ist deine aktuelle E-Mail","Gib eine andere Adresse ein.",400);if(db.prepare("SELECT 1 FROM users WHERE email=? COLLATE NOCASE").get(email))return pageMessage(res,"E-Mail vergeben","E-Mail bereits verwendet","Diese Adresse gehört bereits zu einem Konto.",409);try{const {code}=createEmailAction({purpose:"email_change_old",userId:req.session.member.id,email:user.email,payload:{new_email:email},codeLength:6});await sendCodeEmail(user.email,code,"EH Roleplay – E-Mail-Änderung bestätigen","Bestätige die Änderung deiner E-Mail-Adresse. Wenn du das nicht warst, ignoriere diese Nachricht.");return res.send(renderPage("E-Mail ändern",`<section class="login-wrap"><div class="login-card"><h1>Alte E-Mail <span>bestätigen.</span></h1><p>Ein 6-stelliger Code wurde an deine bisherige Adresse gesendet.</p><form method="post" action="/profile/email/change/verify-old"><label>6-stelliger Code<input name="code" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label><button class="button wide">Weiter</button></form></div></section>`));}catch(e){console.error(e.message);return pageMessage(res,"E-Mail fehlgeschlagen","Code konnte nicht gesendet werden","Bitte SMTP-Konfiguration prüfen.",503);}});
app.post("/profile/email/change/verify-old",loginLimiter,async(req,res)=>{if(!req.session.member)return res.redirect("/profile/login");const user=db.prepare("SELECT email FROM users WHERE id=?").get(req.session.member.id);const code=String(req.body.code||"");const action=user?.email&&db.prepare("SELECT * FROM email_actions WHERE purpose='email_change_old' AND user_id=? AND email=? ORDER BY id DESC LIMIT 1").get(req.session.member.id,user.email);if(!action||action.expires_at<Math.floor(Date.now()/1000)||action.attempts>=5||!crypto.timingSafeEqual(Buffer.from(action.code_hash),Buffer.from(codeHash(code,"email_change_old",user.email)))){if(action)db.prepare("UPDATE email_actions SET attempts=attempts+1 WHERE id=?").run(action.id);return pageMessage(res,"Code ungültig","Code ungültig oder abgelaufen","Bitte starte die E-Mail-Änderung erneut.",400,`<a class="button" href="/profile">Zum Profil</a>`);}const {new_email}=JSON.parse(action.payload||"{}");if(!new_email||db.prepare("SELECT 1 FROM users WHERE email=? COLLATE NOCASE").get(new_email))return pageMessage(res,"E-Mail nicht verfügbar","Neue Adresse nicht verfügbar","Diese Adresse wurde bereits registriert.",409);try{const {code:newCode}=createEmailAction({purpose:"email_change_new",userId:req.session.member.id,email:new_email,payload:{old_email:user.email},codeLength:6});await sendCodeEmail(new_email,newCode,"EH Roleplay – Neue E-Mail bestätigen","Bestätige diese neue E-Mail-Adresse, um die Änderung abzuschließen.");return res.send(renderPage("Neue E-Mail bestätigen",`<section class="login-wrap"><div class="login-card"><h1>Neue E-Mail <span>bestätigen.</span></h1><p>Ein 6-stelliger Code wurde an ${escapeHtml(new_email)} gesendet. Die alte Adresse bleibt aktiv, bis du diesen Code bestätigst.</p><form method="post" action="/profile/email/change/verify-new"><input type="hidden" name="email" value="${escapeHtml(new_email)}"><label>6-stelliger Code<input name="code" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label><button class="button wide">E-Mail ändern</button></form></div></section>`));}catch(e){console.error(e.message);return pageMessage(res,"E-Mail fehlgeschlagen","Bestätigungsmail konnte nicht gesendet werden","Bitte versuche es später erneut.",503);}});
app.post("/profile/email/change/verify-new",loginLimiter,(req,res)=>{if(!req.session.member)return res.redirect("/profile/login");const email=cleanText(req.body.email,254).toLowerCase(),code=String(req.body.code||"");const action=db.prepare("SELECT * FROM email_actions WHERE purpose='email_change_new' AND user_id=? AND email=? ORDER BY id DESC LIMIT 1").get(req.session.member.id,email);if(!action||action.expires_at<Math.floor(Date.now()/1000)||action.attempts>=5||!crypto.timingSafeEqual(Buffer.from(action.code_hash),Buffer.from(codeHash(code,"email_change_new",email)))){if(action)db.prepare("UPDATE email_actions SET attempts=attempts+1 WHERE id=?").run(action.id);return pageMessage(res,"Code ungültig","Code ungültig oder abgelaufen","Bitte starte die E-Mail-Änderung erneut.",400,`<a class="button" href="/profile">Zum Profil</a>`);}try{db.prepare("UPDATE users SET email=?,email_verified_at=CURRENT_TIMESTAMP WHERE id=?").run(email,req.session.member.id);db.prepare("DELETE FROM email_actions WHERE user_id=? AND purpose LIKE 'email_change_%'").run(req.session.member.id);return res.redirect("/profile");}catch(e){return pageMessage(res,"E-Mail vergeben","E-Mail bereits verwendet","Diese Adresse gehört bereits einem anderen Konto.",409);}});
// Special staff link: the assigned supporter must authenticate with their own linked Discord account.
app.get("/support/assist/:token", loginLimiter, (req,res) => {
  const token = String(req.params.token || '');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return pageMessage(res, 'Support-Link ungültig', 'Link nicht gefunden', 'Dieser Support-Link ist ungültig.', 404);
  const link = findSupportLoginLink(token);
  if (!supportLoginLinkIsValid(link)) return pageMessage(res, 'Support-Link abgelaufen', 'Link nicht mehr gültig', 'Der Link wurde bereits verwendet, ist abgelaufen oder die Freigabe wurde widerrufen. Bitte fordere im Ticket einen neuen Link an.', 410);
  if (!req.session.member) return res.redirect(`/profile/auth/discord?next=${encodeURIComponent(req.originalUrl)}`);
  const staff = db.prepare('SELECT id,username,discord_id FROM users WHERE id=?').get(req.session.member.id);
  if (!staff || staff.discord_id !== link.staff_discord_id) {
    return pageMessage(res, 'Falsches Konto', 'Bitte mit deinem Support-Discord anmelden', 'Der Speziallink ist an das Discord-Konto des Teammitglieds gebunden, das das Ticket geclaimt hat. Melde dich mit diesem EH-Konto an oder nutze ein separates Browser-Profil.', 403, `<form method="post" action="/profile/logout"><button class="button">Zum Konto wechseln</button></form>`);
  }
  const nonce = crypto.randomBytes(24).toString('hex');
  req.session.supportAssistNonce = nonce;
  req.session.save(error => {
    if (error) return res.status(500).send('Die Support-Anfrage konnte nicht vorbereitet werden.');
    res.setHeader('Cache-Control', 'no-store, private');
    return res.send(renderPage('Support-Modus starten', `<section class="login-wrap"><div class="login-card"><div class="brand-mark large">EH</div><h1>Support-Modus <span>starten.</span></h1><p>Du öffnest das EH-Profil von <b>${escapeHtml(link.target_username)}</b> mit ausdrücklicher Zustimmung. Die Sitzung ist nur lesend und endet spätestens nach 15 Minuten.</p><div class="setup-warning"><b>Nur Supportansicht</b><span>Server und Profildaten ansehen ist möglich. Änderungen, Löschungen und Kontoeinstellungen sind gesperrt. Dein eigener Team-Login bleibt danach erhalten.</span></div><form method="post" action="/support/assist/${encodeURIComponent(token)}/redeem"><input type="hidden" name="nonce" value="${nonce}"><button class="button wide">Support-Modus starten</button></form><p class="form-note"><a href="/profile">Abbrechen und zum eigenen Profil</a></p></div></section>`));
  });
});
app.post("/support/assist/:token/redeem", loginLimiter, (req,res) => {
  const token = String(req.params.token || '');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const postedNonce = String(req.body.nonce || '');
  const sessionNonce = String(req.session.supportAssistNonce || '');
  delete req.session.supportAssistNonce;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !sessionNonce || postedNonce.length !== sessionNonce.length || !crypto.timingSafeEqual(Buffer.from(postedNonce), Buffer.from(sessionNonce))) {
    return pageMessage(res, 'Anfrage ungültig', 'Bitte erneut öffnen', 'Die Sicherheitsprüfung ist fehlgeschlagen. Öffne den Support-Link erneut.', 400);
  }
  if (!req.session.member) return res.redirect(`/profile/auth/discord?next=${encodeURIComponent(`/support/assist/${token}`)}`);
  const staff = db.prepare('SELECT id,username,discord_id FROM users WHERE id=?').get(req.session.member.id);
  const link = findSupportLoginLink(token);
  if (!supportLoginLinkIsValid(link) || !staff || staff.discord_id !== link.staff_discord_id) {
    return pageMessage(res, 'Support-Link nicht gültig', 'Zugriff nicht möglich', 'Der Link ist abgelaufen, wurde widerrufen oder du bist nicht das zuständige Teammitglied.', 403);
  }
  const now = Date.now();
  const sessionExpiresAt = Math.min(now + 15 * 60 * 1000, Date.parse(link.grant_expires_at));
  const consume = db.transaction(() => {
    const result = db.prepare(`UPDATE support_impersonation_links SET used_at=CURRENT_TIMESTAMP
      WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at=?
      AND EXISTS (
        SELECT 1 FROM support_profile_access_requests r
        JOIN support_tickets t ON t.id=r.ticket_id
        WHERE r.id=support_impersonation_links.request_id
          AND r.ticket_id=support_impersonation_links.ticket_id
          AND r.status='approved' AND r.expires_at>?
          AND r.staff_discord_id=support_impersonation_links.staff_discord_id
          AND r.owner_discord_id=(SELECT discord_id FROM users WHERE id=support_impersonation_links.target_user_id)
          AND t.status='open' AND t.claimed_by=support_impersonation_links.staff_discord_id
          AND t.user_id=r.owner_discord_id
      )`).run(link.id, link.expires_at, new Date().toISOString());
    if (result.changes !== 1) return false;
    db.prepare(`INSERT INTO support_impersonation_audit(ticket_id,request_id,staff_discord_id,target_user_id,action,details)
      VALUES(?,?,?,?, 'started', 'Einmaliger Support-Link eingelöst; schreibgeschützte Sitzung')`)
      .run(link.ticket_id, link.request_id, link.staff_discord_id, link.target_user_id);
    return true;
  });
  if (!consume()) return pageMessage(res, 'Support-Link verwendet', 'Link nicht mehr gültig', 'Dieser Link kann nur einmal verwendet werden. Bitte fordere im Ticket einen neuen an.', 410);
  const supportContext = {
    ticketId: link.ticket_id,
    requestId: link.request_id,
    linkId: link.id,
    staffDiscordId: staff.discord_id,
    staffMember: { id: staff.id, username: staff.username },
    targetUserId: link.target_user_id,
    targetUsername: link.target_username,
    expiresAt: sessionExpiresAt
  };
  // Rotate the session identifier when changing into support mode.
  req.session.regenerate(error => {
    if (error) return res.status(500).send('Die Support-Sitzung konnte nicht gestartet werden.');
    req.session.supportImpersonation = supportContext;
    req.session.member = { id: link.target_user_id, username: link.target_username };
    req.session.cookie.maxAge = Math.max(1000, sessionExpiresAt - Date.now());
    req.session.save(saveError => {
      if (saveError) return res.status(500).send('Die Support-Sitzung konnte nicht gespeichert werden.');
      res.setHeader('Cache-Control', 'no-store, private');
      return res.redirect('/profile');
    });
  });
});
app.post("/support/assist/exit", (req,res) => {
  const mode = req.session.supportImpersonation;
  if (!mode) return res.redirect('/profile');
  db.prepare(`INSERT INTO support_impersonation_audit(ticket_id,request_id,staff_discord_id,target_user_id,action,details)
    VALUES(?,?,?,?, 'ended', 'Support-Sitzung manuell beendet')`)
    .run(mode.ticketId, mode.requestId, mode.staffDiscordId, mode.targetUserId);
  const staff = db.prepare('SELECT id,username,discord_id FROM users WHERE id=?').get(mode.staffMember.id);
  delete req.session.supportImpersonation;
  delete req.session.supportAssistNonce;
  if (!staff || staff.discord_id !== mode.staffDiscordId) {
    delete req.session.member;
    return req.session.save(() => res.redirect('/profile/login'));
  }
  return req.session.regenerate(error => {
    if (error) return res.status(500).send('Sitzung konnte nicht wiederhergestellt werden.');
    req.session.member = { id: staff.id, username: staff.username };
    req.session.cookie.maxAge = MEMBER_SESSION_MS;
    return req.session.save(saveError => saveError ? res.status(500).send('Sitzung konnte nicht gespeichert werden.') : res.redirect('/profile'));
  });
});

function clearPendingPremiumFlow(req) {
  delete req.session.pendingPremium;
  delete req.session.pendingPremiumServerId;
}

function getPendingPremiumCode(req) {
  const pending = req.session.pendingPremium;
  if (!pending || Number(pending.userId) !== Number(req.session.member?.id) || Number(pending.expiresAt) < Date.now()) {
    clearPendingPremiumFlow(req);
    return null;
  }
  const code = db.prepare("SELECT id,code_suffix,duration_seconds,redeemed_at,revoked_at FROM premium_codes WHERE id=?").get(Number(pending.codeId));
  if (!code || code.redeemed_at || code.revoked_at) {
    clearPendingPremiumFlow(req);
    return null;
  }
  return code;
}

function premiumServerCard(server, premium = null) {
  const frameKey = premium && PREMIUM_FRAMES[premium.frame_key] ? premium.frame_key : null;
  const frame = frameKey ? PREMIUM_FRAMES[frameKey] : null;
  const expiry = premium?.expires_at ? `Gültig bis ${new Date(premium.expires_at*1000).toLocaleDateString("de-DE")}` : premium ? "Unbefristet aktiv" : "Noch nicht aktiviert";
  return `<article class="premium-hub-server ${frame?frame.className:""}">
    ${frameKey ? premiumCardDecoration(frameKey) : ""}
    <div class="premium-hub-server-head"><div class="premium-hub-server-logo">${server.logo_path?`<img src="${escapeHtml(server.logo_path)}" alt="">`:`<span>${escapeHtml(server.name.slice(0,1).toUpperCase())}</span>`}</div><div class="premium-hub-server-copy"><strong>${escapeHtml(server.name)}</strong><small>${escapeHtml(expiry)}</small></div>${premium?'<span class="badge premium-badge">✦ Premium</span>':'<span class="status-pill status-pending">Nicht aktiv</span>'}</div>
    ${premium?`<form class="premium-frame-form" method="post" action="/premium/frame"><input type="hidden" name="server_id" value="${server.id}"><label>Server-Rahmen<select name="frame_key">${Object.entries(PREMIUM_FRAMES).map(([key,item])=>`<option value="${key}" ${premium.frame_key===key?"selected":""}>${escapeHtml(item.label)} – ${escapeHtml(item.description)}</option>`).join("")}</select></label><button class="button secondary small">Rahmen speichern</button></form>`:`<p class="form-note">Für diesen Server ist noch kein Premium aktiv.</p>`}
    <a class="text-link" href="/server/${server.id}">Server ansehen →</a></article>`;
}

app.get("/premium", (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login?next=/premium");
  const owned = db.prepare("SELECT id,name,status,logo_path FROM servers WHERE owner_user_id=? ORDER BY created_at DESC").all(req.session.member.id);
  const pendingCode = getPendingPremiumCode(req);
  let step = String(req.query.step || (pendingCode ? (req.session.pendingPremiumServerId ? "design" : "server") : "code"));
  if (!pendingCode) step = "code";
  if (step === "design" && !req.session.pendingPremiumServerId) step = "server";
  const selectedServer = req.session.pendingPremiumServerId
    ? owned.find(server => Number(server.id) === Number(req.session.pendingPremiumServerId))
    : null;
  if (step === "design" && !selectedServer) { delete req.session.pendingPremiumServerId; step = "server"; }

  const activePremium = owned.filter(server => getActiveServerPremium(server.id));
  const activeCards = activePremium.map(server => premiumServerCard(server, getActiveServerPremium(server.id))).join("");
  const frames = Object.entries(PREMIUM_FRAMES).map(([key,item]) => `<label class="premium-design-option"><input type="radio" name="frame_key" value="${key}" ${key==='aurora'?'checked':''}><span class="premium-design-preview ${item.className}">${premiumCardDecoration(key)}<b>${escapeHtml(item.label)}</b></span><small>${escapeHtml(item.description)}</small></label>`).join("");
  const blueHero = `<section class="premium-landing-hero"><div class="premium-hero-orb premium-orb-one"></div><div class="premium-hero-orb premium-orb-two"></div><div class="premium-landing-copy"><span class="premium-kicker">EH ROLEPLAY EXCLUSIVE</span><h1>Dein Server.<br><span>Dein Auftritt.</span></h1><p>Schalte Premium frei und gib deiner Community einen eigenen Look.</p></div><div class="premium-step-indicator"><span class="${step==='code'?'active':''}">01 <small>Code</small></span><i></i><span class="${step==='server'?'active':''}">02 <small>Server</small></span><i></i><span class="${step==='design'?'active':''}">03 <small>Design</small></span></div></section>`;

  let flow = "";
  if (step === "code") {
    flow = `<section class="premium-flow-card premium-slide-up"><div class="premium-flow-icon">✦</div><div><span class="premium-step-label">SCHRITT 1 VON 3</span><h2>Premium-Code einlösen</h2><p>Gib deinen persönlichen EH-Premium-Code ein. Danach wählst du den Server und deinen Rahmen.</p></div>
      <form class="premium-code-entry" method="post" action="/premium/redeem"><label for="premium-code-input">Dein Premium-Code</label><div class="premium-code-entry-row"><input id="premium-code-input" name="code" required minlength="8" maxlength="60" autocomplete="off" placeholder="EHRP-XXXX-XXXX-XXXX-XXXX"><button class="button" type="submit">Code einlösen <span>→</span></button></div><small>Der Code wird erst nach erfolgreicher Prüfung für einen deiner eigenen Server aktiviert.</small></form></section>`;
  } else if (step === "server") {
    const options = owned.map(server => `<label class="premium-server-option"><input type="radio" name="server_id" value="${server.id}" required><span class="premium-option-logo">${server.logo_path?`<img src="${escapeHtml(server.logo_path)}" alt="">`:escapeHtml(server.name.slice(0,1).toUpperCase())}</span><span class="premium-option-copy"><strong>${escapeHtml(server.name)}</strong><small>${server.status==='approved'?'Öffentlich gelistet':server.status==='pending'?'In Prüfung':'Nicht öffentlich'}</small></span><span class="premium-option-check">✓</span></label>`).join("");
    flow = `<section class="premium-flow-card premium-slide-up"><div class="premium-flow-icon">✓</div><span class="premium-step-label">SCHRITT 2 VON 3</span><h2>Code gültig – wähle deinen Server</h2><p>Dein Premium-Code wurde erkannt. Für welchen deiner Server möchtest du ihn verwenden?</p>${owned.length?`<form method="post" action="/premium/select-server" class="premium-server-select-form"><div class="premium-server-options">${options}</div><button class="button wide" type="submit">Diesen Server auswählen →</button></form>`:`<div class="empty compact"><p>Du musst zuerst einen Server in deinem Profil eintragen.</p><a class="button" href="/submit">Server eintragen</a></div>`}<a class="text-link premium-back-link" href="/premium/cancel">Abbrechen</a></section>`;
  } else {
    flow = `<section class="premium-flow-card premium-design-flow premium-slide-up"><div class="premium-design-server"><span class="premium-step-label">SCHRITT 3 VON 3</span><h2>Wähle deinen Premium-Stil</h2><p>Premium wird für <strong>${escapeHtml(selectedServer.name)}</strong> aktiviert. Du kannst den Rahmen später jederzeit ändern.</p></div><form method="post" action="/premium/activate" class="premium-design-form"><div class="premium-design-grid">${frames}</div><button class="button wide" type="submit">Premium für ${escapeHtml(selectedServer.name)} aktivieren</button></form><a class="text-link premium-back-link" href="/premium?step=server">← Anderen Server auswählen</a></section>`;
  }

  const feedback = req.query.redeemed ? '<div class="notice success premium-feedback"><strong>Premium ist aktiv!</strong><p>Dein Server hat jetzt seinen neuen Premium-Auftritt.</p></div>' : req.query.saved ? '<div class="notice success premium-feedback">Dein Premium-Rahmen wurde gespeichert.</div>' : '';
  const manage = activeCards ? `<section class="premium-active-section"><div class="section-heading"><h2>Deine aktiven Premium-Server</h2></div><div class="premium-active-grid">${activeCards}</div></section>` : '';
  const errorNote = req.query.invalid ? '<p class="premium-inline-error">Der Code ist ungültig, bereits verwendet oder nicht mehr verfügbar. Bitte prüfe ihn erneut.</p>' : '';
  res.send(renderPage("Premium Hub", `${feedback}${blueHero}${errorNote}${flow}${manage}`, "premium"));
});

app.post("/premium/redeem", loginLimiter, requireUnbanned, (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login?next=/premium");
  const code = cleanText(req.body.code,60);
  if (!/^[A-Za-z0-9\s-]{8,60}$/.test(code)) { clearPendingPremiumFlow(req); return res.redirect("/premium?invalid=1"); }
  const codeRow = db.prepare("SELECT id FROM premium_codes WHERE code_hash=? AND redeemed_at IS NULL AND revoked_at IS NULL").get(premiumCodeHash(code));
  if (!codeRow) { clearPendingPremiumFlow(req); return res.redirect("/premium?invalid=1"); }
  req.session.pendingPremium = { codeId: Number(codeRow.id), userId: Number(req.session.member.id), expiresAt: Date.now() + 15 * 60 * 1000 };
  delete req.session.pendingPremiumServerId;
  res.redirect("/premium?step=server");
});

app.post("/premium/select-server", requireUnbanned, (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login?next=/premium");
  if (!getPendingPremiumCode(req)) return res.redirect("/premium?invalid=1");
  const serverId = Number(req.body.server_id);
  const server = db.prepare("SELECT id FROM servers WHERE id=? AND owner_user_id=?").get(serverId,req.session.member.id);
  if (!server) return res.status(403).send(renderPage("Premium", '<div class="notice error"><h2>Dieser Server gehört nicht zu deinem EH-Konto.</h2><a class="button" href="/premium?step=server">Zurück</a></div>'));
  req.session.pendingPremiumServerId = serverId;
  res.redirect("/premium?step=design");
});

app.post("/premium/activate", loginLimiter, requireUnbanned, (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login?next=/premium");
  const codeRow = getPendingPremiumCode(req);
  const serverId = Number(req.session.pendingPremiumServerId);
  const server = db.prepare("SELECT id,name FROM servers WHERE id=? AND owner_user_id=?").get(serverId,req.session.member.id);
  const frameKey = cleanText(req.body.frame_key,30);
  if (!codeRow || !server || !PREMIUM_FRAMES[frameKey]) return res.redirect("/premium?invalid=1");
  const now = Math.floor(Date.now()/1000);
  const existing = db.prepare("SELECT * FROM server_premium WHERE server_id=?").get(serverId);
  const activeExisting = existing && (existing.expires_at === null || Number(existing.expires_at)>now);
  const durationSeconds = Number.isSafeInteger(Number(codeRow.duration_seconds)) && Number(codeRow.duration_seconds) >= 0 ? Number(codeRow.duration_seconds) : 0;
  const startsAt = activeExisting ? Number(existing.starts_at) : now;
  const startAtForDuration = activeExisting && existing.expires_at !== null ? Math.max(now,Number(existing.expires_at)) : now;
  const expiresAt = activeExisting && existing.expires_at === null ? null : durationSeconds === 0 ? null : startAtForDuration + durationSeconds;
  const tx = db.transaction(() => {
    const claimed = db.prepare("UPDATE premium_codes SET redeemed_by_user_id=?,redeemed_server_id=?,redeemed_at=CURRENT_TIMESTAMP WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL").run(req.session.member.id,serverId,codeRow.id);
    if (!claimed.changes) throw new Error("CODE_ALREADY_REDEEMED");
    db.prepare(`INSERT INTO server_premium(server_id,starts_at,expires_at,frame_key,premium_code_id,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(server_id) DO UPDATE SET starts_at=excluded.starts_at,expires_at=excluded.expires_at,frame_key=excluded.frame_key,premium_code_id=excluded.premium_code_id,updated_at=CURRENT_TIMESTAMP`).run(serverId,startsAt,expiresAt,frameKey,codeRow.id);
  });
  try { tx(); } catch (error) { console.error("[premium] Einlösung fehlgeschlagen",error.message); clearPendingPremiumFlow(req); return res.redirect("/premium?invalid=1"); }
  console.info("[premium] Code eingelöst",{serverId,userId:req.session.member.id,durationSeconds,frameKey});
  clearPendingPremiumFlow(req);
  res.redirect("/premium?redeemed=1");
});

app.get("/premium/cancel", (req,res) => {
  clearPendingPremiumFlow(req);
  res.redirect("/premium");
});

app.post("/premium/frame", requireUnbanned, (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login?next=/premium");
  const serverId = Number(req.body.server_id), frameKey = cleanText(req.body.frame_key,30);
  if (!PREMIUM_FRAMES[frameKey]) return res.status(400).send("Ungültiger Premium-Rahmen.");
  const server = db.prepare("SELECT id FROM servers WHERE id=? AND owner_user_id=?").get(serverId,req.session.member.id);
  const premium = getActiveServerPremium(serverId);
  if (!server || !premium) return res.status(403).send("Für diesen Server ist kein aktives Premium verfügbar.");
  db.prepare("UPDATE server_premium SET frame_key=?,updated_at=CURRENT_TIMESTAMP WHERE server_id=?").run(frameKey,serverId);
  res.redirect("/premium?saved=1");
});

app.get("/profile", (req,res) => {
 if(!req.session.member)return res.redirect("/profile/login");
 const member=db.prepare("SELECT id,username,email,email_verified_at,discord_id,discord_username,discord_global_name,discord_avatar,auth_provider,upvote_reminders FROM users WHERE id=?").get(req.session.member.id);
 if(!member)return res.redirect("/profile/login");
 const server=db.prepare("SELECT * FROM servers WHERE owner_user_id=? ORDER BY created_at DESC LIMIT 1").get(req.session.member.id);
 const serverPremium = server ? getActiveServerPremium(server.id) : null;
 const serverPremiumFrame = serverPremium ? (PREMIUM_FRAMES[serverPremium.frame_key] || PREMIUM_FRAMES.aurora) : null;
 const remaining=server?.last_user_edit_at ? Math.max(0,7200-Math.floor(Date.now()/1000-server.last_user_edit_at)):0;
 const timeText=remaining?`${Math.floor(remaining/3600)} Std. ${Math.floor((remaining%3600)/60)} Min.`:"Jetzt möglich";
 const displayName=member.discord_global_name || member.discord_username || member.username;
 const avatar=member.discord_id && member.discord_avatar ? discordAvatarUrl({id:member.discord_id,avatar:member.discord_avatar}) : null;
 const identity = member.discord_id
   ? `<div class="hub-identity"><div class="discord-avatar">${avatar?`<img src="${escapeHtml(avatar)}" alt="">`:`<span>${escapeHtml(displayName.slice(0,1).toUpperCase())}</span>`}</div><div class="hub-identity-copy"><strong>${escapeHtml(displayName)}</strong><span>@${escapeHtml(member.discord_username||member.username)}</span></div><span class="hub-connected"><i></i> Discord verbunden</span></div>`
   : `<div class="hub-identity"><div class="discord-avatar avatar-placeholder">EH</div><div class="hub-identity-copy"><strong>${escapeHtml(displayName)}</strong><span>Altes EH-Konto</span></div><a class="button small" href="/profile/auth/discord">Discord verbinden</a></div>`;
 const supportMode = req.session.supportImpersonation || null;
 const serverActions = server ? (supportMode
   ? `<a class="button small secondary" href="/profile/server/${server.id}/edit">Server ansehen</a>`
   : `${remaining===0?`<a class="button small" href="/profile/server/${server.id}/edit">Bearbeiten</a>`:`<span class="hub-edit-lock">In ${timeText}</span>`}<form method="post" action="/profile/server/${server.id}/delete" onsubmit="return confirm('Server wirklich entfernen?')"><button class="button ghost small">Entfernen</button></form>`
 ) : '';
 const serverPanel = server
   ? `<article class="hub-server-card${serverPremiumFrame ? ` premium-server-card ${serverPremiumFrame.className}` : ""}"><div class="hub-server-main"><div class="hub-server-mark">${server.logo_path?`<img src="${escapeHtml(server.logo_path)}" alt="">`:`<span>EH</span>`}</div><div class="hub-server-copy"><strong>${escapeHtml(server.name)} ${serverPremium?'<span class="badge premium-badge">✦ Premium</span>':''}</strong><span class="status-pill status-${escapeHtml(server.status)}">${server.status==="approved"?"Freigegeben":server.status==="pending"?"In Prüfung":server.status==="rejected"?"Abgelehnt":"Ausgeblendet"}</span><small>${escapeHtml(server.description.slice(0,125))}${server.description.length>125?"…":""}</small></div></div><div class="hub-server-actions">${serverActions}</div></article>${renderDiscordIntegrationPanel(server, supportMode)}`
   : `<div class="hub-empty"><div class="hub-empty-icon">＋</div><div><strong>Noch kein Server eingetragen</strong></div>${supportMode ? '' : '<a class="button small" href="/submit">Server eintragen →</a>'}</div>`;
 const profileActions = supportMode ? `<span class="hub-connected">Schreibgeschützte Ansicht</span>` : `<a class="button secondary small" href="/premium">✦ Premium Hub</a><a class="button secondary small" href="/submit">+ Server eintragen</a><form method="post" action="/profile/logout"><button class="button ghost small">Abmelden</button></form>`;
 res.send(renderPage("Dein Profil", `<section class="profile-hub">
   <div class="profile-hub-head"><div><div class="eyebrow">${supportMode ? 'SUPPORT-ANSICHT' : 'MEIN BEREICH'}</div><h1>Hi ${escapeHtml(displayName)}<span>.</span></h1></div><div class="profile-hub-actions">${profileActions}</div></div>
   <section class="hub-account-card">${identity}</section>
   ${!supportMode ? `<section class="hub-account-card upvote-reminder-card"><div><strong>Upvote-Erinnerung per Discord-DM</strong><small>Erhalte eine Direktnachricht, sobald du wieder abstimmen kannst.</small></div><form method="post" action="/profile/settings/upvote-reminders"><label class="reminder-toggle"><input type="checkbox" name="enabled" ${member.upvote_reminders ? 'checked' : ''} ${member.discord_id ? '' : 'disabled'}><span>Aktiv</span></label><button class="button small secondary">Speichern</button></form>${member.discord_id ? '' : '<small>Verbinde zuerst Discord, um Erinnerungen zu erhalten.</small>'}</section>` : ''}
   <section class="hub-server-section"><div class="hub-section-head"><div><h2>Dein Server</h2></div></div>${serverPanel}</section>
 </section>`, "profile", supportMode));
});
app.post("/profile/settings/upvote-reminders", (req,res) => {
  if (!req.session.member) return res.redirect("/profile/login");
  const user = db.prepare("SELECT discord_id FROM users WHERE id=?").get(req.session.member.id);
  if (!user?.discord_id) return res.redirect("/profile");
  const enabled = req.body.enabled === "on" ? 1 : 0;
  db.prepare("UPDATE users SET upvote_reminders=? WHERE id=?").run(enabled, req.session.member.id);
  res.redirect("/profile");
});

app.get("/profile/server/:id/edit", (req,res) => {
 if(!req.session.member)return res.redirect("/profile/login"); const server=db.prepare("SELECT * FROM servers WHERE id=? AND owner_user_id=?").get(Number(req.params.id),req.session.member.id); if(!server)return res.status(404).send(renderPage("Nicht gefunden",`<div class="notice"><h1>Server nicht gefunden</h1><a class="button" href="/profile">Zurück zum Profil</a></div>`, "", req.session.supportImpersonation));
 const readOnly = Boolean(req.session.supportImpersonation);
 const left=server.last_user_edit_at?Math.max(0,7200-Math.floor(Date.now()/1000-server.last_user_edit_at)):0;if(left && !readOnly)return res.redirect("/profile");
 const options=(items,selected)=>items.map(x=>`<option ${x===selected?'selected':''}>${escapeHtml(x)}</option>`).join("");
 const ro = readOnly ? 'readonly' : '';
 const dis = readOnly ? 'disabled' : '';
 res.send(renderPage("Server ansehen",`<section class="page-intro"><h1>${readOnly ? 'Server ansehen' : 'Server bearbeiten'}<span>.</span></h1>${readOnly ? '<p>Schreibgeschützte Supportansicht.</p>' : '<p>Nach dem Speichern startet die 2-Stunden-Sperre. Änderungen müssen erneut geprüft werden.</p>'}</section><form class="form-panel" method="post" action="/profile/server/${server.id}/edit"><label>Servername<input name="name" required maxlength="70" value="${escapeHtml(server.name)}" ${ro}></label><label>Beschreibung<textarea name="description" required maxlength="1200" rows="5" ${ro}>${escapeHtml(server.description)}</textarea></label><label>Server-Code<input name="server_code" required maxlength="200" value="${escapeHtml(server.server_code)}" ${ro}></label><label>Discord-Link<input name="discord_url" maxlength="300" value="${escapeHtml(server.discord_url||"")}" ${ro}></label><div class="eh-game-picker-field"><label>Emergency-Hamburg-Ingame-Server <span class="optional">Optional</span></label>${ehGameServerPickerHtml(server.ingame_server_id||"", readOnly)}<small>Wähle einen aktiven Server aus der Live-Liste. Die Verknüpfung kann jederzeit entfernt werden.</small></div><label>RP-Stil <span class="optional">Optional</span><select name="rp_tag" ${dis}><option value="" ${!server.rp_tag?'selected':''}>Kein RP-Stil angegeben</option>${options(["Hardcore RP","Midcore RP","Lowcore RP"],server.rp_tag)}</select></label><label>Kommunikation <span class="optional">Optional</span><select name="communication_tag" ${dis}><option value="" ${!server.communication_tag?'selected':''}>Keine Angabe</option>${options(["VC Only","VC/Chat","Chat only"],server.communication_tag)}</select></label><label>Weiterer Tag<select name="extra_tag" ${dis}><option value="">Keiner</option>${options(["Race Server","Minigame","Money Farm","Andere"],server.extra_tag)}</select></label>${readOnly ? '<p class="form-note">Support hat nur Leserechte. Änderungen sind gesperrt.</p>' : '<button class="button wide">Änderungen speichern</button><p class="form-note">Bilder können aktuell nicht im Profil geändert werden.</p>'}</form>`, "", req.session.supportImpersonation));
});
app.post("/profile/server/:id/edit", requireUnbanned, async (req,res) => {
 if(!req.session.member)return res.redirect("/profile/login"); const server=db.prepare("SELECT * FROM servers WHERE id=? AND owner_user_id=?").get(Number(req.params.id),req.session.member.id); if(!server)return res.status(404).send("Server nicht gefunden");
 const left=server.last_user_edit_at?Math.max(0,7200-Math.floor(Date.now()/1000-server.last_user_edit_at)):0;if(left)return res.status(429).send(renderPage("Wartezeit",`<div class="notice error"><h1>Bitte warten</h1><p>Serverdetails können nur alle 2 Stunden geändert werden.</p><a class="button" href="/profile">Zurück zum Profil</a></div>`));
 const name=cleanText(req.body.name,70),description=cleanText(req.body.description,1200),code=cleanText(req.body.server_code,200),discord=cleanText(req.body.discord_url,300),rawIngameId=cleanText(req.body.ingame_server_id,160),ingameServerId=normalizeEhPrivateServerId(rawIngameId),rp=cleanText(req.body.rp_tag,30),comm=cleanText(req.body.communication_tag,30),extra=cleanText(req.body.extra_tag,30);
 if (ingameServerId && ingameServerId !== server.ingame_server_id) await ehGameApi.refresh();
 const validIngameSelection = !ingameServerId || ingameServerId === server.ingame_server_id || Boolean(ehGameApi.get(ingameServerId));
 if(!name||!description||!code||!validHttpUrl(discord)||(rawIngameId&&!ingameServerId)||!validIngameSelection||!( !rp||["Hardcore RP","Midcore RP","Lowcore RP"].includes(rp))||!( !comm||["VC Only","VC/Chat","Chat only"].includes(comm))||!( !extra||["Race Server","Minigame","Money Farm","Andere"].includes(extra)))return res.status(400).send(renderPage("Ungültige Angaben",`<div class="notice error"><h1>Bitte prüfe deine Angaben.</h1><p>Wähle einen aktiven Ingame-Server aus der EH-Live-Liste aus.</p><a class="button" href="/profile/server/${server.id}/edit">Zurück</a></div>`, "", req.session.supportImpersonation));
 db.prepare("UPDATE servers SET name=?,description=?,server_code=?,discord_url=?,ingame_server_id=?,rp_tag=?,communication_tag=?,extra_tag=?,status='pending',last_user_edit_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND owner_user_id=?").run(name,description,code,discord||null,ingameServerId,rp,comm,extra||null,Math.floor(Date.now()/1000),server.id,req.session.member.id);
 res.redirect("/profile");
});
app.post("/profile/server/:id/delete", requireUnbanned, (req,res) => { if(!req.session.member)return res.redirect("/profile/login"); const server=db.prepare("SELECT id FROM servers WHERE id=? AND owner_user_id=?").get(Number(req.params.id),req.session.member.id); if(server)db.prepare("DELETE FROM servers WHERE id=? AND owner_user_id=?").run(server.id,req.session.member.id); res.redirect("/profile"); });

app.get("/server/:id", (req,res) => {
  const s = db.prepare("SELECT * FROM servers WHERE id=? AND status='approved'").get(Number(req.params.id));
  if (!s) return res.status(404).send(renderPage("Server nicht gefunden", `<div class="notice"><h1>Server nicht gefunden</h1><a class="button" href="/servers">Zur Serverliste</a></div>`));
  db.prepare("UPDATE servers SET views=views+1 WHERE id=?").run(s.id);
  const premium = getActiveServerPremium(s.id);
  const premiumFrame = premium ? (PREMIUM_FRAMES[premium.frame_key] || PREMIUM_FRAMES.aurora) : null;
  const comments = db.prepare("SELECT c.id,c.comment,c.created_at,u.username,u.role,u.discord_id,u.discord_username,u.discord_global_name,u.discord_avatar FROM server_comments c JOIN users u ON u.id=c.user_id WHERE c.server_id=? ORDER BY c.created_at DESC LIMIT 100").all(s.id);
  const image = s.banner_path || s.logo_path;
  const tags = [s.rp_tag,s.communication_tag,s.extra_tag,...JSON.parse(s.custom_tags||"[]")].filter(Boolean);
  res.send(renderPage(s.name, `<section class="detail-hero${premiumFrame?` premium-server-detail ${premiumFrame.className}`:""}">${image?`<img src="${escapeHtml(image)}" alt="">`:''}<div class="detail-overlay"><div class="tags">${tags.map(t=>`<span class="tag">${escapeHtml(t)}</span>`).join("")}</div><h1>${escapeHtml(s.name)} ${premium?'<span class="badge premium-badge">✦ Premium</span>':''} ${s.verified?'<span class="badge verified">✓ Verifiziert</span>':''}</h1></div></section>
  <div class="detail-layout"><section class="detail-main"><div class="section-heading"><h2>Über diesen Server</h2><span class="vote-total">▲ ${s.votes} Upvotes</span></div><p class="long-description">${escapeHtml(s.description)}</p>${s.quality_checked?'<p class="quality-line">★ Qualität geprüft durch EH Roleplay Moderation</p>':''}<section class="community-section" id="community"><div class="section-heading"><h2>Community</h2><span class="tag">${comments.length} Kommentare</span></div>${req.session.member?`<form class="review-form comment-compose-form" method="post" action="/server/${s.id}/comments"><label><span class="comment-compose-title">Dein Kommentar</span><span class="comment-compose-subtitle">Teile deine Erfahrung mit der Community.</span><textarea name="comment" rows="4" maxlength="1000" required placeholder="Was sollten andere über diesen Server wissen? …"></textarea></label><div class="comment-compose-footer"><span class="comment-compose-hint">Bitte bleib respektvoll und sachlich.</span><button class="button">Kommentar veröffentlichen</button></div></form>`:`<p class="form-note"><a href="/profile/login?next=/server/${s.id}">Melde dich an</a>, um einen Kommentar zu schreiben.</p>`}${comments.length?comments.map(c=>{const displayName=c.discord_global_name||c.discord_username||c.username;const handle=c.discord_username?`@${c.discord_username}`:c.discord_id?`Discord-Nutzer`:`@${c.username}`;const avatarUrl=c.discord_id?(discordAvatarUrl({id:c.discord_id,avatar:c.discord_avatar})||discordDefaultAvatarUrl({id:c.discord_id})):null;return `<article class="comment-card"><div class="comment-avatar">${avatarUrl?`<img src="${escapeHtml(avatarUrl)}" alt="Discord-Profilbild von ${escapeHtml(displayName)}" loading="lazy">`:`<span>${escapeHtml(String(displayName||'EH').slice(0,1).toUpperCase())}</span>`}</div><div class="comment-content"><div class="comment-header"><div class="comment-author"><b>${escapeHtml(displayName)}</b>${["Moderator","Supporter","Admin","Developer"].includes(c.role)?`<span class="role-badge role-${String(c.role).toLowerCase()}">${escapeHtml(c.role)}</span>`:""}<span class="comment-handle">${escapeHtml(handle)}</span></div><time class="comment-date">${escapeHtml(c.created_at)}</time></div><p>${escapeHtml(c.comment)}</p>${(req.session.member && ["Moderator","Admin","Developer"].includes(req.session.member.role)) || (req.session.admin && hasAdminPermission(req,"delete_comments"))?`<form method="post" action="/moderation/comment/${c.id}/delete" onsubmit="return confirm('Kommentar wirklich löschen?')"><input type="hidden" name="server_id" value="${s.id}"><button class="button ghost small">Kommentar löschen</button></form>`:''}</div></article>`}).join(''):'<p class="form-note">Noch keine Kommentare.</p>'}</section></section>
  <aside class="detail-side"><h3>Server beitreten</h3>${gameServerStatusHtml(s)}<p>Nutze den Server-Code in Roblox.</p><div class="code-box" id="server-code">${escapeHtml(s.server_code)}</div><button class="button wide" data-copy="${escapeHtml(s.server_code)}">Server-Code kopieren</button>${s.discord_url?`<a class="button secondary wide" href="/out/discord/${s.id}">Discord beitreten ↗</a>`:''}<button class="button ghost wide" data-vote="${s.id}">▲ Server upvoten</button><p class="form-note">Für Upvotes musst du mit deinem EH-Konto angemeldet sein. Dein Cooldown gilt kontoweit – auch auf anderen Geräten. Verifizierte Mitglieder des EH-Support-Discords können alle 12 Stunden abstimmen, sonst alle 24 Stunden.</p></aside></div>`));
});

app.get("/out/discord/:id", (req,res) => {
  const s = db.prepare("SELECT discord_url FROM servers WHERE id=? AND status='approved'").get(Number(req.params.id));
  if (!s || !s.discord_url || !validHttpUrl(s.discord_url)) return res.redirect("/servers");
  db.prepare("UPDATE servers SET discord_clicks=discord_clicks+1 WHERE id=?").run(Number(req.params.id));
  res.redirect(s.discord_url);
});
app.get("/out/game/:id", (req,res) => {
  const s = db.prepare("SELECT server_code FROM servers WHERE id=? AND status='approved'").get(Number(req.params.id));
  if (!s) return res.redirect("/servers");
  db.prepare("UPDATE servers SET game_clicks=game_clicks+1 WHERE id=?").run(Number(req.params.id));
  res.redirect(s.server_code.startsWith("http") && validHttpUrl(s.server_code) ? s.server_code : "/server/"+req.params.id);
});

function canModerateComments(req,res,next){
  // Dashboard team accounts use the server-side permission table; site member roles remain supported.
  if (req.session?.admin) {
    if (hasAdminPermission(req,"delete_comments")) return next();
    return res.status(403).send(renderPage("Keine Berechtigung",`<div class="notice error"><h2>Deine Dashboard-Rolle darf keine Kommentare löschen.</h2><a class="button" href="/admin">Zurück</a></div>`));
  }
  const member=req.session?.member;
  if(!member || !["Moderator","Admin","Developer"].includes(member.role) || member.role === "Supporter") return res.status(403).send(renderPage("Keine Berechtigung",`<div class="notice error"><h2>Du darfst Kommentare nicht moderieren.</h2><a class="button" href="/servers">Zurück</a></div>`));
  next();
}
app.post("/moderation/comment/:id/delete", requireUnbanned, canModerateComments, (req,res)=>{
  const commentId=Number(req.params.id), serverId=Number(req.body.server_id);
  const comment=db.prepare("SELECT id,server_id FROM server_comments WHERE id=?").get(commentId);
  if(!comment) return res.redirect(serverId?`/server/${serverId}#community`:"/servers");
  db.prepare("DELETE FROM server_comments WHERE id=?").run(commentId);
  console.log("[moderation] Kommentar gelöscht",{commentId,serverId:comment.server_id,moderator:req.session.member.username,role:req.session.member.role});
  return res.redirect(`/server/${comment.server_id}#community`);
});

app.post("/server/:id/comments", requireUnbanned, (req,res) => {
  if(!req.session.member) return res.redirect(`/profile/login?next=/server/${Number(req.params.id)}`);
  const id=Number(req.params.id), comment=cleanText(req.body.comment,1000);
  if(!comment||!db.prepare("SELECT id FROM servers WHERE id=? AND status='approved'").get(id)) return res.status(400).send(renderPage("Kommentar nicht gespeichert",`<div class="notice error"><h2>Bitte gib einen gültigen Kommentar ein.</h2><a class="button" href="/server/${id}">Zurück</a></div>`));
  db.prepare("INSERT INTO server_comments(server_id,user_id,comment) VALUES(?,?,?)").run(id,req.session.member.id,comment);
  res.redirect(`/server/${id}#community`);
});

app.post("/api/servers/:id/vote", requireUnbanned, voteLimiter, async (req,res) => {
  const id = Number(req.params.id);
  const server = db.prepare("SELECT id,owner_user_id FROM servers WHERE id=? AND status='approved'").get(id);
  if (!server) return res.status(404).json({error:"Server nicht gefunden."});
  if (!req.session?.member?.id) {
    return res.status(401).json({ error:"Bitte melde dich mit deinem EH-Konto an, bevor du upvotest.", loginUrl:`/profile/login?next=/server/${id}` });
  }
  const account = db.prepare("SELECT id,discord_id FROM users WHERE id=? LIMIT 1").get(req.session.member.id);
  if (!account) return res.status(401).json({ error:"Dein EH-Konto konnte nicht gefunden werden. Bitte melde dich erneut an.", loginUrl:`/profile/login?next=/server/${id}` });

  // One stable account identity across devices. Discord-linked accounts also share
  // the exact identity with the Discord /upvote command.
  const voterHash = account.discord_id
    ? discordVoteHash(account.discord_id)
    : crypto.createHash("sha256").update(`eh-user-voter:${account.id}`).digest("hex");
  const now = Date.now();
  const isSupportMember = account.discord_id ? await checkDiscordSupportMembership(account.discord_id) : false;
  const cooldownSeconds = isSupportMember ? 12 * 60 * 60 : 24 * 60 * 60;
  const tx = db.transaction(() => {
    const recent = account.discord_id
      ? db.prepare("SELECT id,server_id,voted_at,cooldown_seconds FROM votes WHERE voter_user_id=? OR voter_discord_id=? OR voter_hash=? ORDER BY voted_at DESC,id DESC LIMIT 1").get(account.id,account.discord_id,voterHash)
      : db.prepare("SELECT id,server_id,voted_at,cooldown_seconds FROM votes WHERE voter_user_id=? OR voter_hash=? ORDER BY voted_at DESC,id DESC LIMIT 1").get(account.id,voterHash);
    if (recent) {
      const previousCooldown = Math.max(60, Number(recent.cooldown_seconds) || 24 * 60 * 60);
      const availableAt = Number(recent.voted_at) + previousCooldown * 1000;
      if (availableAt > now) return { blocked:true, serverId:Number(recent.server_id), remaining:Math.max(1,Math.ceil((availableAt-now)/1000)), cooldownSeconds:previousCooldown };
    }
    db.prepare("DELETE FROM votes WHERE server_id=? AND (voter_hash=? OR voter_user_id=? OR (? IS NOT NULL AND voter_discord_id=?))")
      .run(id,voterHash,account.id,account.discord_id || null,account.discord_id || null);
    db.prepare("INSERT INTO votes(server_id,voter_hash,voted_at,voter_user_id,voter_discord_id,cooldown_seconds) VALUES(?,?,?,?,?,?)")
      .run(id,voterHash,now,account.id,account.discord_id || null,cooldownSeconds);
    db.prepare("UPDATE servers SET votes=votes+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
    return { blocked:false };
  });
  let voteResult;
  try { voteResult = tx(); } catch(error) { console.error("[upvote] vote write failed",error.message); return res.status(500).json({error:"Vote konnte nicht gespeichert werden."}); }
  if (voteResult.blocked) {
    const hours = Math.ceil(voteResult.remaining/3600);
    return res.status(429).json({
      error:voteResult.serverId===id ? `Du kannst erst in ungefähr ${hours} Stunden erneut upvoten.` : `Du hast bereits einen anderen Server unterstützt. Ein neuer Upvote ist in ungefähr ${hours} Stunden möglich.`,
      votes:db.prepare("SELECT votes FROM servers WHERE id=?").get(id).votes,
      retryAfterSeconds:voteResult.remaining,
      cooldownSeconds:voteResult.cooldownSeconds
    });
  }
  const newVotes = db.prepare("SELECT votes FROM servers WHERE id=?").get(id).votes;
  void sendDiscordLog("Server-Upvote", "Ein eingeloggter EH-Nutzer hat einen Server upgevotet.", [{name:"Server-ID",value:String(id)},{name:"EH-Nutzer-ID",value:String(account.id)},{name:"Upvotes",value:String(newVotes)},{name:"Cooldown",value:`${cooldownSeconds/3600} Stunden`}]);
  res.json({ok:true,votes:newVotes,cooldownSeconds,nextVoteAt:now+cooldownSeconds*1000});
});

app.get("/admin/login", (_req,res) => res.send(renderPage("Admin Login", `<section class="login-wrap"><div class="login-card"><div class="brand-mark large">EH</div><div class="eyebrow">GESCHÜTZTER BEREICH</div><h1>Admin Login</h1><p>Bitte melde dich mit deinem Admin-Konto an.</p><form action="/admin/login" method="post"><label>Benutzername<input name="username" autocomplete="username" required maxlength="80"></label><label>Passwort<input type="password" name="password" autocomplete="current-password" required maxlength="200"></label><button class="button wide">Einloggen</button></form><p class="form-note">Zugangsdaten werden über die Server-Konfiguration eingerichtet.</p></div></section>`)));
app.post("/admin/login", loginLimiter, (req,res) => {
  const username = cleanText(req.body.username,80), password = String(req.body.password||"");
  const user = db.prepare("SELECT * FROM admin_users WHERE username=?").get(username);
  if (!user || !bcrypt.compareSync(password,user.password_hash)) {
    logAdminAuth(req, "LOGIN", username, false, user?.id ?? null);
    return res.status(401).send(renderPage("Login fehlgeschlagen", `<div class="notice error"><h2>Anmeldung fehlgeschlagen</h2><p>Benutzername oder Passwort ist falsch.</p><a class="button" href="/admin/login">Erneut versuchen</a></div>`));
  }
  req.session.regenerate(err => {
    if (err) return res.status(500).send("Session konnte nicht erstellt werden.");
    req.session.admin = { id:user.id, username:user.username, role:user.role };
    req.session.cookie.maxAge = ADMIN_SESSION_MS;
    logAdmin(req,"LOGIN");
    logAdminAuth(req, "LOGIN", user.username, true, user.id);
    res.redirect("/admin");
  });
});
app.post("/admin/logout", isAdmin, (req,res) => {
  const admin = req.session.admin;
  logAdminAuth(req, "LOGOUT", admin.username, true, admin.id);
  req.session.destroy(()=>res.redirect("/"));
});

app.get("/admin", isAdmin, (req,res) => {
  const pending = db.prepare("SELECT * FROM servers WHERE status='pending' ORDER BY created_at ASC").all();
  const adminStats = {
    users: db.prepare("SELECT COUNT(*) AS count FROM users").get().count,
    servers: db.prepare("SELECT COUNT(*) AS count FROM servers").get().count,
    approved: db.prepare("SELECT COUNT(*) AS count FROM servers WHERE status='approved'").get().count,
    pending: pending.length,
    supportJoined: db.prepare("SELECT COUNT(*) AS count FROM users WHERE support_guild_join_status IN ('joined','already_member')").get().count,
    openTickets: db.prepare("SELECT COUNT(*) AS count FROM support_tickets WHERE status='open'").get().count,
    totalTickets: db.prepare("SELECT COUNT(*) AS count FROM support_tickets").get().count,
    archivedTranscripts: db.prepare("SELECT COUNT(*) AS count FROM support_ticket_transcripts").get().count
  };
  const adminQuickLinks = [
    hasAdminPermission(req,"review_requests") ? `<a href="#server-requests">Anträge <b>${adminStats.pending}</b></a>` : "",
    hasAdminPermission(req,"manage_servers") ? `<a href="#server-management">Server verwalten</a>` : "",
    hasAdminPermission(req,"view_users") ? `<a href="#account-management">Konten</a>` : "",
    hasAdminPermission(req,"view_logs") ? `<a href="#support-tickets">Support <b>${adminStats.openTickets}</b></a>` : "",
    hasAdminPermission(req,"manage_team") ? `<a href="#team-management">Team</a>` : "",
    `<a href="#partner-management">Partnerschaften</a>`
  ].filter(Boolean).join("");
  const selectedPermissionRole = ["Moderator","Supporter","Admin"].includes(String(req.query.permission_role||"")) ? String(req.query.permission_role) : "Moderator";
  const renderAdminRow = s => `<div class="admin-server"><div><h3>${escapeHtml(s.name)}</h3><p>${escapeHtml(s.rp_tag)} · ${escapeHtml(s.communication_tag)} · ${s.votes} Votes</p><small>${escapeHtml(s.description.slice(0,180))}</small></div><div class="admin-actions">
  <form method="post" action="/admin/server/${s.id}/status"><button class="button small" name="status" value="approved">Freigeben</button><button class="button secondary small" name="status" value="rejected">Ablehnen</button><button class="button ghost small" name="status" value="hidden">Verbergen</button></form>
  <form method="post" action="/admin/server/${s.id}/tags" class="tag-admin"><label><input type="checkbox" name="verified" ${s.verified?"checked":""}> Verifiziert</label><label><input type="checkbox" name="quality_checked" ${s.quality_checked?"checked":""}> Qualität geprüft</label><input name="custom_tags" value="${escapeHtml(JSON.parse(s.custom_tags||"[]").join(", "))}" placeholder="Eigene Tags, mit Komma trennen"><button class="button secondary small">Tags speichern</button></form></div></div>`;
  res.send(renderPage("Admin Dashboard", `<section class="page-intro admin-page-intro"><div><div class="eyebrow">EH ROLEPLAY · TEAM-BEREICH</div><h1>Admin <span>Dashboard.</span></h1><p>Willkommen zurück, ${escapeHtml(req.session.admin.username)}. Hier findest du die wichtigsten Aufgaben auf einen Blick.</p></div><form action="/admin/logout" method="post"><button class="button secondary small">Abmelden</button></form></section>
  <section class="admin-overview" aria-label="Dashboard Übersicht">
    <article class="admin-stat-card"><span>SERVER GESAMT</span><strong>${adminStats.servers}</strong><small>Alle eingetragenen Communities</small></article>
    <article class="admin-stat-card"><span>FREIGEGEBEN</span><strong>${adminStats.approved}</strong><small>Öffentlich sichtbar</small></article>
    <article class="admin-stat-card ${adminStats.pending ? "has-pending" : ""}"><span>OFFENE ANTRÄGE</span><strong>${adminStats.pending}</strong><small>${adminStats.pending ? "Warten auf Moderation" : "Alles abgearbeitet"}</small></article>
    ${hasAdminPermission(req,"view_users") ? `<article class="admin-stat-card"><span>NUTZERKONTEN</span><strong>${adminStats.users}</strong><small>Registrierte EH-Profile</small></article>` : ""}
    ${hasAdminPermission(req,"view_users") ? `<article class="admin-stat-card"><span>IM SUPPORT-SERVER</span><strong>${adminStats.supportJoined}</strong><small>Über Discord hinzugefügt</small></article>` : ""}
    <article class="admin-stat-card bot-stat-card"><span>DISCORD BOT</span><strong class="bot-status-value bot-${escapeHtml(discordBotStatus.status)}">${discordBotStatus.status === "online" ? "Online" : discordBotStatus.status === "connecting" ? "Startet" : discordBotStatus.status === "error" ? "Fehler" : "Offline"}</strong><small>${discordBotStatus.username ? escapeHtml(discordBotStatus.username) : "Support-Verbindung"}</small></article>
    <article class="admin-stat-card"><span>OFFENE TICKETS</span><strong>${adminStats.openTickets}</strong><small>${adminStats.totalTickets} insgesamt</small></article>
  </section>
  ${discordBotStatus.status !== "online" ? `<div class="admin-integration-warning"><b>Discord-Bot ist ${discordBotStatus.status === "not_configured" ? "noch nicht eingerichtet" : discordBotStatus.status === "connecting" ? "beim Verbinden" : "nicht online"}</b><span>Prüfe <code>DISCORD_BOT_TOKEN</code>, <code>DISCORD_SUPPORT_GUILD_ID</code> und die Gateway-Intents im Developer Portal.</span></div>` : ""}
  <nav class="admin-quick-nav" aria-label="Dashboard Bereiche">${adminQuickLinks}</nav>
  ${hasAdminPermission(req,"view_logs") ? `<section class="admin-section support-admin-section" id="support-tickets"><div class="section-heading"><div><h2>Support-Tickets</h2><p>${adminStats.openTickets} offen · ${adminStats.totalTickets} insgesamt · ${adminStats.archivedTranscripts} Transkripte archiviert</p></div><span class="status-pill ${discordBotStatus.status === "online" ? "status-approved" : "status-pending"}">${discordBotStatus.status === "online" ? "Bot online" : "Bot offline"}</span></div><div class="support-admin-tools"><div><b>${DISCORD_ENABLE_AUTO_REPLIES ? "Auto-Antworten aktiviert" : "Auto-Antworten aus"}</b><small>${DISCORD_ENABLE_AUTO_REPLIES ? "Antworten laufen in offenen Tickets." : "FAQ-Antworten optional: Message Content Intent aktivieren und DISCORD_ENABLE_AUTO_REPLIES=true setzen. Der Intent wird auch für Transkripte benötigt."}</small></div><div><b>Ticket-Panel einrichten</b><small>Im Support-Server im gewünschten Kanal <code>/ticket-setup</code> ausführen.</small></div></div>${db.prepare("SELECT id,guild_id,channel_id,user_id,username,status,created_at,closed_at FROM support_tickets ORDER BY id DESC LIMIT 12").all().map(t=>`<div class="support-ticket-row"><div><strong>Ticket #${t.id} · ${escapeHtml(t.username)}</strong><small>${escapeHtml(t.created_at)} · ${t.status === "open" ? "Offen" : t.status === "closed" ? "Geschlossen" : t.status === "failed" ? "Fehlgeschlagen" : "Wird erstellt"}</small></div>${t.channel_id ? `<a class="button secondary small" href="https://discord.com/channels/${escapeHtml(t.guild_id)}/${escapeHtml(t.channel_id)}" target="_blank" rel="noopener noreferrer">In Discord öffnen ↗</a>` : `<span class="form-note">Kein Kanal</span>`}</div>`).join("") || `<div class="empty compact">Noch keine Tickets erstellt.</div>`}<h3 class="support-audit-heading">Support-Sitzungen</h3>${db.prepare("SELECT a.ticket_id,a.staff_discord_id,a.target_user_id,a.action,a.created_at,u.username FROM support_impersonation_audit a LEFT JOIN users u ON u.id=a.target_user_id ORDER BY a.id DESC LIMIT 12").all().map(a=>`<div class="support-ticket-row"><div><strong>${a.action === 'link_created' ? 'Support-Login-Link erstellt' : a.action === 'started' ? 'Support-Modus gestartet' : a.action === 'ended' ? 'Support-Modus beendet' : a.action === 'revoked' ? 'Support-Zugriff widerrufen' : 'Support-Modus abgelaufen'} · ${escapeHtml(a.username || `User #${a.target_user_id}`)}</strong><small>Ticket #${a.ticket_id} · Staff Discord ${escapeHtml(a.staff_discord_id)} · ${escapeHtml(a.created_at)}</small></div></div>`).join("") || `<div class="empty compact">Noch keine Support-Sitzungen.</div>`}</section>` : ""}
  ${hasAdminPermission(req,"review_requests") ? `<section class="admin-section" id="server-requests"><div class="section-heading"><h2>Neue Serveranträge</h2><span class="count">${pending.length}</span></div>${pending.length?pending.map(renderAdminRow).join(""):'<div class="empty compact">Keine neuen Einträge.</div>'}</section>` : ""}
  ${hasAdminPermission(req,"manage_servers") ? `<section class="admin-section" id="server-management"><div class="section-heading"><h2>Server verwalten</h2></div>
  <form class="form-panel admin-user-search" method="get" action="/admin" id="admin-server-search"><label>Server suchen<input name="server_q" value="${escapeHtml(req.query.server_q||"")}" placeholder="Servername oder Teil davon" maxlength="100"></label><button class="button">Suchen</button><a class="button secondary" href="/admin?server_list=1#server-management">Server Liste</a></form>
  ${((req.query.server_q?db.prepare("SELECT * FROM servers WHERE name LIKE ? ORDER BY name LIMIT 100").all(`%${cleanText(req.query.server_q,100).replace(/[%_]/g,'')}%`):(req.query.server_list?db.prepare("SELECT * FROM servers ORDER BY name LIMIT 300").all():[]))).map(renderAdminRow).join("")}
  ${req.query.server_q && !db.prepare("SELECT id FROM servers WHERE name LIKE ? LIMIT 1").get(`%${cleanText(req.query.server_q,100).replace(/[%_]/g,'')}%`)?'<p class="form-note">Kein Server gefunden.</p>':''}
  </section>` : ""}
  ${hasAdminPermission(req,"view_users") ? `<section class="admin-section" id="account-management"><div class="section-heading"><h2>Konten verwalten</h2></div>
  <form class="form-panel admin-user-search" method="get" action="/admin" id="admin-user-search"><label>Nutzernamen suchen<input name="user_q" value="${escapeHtml(req.query.user_q||"")}" placeholder="Nutzername oder Teil davon" maxlength="80"></label><button class="button">Suchen</button><a class="button secondary" href="/admin?user_list=1#account-management">Nutzer Liste</a></form>
  ${((req.query.user_q?db.prepare("SELECT id,username,email,discord_username,role,banned_until,ban_reason,ban_created_at FROM users WHERE username LIKE ? ORDER BY username LIMIT 50").all(`%${cleanText(req.query.user_q,80).replace(/[%_]/g,'')}%`):(req.query.user_list?db.prepare("SELECT id,username,email,discord_username,role,banned_until,ban_reason,ban_created_at FROM users ORDER BY username LIMIT 200").all():[]))).map(u=>`<div class="admin-server"><div><h3>${escapeHtml(u.username)} ${["Moderator","Supporter","Admin","Developer"].includes(u.role)?`<span class="role-badge role-${u.role.toLowerCase()}">${escapeHtml(u.role)}</span>`:""}</h3><p>${escapeHtml(u.discord_username ? `Discord: @${u.discord_username}` : (u.email||"Kein Discord verknüpft"))} · Rolle: ${escapeHtml(u.role||"user")}</p><small>${u.banned_until?(u.banned_until===-1?"Unbefristet gesperrt":`Gesperrt bis ${new Date(u.banned_until*1000).toLocaleString("de-DE")}`):"Nicht gesperrt"}${u.ban_reason?` · Grund: ${escapeHtml(u.ban_reason)}`:""}</small></div><div class="admin-actions">
  <form method="post" action="/admin/user/${u.id}/role"><label>Neue Rolle<select name="role"><option value="user">Nutzer</option><option>Moderator</option><option>Supporter</option><option>Admin</option><option>Developer</option></select></label><label>Grund<input name="reason" maxlength="500" required></label><button class="button small">Rolle ändern</button></form>
  <form method="post" action="/admin/user/${u.id}/ban"><label>Sperrdauer<select name="duration"><option value="1h">1 Stunde</option><option value="24h">24 Stunden</option><option value="7d">7 Tage</option><option value="30d">30 Tage</option><option value="custom">Eigene Dauer</option><option value="permanent">Unbefristet</option><option value="unban">Sperre aufheben</option></select></label><label class="custom-ban-days">Eigene Dauer (Tage)<input type="number" name="custom_days" min="1" max="3650" placeholder="z. B. 14"></label><label class="reason-field">Grund<textarea name="reason" maxlength="500" rows="2" required placeholder="Begründung der Maßnahme …"></textarea></label><button class="button secondary small">Sperre speichern</button></form>
  <form method="post" action="/admin/user/${u.id}/delete" onsubmit="return confirm('Konto ${escapeHtml(u.username)} wirklich endgültig löschen?')"><label>Grund für Löschung<input name="reason" maxlength="500" required></label><button class="button ghost small">Konto löschen</button></form></div></div>`).join("")}
  ${req.query.user_q && !db.prepare("SELECT id FROM users WHERE username LIKE ? LIMIT 1").get(`%${cleanText(req.query.user_q,80).replace(/[%_]/g,'')}%`)?'<p class="form-note">Kein Konto gefunden.</p>':''}
  </section>` : ""}
  ${hasAdminPermission(req,"manage_team") ? `<section class="admin-section" id="role-permissions"><div class="section-heading"><h2>Rollen & Rechte</h2><p>Developer hat immer Vollzugriff und kann nicht ausgesperrt werden.</p></div><div class="form-panel"><form method="get" action="/admin" class="permission-role-select"><label>Rolle auswählen<select name="permission_role" onchange="this.form.submit()">${["Moderator","Supporter","Admin"].map(r=>`<option ${selectedPermissionRole===r?"selected":""}>${r}</option>`).join("")}</select></label><noscript><button class="button secondary small">Rolle laden</button></noscript></form><form method="post" action="/admin/permissions" class="permission-editor"><input type="hidden" name="role" value="${selectedPermissionRole}">${ADMIN_PERMISSIONS.filter(p=>p!=="manage_team").map(p=>`<label class="permission-check"><input type="checkbox" name="permissions" value="${p}" ${db.prepare("SELECT allowed FROM admin_role_permissions WHERE role=? AND permission=?").get(selectedPermissionRole,p)?.allowed===1?"checked":""}> ${({delete_comments:"Kommentare löschen",review_requests:"Serveranträge annehmen/ablehnen",view_users:"Nutzerliste ansehen",manage_users:"Nutzer verwalten/sperren",manage_servers:"Server verwalten",change_roles:"Rollen ändern",view_logs:"Protokolle ansehen",manage_team:"Team-Accounts verwalten"})[p]}</label>`).join("")}<button class="button">Rechte speichern</button></form><p class="form-note">Standard: Moderator darf Kommentare löschen und Serveranträge bearbeiten. Developer hat immer Vollzugriff; die Developer-Rechte können nicht entzogen werden.</p></div></section>` : ""}
  ${hasAdminPermission(req,"manage_team") ? `<section class="admin-section" id="team-management"><div class="section-heading"><h2>Dashboard-Team verwalten</h2></div><form class="form-panel" method="post" action="/admin/team/create"><label>Benutzername<input name="username" required minlength="3" maxlength="40" pattern="[A-Za-z0-9_.-]+"></label><label>Temporäres Passwort<input name="password" type="password" required minlength="12" maxlength="200" autocomplete="new-password"></label><label>Rolle<select name="role"><option>Moderator</option><option>Supporter</option><option>Admin</option><option>Developer</option></select></label><button class="button">Team-Account erstellen</button><p class="form-note">Gib temporäre Zugangsdaten sicher weiter. Passwörter werden nur gehasht gespeichert. Nur Developer darf Developer-Accounts erstellen oder ändern.</p></form>${db.prepare("SELECT id,username,role,created_at FROM admin_users ORDER BY username").all().map(a=>`<div class="admin-server"><div><h3>${escapeHtml(a.username)} <span class="role-badge role-${String(a.role).toLowerCase()}">${escapeHtml(a.role)}</span></h3><small>Erstellt: ${escapeHtml(a.created_at)}</small></div>${a.username!==req.session.admin.username && a.role!=="Developer" ? `<form method="post" action="/admin/team/${a.id}/disable" onsubmit="return confirm('Team-Account deaktivieren?')"><button class="button secondary small">Deaktivieren</button></form>` : `<span class="form-note">Geschützter Account</span>`}</div>`).join("")}</section>` : ""}
  ${hasAdminPermission(req,"view_logs") ? `<section class="admin-section"><div class="section-heading"><h2>Team- und Rechteprotokoll</h2></div>${db.prepare("SELECT * FROM admin_team_audit ORDER BY id DESC LIMIT 100").all().map(a=>`<div class="admin-server"><div><b>${escapeHtml(a.action)}</b><p>${escapeHtml(a.actor_username)} → ${escapeHtml(a.target_username)}</p><small>${escapeHtml(a.details)} · ${escapeHtml(a.created_at)}</small></div></div>`).join("") || '<p class="form-note">Noch keine Team-Aktionen protokolliert.</p>'}</section>` : ""}

  <section class="admin-section" id="partner-management"><div class="section-heading"><h2>Partnerschaften verwalten</h2></div>
  <form class="form-panel" method="post" action="/admin/partners">
    <label>Partnername<input name="name" required maxlength="80" placeholder="Name der Community"></label>
    <label>Beschreibung<textarea name="description" maxlength="500" rows="3" placeholder="Kurze Beschreibung (optional)"></textarea></label>
    <label>Partner-Link<input name="url" type="url" required maxlength="500" placeholder="https://..."></label>
    <label>Bild-URL (optional)<input name="image_url" type="url" maxlength="500" placeholder="https://..."></label>
    <button class="button" type="submit">Partner hinzufügen</button>
  </form>
  ${db.prepare("SELECT * FROM partnerships ORDER BY created_at DESC").all().map(p=>`<div class="admin-server"><div><h3>${escapeHtml(p.name)}</h3><p>${escapeHtml(p.url)}</p><small>${escapeHtml(p.description)}</small></div><form method="post" action="/admin/partners/${p.id}/delete" onsubmit="return confirm('Partner wirklich entfernen?')"><button class="button secondary small">Entfernen</button></form></div>`).join("") || '<div class="empty compact">Noch keine Partner eingetragen.</div>'}
  </section><script>(function(){const f=document.getElementById("admin-user-search")||document.getElementById("admin-server-search");if(f){f.addEventListener("submit",()=>{try{sessionStorage.setItem("ehAdminScroll",String(window.scrollY));}catch(e){}});try{const y=sessionStorage.getItem("ehAdminScroll");if(y!==null){sessionStorage.removeItem("ehAdminScroll");window.scrollTo(0,Number(y)||0);}}catch(e){}}document.querySelectorAll("form[action$="/ban"]").forEach(form=>{const sel=form.querySelector("select[name=duration]");const days=form.querySelector(".custom-ban-days");const update=()=>{if(days)days.style.display=sel&&sel.value==="custom"?"flex":"none";};if(sel){sel.addEventListener("change",update);update();}});})();</script>`));
});

app.post("/admin/user/:id/role", isAdmin, requirePermission("change_roles"), async(req,res)=>{
 const id=Number(req.params.id), role=cleanText(req.body.role,30), reason=cleanText(req.body.reason,500); const allowed=["user","Moderator","Supporter","Admin","Developer"];
 const u=db.prepare("SELECT id,username,email FROM users WHERE id=?").get(id); if(!u||!allowed.includes(role)||!reason)return res.status(400).send("Ungültige Angaben.");
 db.prepare("UPDATE users SET role=? WHERE id=?").run(role,id); db.prepare("INSERT INTO moderation_audit(user_id,username,action,reason,admin_username) VALUES(?,?,?,?,?)").run(id,u.username,"ROLE_CHANGED:"+role,reason,req.session.admin.username); logAdmin(req,"USER_ROLE_CHANGED:"+role,id);
 if(u.email){try{await sendModerationEmail(u.email,"EH Roleplay – Rollenänderung",`Hallo ${u.username},\n\nDeine Rolle wurde geändert.\nNeue Rolle: ${role}\nDurchgeführt von: ${req.session.admin.username}\nGrund: ${reason}\nZeitpunkt: ${new Date().toLocaleString("de-DE")}`);}catch(e){console.error("[moderation-email] Rollen-Mail fehlgeschlagen",{userId:id,message:e.message});}}
 res.redirect("/admin?user_q="+encodeURIComponent(u.username));
});
app.post("/admin/user/:id/ban", isAdmin, requirePermission("manage_users"), async(req,res)=>{
 const id=Number(req.params.id), duration=cleanText(req.body.duration,20), reason=cleanText(req.body.reason,500); const u=db.prepare("SELECT id,username,email FROM users WHERE id=?").get(id); if(!u||!reason)return res.status(400).send("Ungültige Angaben.");
 if(duration==="unban"){db.prepare("UPDATE users SET banned_until=NULL,ban_reason=NULL,ban_admin=NULL,ban_created_at=NULL WHERE id=?").run(id);db.prepare("INSERT INTO moderation_audit(user_id,username,action,reason,admin_username) VALUES(?,?,?,?,?)").run(id,u.username,"UNBANNED",reason,req.session.admin.username);logAdmin(req,"USER_UNBANNED",id);if(u.email){try{await sendModerationEmail(u.email,"EH Roleplay – Sperre aufgehoben",`Hallo ${u.username},\n\nDeine Kontosperre wurde aufgehoben.\nDurchgeführt von: ${req.session.admin.username}\nGrund: ${reason}\nZeitpunkt: ${new Date().toLocaleString("de-DE")}`);}catch(e){console.error("[moderation-email] Entsperr-Mail fehlgeschlagen",e.message);}}return res.redirect("/admin?user_q="+encodeURIComponent(u.username));}
 const customDays=Number.parseInt(req.body.custom_days,10); const seconds=duration==="custom"?(Number.isInteger(customDays)&&customDays>=1&&customDays<=3650?customDays*86400:0):({"1h":3600,"24h":86400,"7d":604800,"30d":2592000,"permanent":-1}[duration]); if(!seconds)return res.status(400).send("Ungültige Sperrdauer."); const until=seconds===-1?-1:Math.floor(Date.now()/1000)+seconds; const now=new Date().toISOString();db.prepare("UPDATE users SET banned_until=?,ban_reason=?,ban_admin=?,ban_created_at=? WHERE id=?").run(until,reason,req.session.admin.username,now,id);db.prepare("INSERT INTO moderation_audit(user_id,username,action,reason,admin_username) VALUES(?,?,?,?,?)").run(id,u.username,"BANNED:"+duration,reason,req.session.admin.username);logAdmin(req,"USER_BANNED:"+duration,id);
 if(u.email){try{await sendModerationEmail(u.email,"EH Roleplay – Kontosperre",`Hallo ${u.username},\n\nDein Konto wurde gesperrt.\nDauer: ${duration==="custom"?`${customDays} Tage`:duration}\nEnde: ${until===-1?"Unbefristet":new Date(until*1000).toLocaleString("de-DE")}\nDurchgeführt von: ${req.session.admin.username}\nGrund: ${reason}\nZeitpunkt: ${now}`);}catch(e){console.error("[moderation-email] Sperr-Mail fehlgeschlagen",{userId:id,message:e.message});}}
 res.redirect("/admin?user_q="+encodeURIComponent(u.username));
});
app.post("/admin/user/:id/delete", isAdmin, requirePermission("manage_users"), async(req,res)=>{
 const id=Number(req.params.id),reason=cleanText(req.body.reason,500);const u=db.prepare("SELECT id,username,email FROM users WHERE id=?").get(id);if(!u||!reason)return res.status(400).send("Ungültige Angaben.");
 if(u.email){try{await sendModerationEmail(u.email,"EH Roleplay – Konto gelöscht",`Hallo ${u.username},\n\nDein Konto wurde gelöscht.\nDurchgeführt von: ${req.session.admin.username}\nGrund: ${reason}\nZeitpunkt: ${new Date().toLocaleString("de-DE")}`);}catch(e){console.error("[moderation-email] Lösch-Mail fehlgeschlagen",{userId:id,message:e.message});}}
 db.prepare("INSERT INTO moderation_audit(user_id,username,action,reason,admin_username) VALUES(?,?,?,?,?)").run(id,u.username,"ACCOUNT_DELETED",reason,req.session.admin.username);logAdmin(req,"USER_DELETED",id);db.prepare("DELETE FROM users WHERE id=?").run(id);res.redirect("/admin?user_q=");
});

app.post("/admin/permissions", isAdmin, requirePermission("manage_team"), (req,res)=>{
 const role=cleanText(req.body.role,30); if(!["Moderator","Supporter","Admin"].includes(role)) return res.status(400).send("Ungültige Rolle.");
 const chosen=Array.isArray(req.body.permissions)?req.body.permissions:[req.body.permissions].filter(Boolean);
 const valid=new Set(ADMIN_PERMISSIONS.filter(p=>p!=="manage_team")); if(chosen.some(p=>!valid.has(p))) return res.status(400).send("Ungültige Berechtigung.");
 const tx=db.transaction(()=>{ for(const permission of ADMIN_PERMISSIONS){ if(permission==="manage_team") continue; db.prepare("INSERT INTO admin_role_permissions(role,permission,allowed,updated_by,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(role,permission) DO UPDATE SET allowed=excluded.allowed,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP").run(role,permission,chosen.includes(permission)?1:0,req.session.admin.username); } db.prepare("INSERT INTO admin_team_audit(actor_username,action,target_username,details) VALUES(?,?,?,?)").run(req.session.admin.username,"ROLE_PERMISSIONS_UPDATED",role,chosen.join(", ")||"Keine Rechte ausgewählt"); }); tx(); logAdmin(req,"ROLE_PERMISSIONS_UPDATED:"+role); res.redirect("/admin#role-permissions");
});
app.post("/admin/team/create", isAdmin, requirePermission("manage_team"), (req,res)=>{
 const username=cleanText(req.body.username,40), password=String(req.body.password||""), role=cleanText(req.body.role,30);
 if(!/^[A-Za-z0-9_.-]{3,40}$/.test(username)||password.length<12||password.length>200||!ADMIN_ROLES.includes(role)) return res.status(400).send("Ungültige Angaben. Benutzername 3–40 Zeichen, Passwort mindestens 12 Zeichen.");
 if(role==="Developer" && dashboardRole(req)!=="Developer") return res.status(403).send("Nur Developer dürfen Developer-Accounts erstellen.");
 try { db.prepare("INSERT INTO admin_users(username,password_hash,role) VALUES(?,?,?)").run(username,bcrypt.hashSync(password,12),role); db.prepare("INSERT INTO admin_team_audit(actor_username,action,target_username,details) VALUES(?,?,?,?)").run(req.session.admin.username,"TEAM_ACCOUNT_CREATED",username,"Rolle: "+role); logAdmin(req,"TEAM_ACCOUNT_CREATED:"+role); res.redirect("/admin#team-management"); } catch(e) { if(String(e.message).includes("UNIQUE")) return res.status(409).send("Dieser Dashboard-Benutzername existiert bereits."); console.error("[admin-team] Konto konnte nicht erstellt werden",e.message); res.status(500).send("Team-Account konnte nicht erstellt werden."); }
});
app.post("/admin/team/:id/disable", isAdmin, requirePermission("manage_team"), (req,res)=>{
 const id=Number(req.params.id), target=db.prepare("SELECT id,username,role FROM admin_users WHERE id=?").get(id);
 if(!target) return res.status(404).send("Team-Account nicht gefunden."); if(target.username===req.session.admin.username||target.role==="Developer") return res.status(403).send("Dieser geschützte Account kann hier nicht deaktiviert werden.");
 db.prepare("DELETE FROM admin_users WHERE id=?").run(id); db.prepare("INSERT INTO admin_team_audit(actor_username,action,target_username,details) VALUES(?,?,?,?)").run(req.session.admin.username,"TEAM_ACCOUNT_DISABLED",target.username,"Dashboard-Zugang entfernt"); logAdmin(req,"TEAM_ACCOUNT_DISABLED"); res.redirect("/admin#team-management");
});

app.post("/admin/partners", isAdmin, (req, res) => {
  const name = cleanText(req.body.name, 80), description = cleanText(req.body.description, 500);
  const url = cleanText(req.body.url, 500), imageUrl = cleanText(req.body.image_url, 500);
  if (!name || !url || !validHttpUrl(url) || !validHttpUrl(imageUrl)) {
    return res.status(400).send(renderPage("Ungültiger Partner", `<div class="notice error"><h1>Angaben prüfen</h1><p>Name und gültige HTTP(S)-Links sind erforderlich.</p><a class="button" href="/admin">Zurück</a></div>`));
  }
  db.prepare("INSERT INTO partnerships(name,description,url,image_url) VALUES(?,?,?,?)").run(name, description, url, imageUrl || null);
  logAdmin(req, "PARTNER_ADDED");
  void sendDiscordLog("Partnerschaft hinzugefügt", "Ein Admin hat eine Partnerschaft eingetragen.", [{name:"Partner",value:name},{name:"Link",value:url}]);
  res.redirect("/admin");
});

app.post("/admin/partners/:id/delete", isAdmin, (req, res) => {
  const partner = db.prepare("SELECT name FROM partnerships WHERE id=?").get(Number(req.params.id));
  if (partner) {
    db.prepare("DELETE FROM partnerships WHERE id=?").run(Number(req.params.id));
    logAdmin(req, "PARTNER_DELETED");
    void sendDiscordLog("Partnerschaft entfernt", "Eine Partnerschaft wurde entfernt.", [{name:"Partner",value:partner.name}]);
  }
  res.redirect("/admin");
});

app.post("/admin/server/:id/status", isAdmin, (req,res,next) => { const perm = ["approved","rejected"].includes(req.body.status) ? "review_requests" : "manage_servers"; if (!hasAdminPermission(req,perm)) return res.status(403).send("Keine Berechtigung für diese Serveraktion."); next(); }, (req,res) => {
  const status = ["approved","rejected","hidden","pending"].includes(req.body.status)?req.body.status:"pending";
  const id = Number(req.params.id);
  db.prepare("UPDATE servers SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(status,id);
  logAdmin(req,`STATUS:${status}`,id);
  void sendDiscordLog("Serverstatus geändert", "Ein Admin hat einen Serverstatus geändert.", [{name:"Server-ID",value:String(id)},{name:"Status",value:status},{name:"Admin",value:req.session.admin.username}]);
  res.redirect("/admin");
});
app.post("/admin/server/:id/tags", isAdmin, requirePermission("manage_servers"), (req,res) => {
  const id = Number(req.params.id);
  const tags = cleanText(req.body.custom_tags,300).split(",").map(x=>cleanText(x,32)).filter(Boolean).slice(0,8);
  db.prepare("UPDATE servers SET verified=?,quality_checked=?,custom_tags=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
    .run(req.body.verified==="on"?1:0,req.body.quality_checked==="on"?1:0,JSON.stringify(tags),id);
  logAdmin(req,"TAGS_UPDATED",id);
  void sendDiscordLog("Server-Tags aktualisiert", "Ein Admin hat Moderations-Tags geändert.", [{name:"Server-ID",value:String(id)},{name:"Admin",value:req.session.admin.username}]);
  res.redirect("/admin");
});

app.get("/support", (_req, res) => {
  const url = process.env.SUPPORT_DISCORD_URL || "";
  if (!url || !validHttpUrl(url)) return res.status(503).send(renderPage("Support", `<section class="page-intro"><h1>Support<span>.</span></h1><p>Der Support-Link wurde noch nicht eingerichtet.</p></section>`));
  res.redirect(url);
});

app.get("/partners", (_req, res) => {
  const partners = db.prepare("SELECT * FROM partnerships ORDER BY name COLLATE NOCASE ASC").all();
  const cards = partners.map(p => `<article class="server-card partner-card">
    ${p.image_url ? `<img class="server-banner" src="${escapeHtml(p.image_url)}" alt="">` : `<div class="server-banner placeholder"><span>🤝</span></div>`}
    <div class="server-body"><h3>${escapeHtml(p.name)}</h3>${p.description ? `<p class="server-description">${escapeHtml(p.description)}</p>` : ""}
    <div class="server-actions"><a class="button" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">Partner besuchen ↗</a></div></div></article>`).join("");
  res.send(renderPage("Partnerschaften", `<section class="page-intro"><div class="eyebrow">COMMUNITY NETZWERK</div><h1>Unsere <span>Partner.</span></h1><p>Communitys, mit denen EH Roleplay verbunden ist.</p></section>
  ${partners.length ? `<div class="server-grid">${cards}</div>` : `<div class="empty"><div class="empty-icon">🤝</div><h3>Noch keine Partnerschaften</h3><p>Neue Partner werden hier vorgestellt.</p></div>`}`, "partners"));
});

app.get("/legal", (_req,res) => res.send(renderPage("Datenschutz & Hinweise", `<section class="page-intro"><h1>Datenschutz & <span>Hinweise.</span></h1><p>Hier erfährst du, welche Daten EH Roleplay für den Betrieb der Community-Plattform verarbeitet.</p></section><article class="prose">
<h2>1. Verantwortlicher und Kontakt</h2>
<p>EH Roleplay ist ein unabhängiges Community-Projekt für Roblox Notruf Hamburg RP. Die Plattform wird vom EH Roleplay Projektteam betrieben. Bei Fragen zum Datenschutz, zu deinem Konto oder zu veröffentlichten Inhalten kannst du das Team über den <a href="/support">EH Roleplay Support-Discord</a> kontaktieren. Bitte sende dort keine Passwörter, Zugangsdaten oder vertraulichen Tokens.</p>
<h2>2. Daten, die wir verarbeiten</h2>
<p>Wenn du dich mit Discord anmeldest, verarbeiten wir deine Discord-ID, deinen Discord-Benutzernamen, deinen Anzeigenamen und – sofern verfügbar – deine Avatar-Kennung. Eine E-Mail-Adresse wird für neue Discord-Konten nicht angefordert. Außerdem verarbeiten wir die Angaben, die du zu deinem Server einreichst, beispielsweise Name, Beschreibung, Roblox-Servercode, Links, Tags und hochgeladene Bilder.</p>
<p>Für Funktionen der Plattform speichern wir außerdem Upvotes, Kommentare, Premium-Code-Einlösungen und Premium-Status, Serveraufrufe, Klicks auf externe Links, Ingame-Server-Verknüpfungen und Zeitpunkte von Änderungen. Wenn du Support-Tickets nutzt, speichern wir zur Organisation Ticket-ID, Discord-Nutzer-ID, Kanal-ID, Status, Zuständigkeit und Transkript. Ticketnachrichten werden im Discord-Ticket geführt und können beim Abschluss als Transkript in der EH-Datenbank sowie im ausgewählten Discord-Logkanal abgelegt werden.</p>
<h2>3. Freiwillige Profilfreigabe im Support</h2>
<p>Der Support-Bot kann dich fragen, ob er dein EH-Profil für die Bearbeitung deines Tickets ansehen darf. Erst nach deiner ausdrücklichen Zustimmung werden dafür erforderliche Profilinformationen und Metadaten deiner eingetragenen Server abgerufen, etwa Serverstatus, Upvotes, Aufrufe und Kommentare. Die Freigabe ist zeitlich begrenzt und kann widerrufen werden. Ein zuständiges Teammitglied kann nach deiner Zustimmung eine zusätzliche schreibgeschützte Supportansicht öffnen. Passwörter, E-Mail-Adressen, Discord-Tokens und private Discord-Nachrichten werden darüber nicht offengelegt.</p>
<h2>4. Discord und verbundene Community-Server</h2>
<p>Discord OAuth2 wird für die Anmeldung und – nach gesonderter Freigabe – für die Verbindung eines Discord-Servers mit einem EH-Servereintrag verwendet. Bei einer Serververknüpfung speichern wir Discord-Server-ID, Servername und Verbindungsstatus. Der EH-Bot verarbeitet in verbundenen Partner-Servern nur die vorgesehenen Slash-Commands und liest dort keine normalen Chatnachrichten. Im EH-Support-Server kann der Bot Ticketnachrichten verarbeiten, um Supportfunktionen, automatische Antworten und Transkripte bereitzustellen.</p>
<h2>5. Upvotes, Cookies und Premium</h2>
<p>Upvotes sind nur mit einem angemeldeten EH-Profil möglich. Der Cooldown wird serverseitig an dein EH-Konto gebunden und gilt damit auch auf mehreren Geräten. Wenn dein Discord-Konto mit EH Roleplay verbunden ist, wird dieselbe Discord-Identität für Website-Upvotes und den Discord-Befehl verwendet. Es gilt ein Limit von 24 Stunden; bestätigte Mitglieder des EH-Support-Discords können alle 12 Stunden abstimmen. Wenn du Upvote-Erinnerungen aktivierst, kann der Bot dir nach Ablauf des Cooldowns eine Discord-Direktnachricht senden. Diese Einstellung kannst du in deinem Profil ändern.</p>
<h2>6. Hosting, Datenbank und Sicherheit</h2>
<p>Die Website wird über Railway bereitgestellt. Für den Betrieb werden technisch erforderliche Verbindungsdaten wie IP-Adresse, Zeitpunkt, angeforderte URL und Browserinformationen verarbeitet. Konten, Servereinträge, Kommentare, Upvotes, Premium-Codes, Sitzungen und Uploads werden in der für EH Roleplay eingerichteten Datenbank und im persistenten Speicher abgelegt. Administrator- und Sicherheitsereignisse können zur Missbrauchsabwehr protokolliert werden. Zugriffe auf interne Verwaltungsdaten sind auf berechtigte Teammitglieder beschränkt.</p>
<h2>7. Zwecke und Rechtsgrundlagen</h2>
<p>Wir verarbeiten Daten, um Nutzerkonten bereitzustellen, Servereinträge zu veröffentlichen und zu moderieren, Community-Funktionen anzubieten, Supportanfragen zu bearbeiten und die Sicherheit der Plattform zu gewährleisten. Die konkrete Rechtsgrundlage richtet sich nach dem jeweiligen Vorgang und den geltenden Datenschutzvorschriften. Soweit eine Verarbeitung auf deiner Einwilligung beruht, kannst du diese mit Wirkung für die Zukunft widerrufen.</p>
<h2>8. Speicherdauer und Löschung</h2>
<p>Wir speichern personenbezogene Daten nur so lange, wie sie für die genannten Zwecke benötigt werden oder gesetzliche Pflichten eine längere Aufbewahrung verlangen. Du kannst im Support-Discord Auskunft, Berichtigung oder Löschung deiner Kontodaten anfragen. Bestimmte Sicherheits- oder Transaktionsnachweise können im erforderlichen Umfang länger gespeichert bleiben. Backups werden im Rahmen des technischen Sicherungskonzepts überschrieben oder gelöscht.</p>
<h2>9. Weitergabe an andere Dienste</h2>
<p>Für Anmeldung und Bot-Funktionen werden Daten an Discord übermittelt. Für Hosting und Bereitstellung werden technisch erforderliche Daten durch Railway verarbeitet. Beim Abruf des Ingame-Status wird die öffentliche EH-API von Emergency Hamburg abgefragt. Externe Links, die du über Servereinträge aufrufst, unterliegen den Datenschutzbedingungen der jeweiligen Anbieter. Wir verkaufen keine personenbezogenen Daten.</p>
<h2>10. Deine Rechte und Beschwerden</h2>
<p>Nach den anwendbaren Datenschutzvorschriften kannst du insbesondere Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und – soweit einschlägig – Widerspruch verlangen. Du hast außerdem das Recht, dich bei einer zuständigen Datenschutzaufsichtsbehörde zu beschweren. Für Datenschutzanfragen und Löschwünsche erreichst du das EH Roleplay Team über den <a href="/support">Support-Discord</a>.</p>
<h2>11. Unabhängigkeit und externe Marken</h2>
<p>EH Roleplay ist ein unabhängiges Community-Projekt und wird nicht von Roblox oder den Betreibern von Notruf Hamburg betrieben, gesponsert oder unterstützt. Namen, Marken, Logos und Inhalte Dritter bleiben Eigentum ihrer jeweiligen Rechteinhaber. Bitte veröffentliche nur Inhalte, zu deren Nutzung und Veröffentlichung du berechtigt bist.</p>
<p class="form-note">Diese Informationen beschreiben die technische Verarbeitung der aktuellen Plattform. Sie ersetzen keine individuelle rechtliche Prüfung. Insbesondere müssen die Identität und Anschrift des tatsächlich verantwortlichen Betreibers sowie die konkreten Hosting- und Aufbewahrungsbedingungen im rechtlichen Auftritt der Website korrekt angegeben werden.</p>
</article>`)));

app.use((err,req,res,next) => {
  console.error(err);
  const message = err instanceof multer.MulterError && err.code==="LIMIT_FILE_SIZE" ? "Bilddatei ist größer als 4 MB." : (err.message || "Unbekannter Fehler");
  res.status(400).send(renderPage("Fehler", `<div class="notice error"><h1>Das hat nicht geklappt.</h1><p>${escapeHtml(message)}</p><a class="button" href="/submit">Zurück</a></div>`));
});

const httpServer = app.listen(PORT, () => {
  console.info(`[startup] EH Roleplay v4.2.0 gestartet auf Port ${PORT}`);
  console.info(`[startup] Build-ID: ${process.env.RENDER_GIT_COMMIT || "lokal/commit-nicht-verfügbar"}`);
});
httpServer.on("error", (err) => console.error("[startup] HTTP-Serverfehler", { message: err.message, code: err.code }));
process.on("unhandledRejection", (reason) => console.error("[process] Unhandled Promise Rejection", { message: reason?.message || String(reason) }));
process.on("uncaughtException", (err) => {
  console.error("[process] Uncaught Exception", { message: err.message, stack: err.stack });
  process.exit(1);
});
if (mongoDb) void persistSnapshot();
async function shutdown() {
  httpServer.close();
  try { await supportBot.destroy(); } catch (_) {}
  try { await persistSnapshot(); } catch (_) {}
  db.close();
  if (mongoClient) await mongoClient.close();
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
})();
