const crypto = require("node:crypto");

const PREMIUM_FRAMES = Object.freeze({
  aurora: { label: "Aurora", description: "Fließender Polarlicht-Rahmen", className: "premium-frame-aurora" },
  snow: { label: "Schnee", description: "Sanft fallende Schneeflocken", className: "premium-frame-snow" },
  christmas: { label: "Weihnachten", description: "Festlicher Rot-Grün-Gold-Rahmen", className: "premium-frame-christmas" },
  gold: { label: "Gold", description: "Eleganter goldener Schimmer", className: "premium-frame-gold" },
  neon: { label: "Neon", description: "Animierter Neon-Akzent", className: "premium-frame-neon" }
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

module.exports = {
  PREMIUM_FRAMES,
  normalizePremiumCode,
  premiumCodeHash,
  createPremiumCode,
  isValidPremiumDuration
};
