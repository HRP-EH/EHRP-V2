const crypto = require("node:crypto");

const PREMIUM_FRAMES = Object.freeze({
  aurora: { label: "Aurora", description: "Fließende Aurora-Wellen über der ganzen Karte", className: "premium-frame-aurora" },
  snow: { label: "Schnee", description: "Dichter, sanft fallender Schnee über der Karte", className: "premium-frame-snow" },
  christmas: { label: "Weihnachten", description: "Weihnachtslichter, Geschenke und ein fahrender Weihnachtsmann", className: "premium-frame-christmas" },
  gold: { label: "Gold", description: "Goldene Lichtbahnen und funkelnde Partikel", className: "premium-frame-gold" },
  neon: { label: "Neon", description: "Bewegte Neon-Wellen und Lichtimpulse", className: "premium-frame-neon" }
});

function normalizePremiumCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function premiumCodeHash(code) {
  return crypto.createHash("sha256").update(normalizePremiumCode(code)).digest("hex");
}

function createPremiumCode() {
  const raw = crypto.randomBytes(16).toString("hex").toUpperCase();
  return `EHRP-${raw.match(/.{1,8}/g).join("-")}`;
}

function isValidPremiumDuration(days) {
  return [0, 30, 90, 365].includes(Number(days));
}

const PREMIUM_DURATION_PRESETS = Object.freeze({
  '1h': 60 * 60,
  '3h': 3 * 60 * 60,
  '6h': 6 * 60 * 60,
  '12h': 12 * 60 * 60,
  '1d': 24 * 60 * 60,
  '3d': 3 * 24 * 60 * 60,
  '7d': 7 * 24 * 60 * 60,
  '10d': 10 * 24 * 60 * 60,
  '14d': 14 * 24 * 60 * 60,
  '30d': 30 * 24 * 60 * 60,
  '60d': 60 * 24 * 60 * 60,
  '90d': 90 * 24 * 60 * 60,
  '180d': 180 * 24 * 60 * 60,
  '365d': 365 * 24 * 60 * 60,
  'perma': 0
});

function parsePremiumDuration(input) {
  const value = String(input || '').trim().toLowerCase().replace(/\s+/g, '');
  if (Object.hasOwn(PREMIUM_DURATION_PRESETS, value)) {
    const seconds = PREMIUM_DURATION_PRESETS[value];
    return { seconds, label: formatPremiumDuration(seconds), key: value };
  }
  if (/^(?:permanent|unbefristet|unlimited|0)$/.test(value)) {
    return { seconds: 0, label: 'Unbefristet', key: 'perma' };
  }
  const match = /^(\d{1,4})(h|d)$/.exec(value);
  if (!match) return null;
  const amount = Number(match[1]);
  const seconds = amount * (match[2] === 'h' ? 3600 : 86400);
  if (!Number.isSafeInteger(seconds) || amount < 1 || seconds > 365 * 86400) return null;
  return { seconds, label: formatPremiumDuration(seconds), key: value };
}

function formatPremiumDuration(seconds) {
  const value = Number(seconds);
  if (value === 0) return 'Unbefristet';
  if (!Number.isSafeInteger(value) || value < 0) return 'Unbekannt';
  if (value % 86400 === 0) {
    const days = value / 86400;
    return `${days} ${days === 1 ? 'Tag' : 'Tage'}`;
  }
  if (value % 3600 === 0) {
    const hours = value / 3600;
    return `${hours} ${hours === 1 ? 'Stunde' : 'Stunden'}`;
  }
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  return [hours ? `${hours} Std.` : '', minutes ? `${minutes} Min.` : ''].filter(Boolean).join(' ') || `${value} Sek.`;
}

function legacyDurationDays(seconds) {
  if (Number(seconds) === 0) return 0;
  // Compatibility with the old CHECK constraint; duration_seconds is authoritative.
  if (seconds >= 365 * 86400) return 365;
  if (seconds >= 90 * 86400) return 90;
  return 30;
}

module.exports = {
  PREMIUM_FRAMES,
  normalizePremiumCode,
  premiumCodeHash,
  createPremiumCode,
  isValidPremiumDuration,
  PREMIUM_DURATION_PRESETS,
  parsePremiumDuration,
  formatPremiumDuration,
  legacyDurationDays
};
