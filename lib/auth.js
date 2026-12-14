// Perlindungan kata sandi bersama untuk keluarga (satu kata sandi, sesi lewat cookie bertanda tangan).
import crypto from "node:crypto";

const COOKIE = "kk_session";
const MAX_AGE_DAYS = 30;
const PUBLIC_PATHS = new Set(["/login.html", "/api/login", "/style.css", "/manifest.webmanifest", "/icon.svg"]);

const sha = (s) => crypto.createHash("sha256").update(s).digest();

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((c) => c.trim().split("=")).filter(([k]) => k).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
}

export function createAuth({ password, secret }) {
  // Tanda tangan sesi bergantung pada kata sandi: mengganti kata sandi otomatis mengeluarkan semua perangkat.
  const key = sha(`${secret}:${password}`);
  const sign = (payload) => crypto.createHmac("sha256", key).update(payload).digest("base64url");
  const attempts = new Map(); // ip -> { count, until }

  const makeToken = () => {
    const exp = String(Date.now() + MAX_AGE_DAYS * 86400000);
    return `${exp}.${sign(exp)}`;
  };
  const valid = (token) => {
    if (!token) return false;
    const [exp, sig] = token.split(".");
    if (!exp || !sig || Number(exp) < Date.now()) return false;
    const expected = Buffer.from(sign(exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  };
  const cookie = (req, value, maxAge) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${req.secure ? "; Secure" : ""}`;

  function login(req, res) {
    const ip = req.ip;
    const a = attempts.get(ip);
    if (a && a.count >= 10 && a.until > Date.now()) {
      return res.status(429).json({ error: "Terlalu banyak percobaan. Coba lagi dalam 15 menit." });
    }
    const ok = crypto.timingSafeEqual(sha(String(req.body?.password ?? "")), sha(password));
    if (!ok) {
      const next = a && a.until > Date.now() ? a : { count: 0, until: Date.now() + 15 * 60000 };
      next.count++;
      attempts.set(ip, next);
      return res.status(401).json({ error: "Kata sandi salah." });
    }
    attempts.delete(ip);
    res.setHeader("Set-Cookie", cookie(req, makeToken(), MAX_AGE_DAYS * 86400));
    res.json({ ok: true });
  }

  function logout(req, res) {
    res.setHeader("Set-Cookie", cookie(req, "", 0));
    res.json({ ok: true });
  }

  function guard(req, res, next) {
    if (PUBLIC_PATHS.has(req.path)) return next();
    if (valid(parseCookies(req.headers.cookie)[COOKIE])) return next();
    if (req.path.startsWith("/api/")) return res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
    res.redirect("/login.html");
  }

  return { login, logout, guard };
}
