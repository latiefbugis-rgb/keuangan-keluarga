// Titik masuk untuk Vercel (serverless). Semua permintaan diarahkan ke sini oleh vercel.json.
import { createApp, prepareStore, checkEnv, sessionSecret } from "../server.js";
import { openStore } from "../lib/store.js";

let ready = null;

async function build() {
  const env = process.env;
  const problem = checkEnv(env, { requirePassword: true }) ||
    (!env.DATABASE_URL ? "DATABASE_URL belum diisi. Tempel connection string dari Neon di Vercel → Settings → Environment Variables." : null);
  if (problem) throw Object.assign(new Error(problem), { setup: true });
  const store = await openStore(); // memakai DATABASE_URL (PostgreSQL)
  await prepareStore(store);
  return createApp(store, { password: env.APP_PASSWORD, secret: sessionSecret(env) });
}

export default async function handler(req, res) {
  try {
    ready ??= build();
    const app = await ready;
    return app(req, res);
  } catch (err) {
    ready = null; // coba lagi pada permintaan berikutnya
    console.error("[startup]", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pengaturan belum lengkap</title><body style="font-family:system-ui;max-width:36rem;margin:3rem auto;padding:0 1rem">
<h1>Keuangan Keluarga belum siap</h1><p>${err.setup ? err.message.replace(/[<>&]/g, "") : "Gagal terhubung ke database. Periksa DATABASE_URL di pengaturan Vercel, lalu deploy ulang."}</p></body>`);
  }
}
