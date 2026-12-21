import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getWaConfig() {
  const provider = (process.env.WA_GATEWAY_PROVIDER || 'fonnte').trim().toLowerCase();
  const token = (process.env.WA_GATEWAY_TOKEN || '').trim();
  const url = (process.env.WA_GATEWAY_URL || '').trim();
  const configured = Boolean(token && (provider === 'fonnte' || url));
  return { provider, token, url, configured };
}

function normalizePhone(input: string): string {
  const digits = String(input || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/wa/status', (_req, res) => {
    const cfg = getWaConfig();
    res.json({
      configured: cfg.configured,
      provider: cfg.configured ? cfg.provider : 'wa_me',
      modeLabel: cfg.configured
        ? `Gateway Server (${cfg.provider.toUpperCase()})`
        : 'WhatsApp Web Langsung (wa.me)',
    });
  });

  app.post('/api/wa/send', async (req, res) => {
    try {
      const cfg = getWaConfig();
      const phone = normalizePhone(req.body?.phone);
      const message = String(req.body?.message || '').trim();

      if (!/^[0-9]{8,20}$/.test(phone)) {
        res.status(400).json({ ok: false, error: 'Nomor WhatsApp tidak valid.' });
        return;
      }
      if (!message || message.length > 1200) {
        res.status(400).json({ ok: false, error: 'Isi pesan wajib diisi (maks. 1200 karakter).' });
        return;
      }

      if (!cfg.configured) {
        res.status(200).json({
          ok: false,
          fallbackWaMe: true,
          phone,
          error:
            'Gateway server WhatsApp belum dikonfigurasi pada environment variable. Gunakan tautan WhatsApp Web (wa.me).',
        });
        return;
      }

      let endpoint = cfg.url;
      let headers: Record<string, string> = {};
      let body: string | URLSearchParams;

      if (cfg.provider === 'fonnte') {
        endpoint = cfg.url || 'https://api.fonnte.com/send';
        headers = { Authorization: cfg.token };
        body = new URLSearchParams({ target: phone, message, countryCode: '62' });
      } else if (cfg.provider === 'wablas') {
        endpoint = cfg.url;
        headers = {
          Authorization: cfg.token,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({ phone, message });
      } else {
        endpoint = cfg.url;
        headers = {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({ phone, target: phone, message });
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      let upstream: Response;
      try {
        upstream = await fetch(endpoint, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      const rawText = await upstream.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }

      const gatewayFailed =
        !upstream.ok ||
        (parsed && (parsed.status === false || parsed.ok === false || parsed.success === false));

      if (gatewayFailed) {
        const reason =
          (parsed && (String(parsed.reason || parsed.message || parsed.error || ''))) ||
          `HTTP ${upstream.status}`;
        res.status(502).json({
          ok: false,
          phone,
          error: `Pengiriman gateway gagal: ${reason.slice(0, 200)}`,
        });
        return;
      }

      res.json({
        ok: true,
        phone,
        provider: cfg.provider,
        detail: (parsed && String(parsed.detail || parsed.message || 'Pesan diteruskan ke gateway')) || 'Terkirim',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan jaringan server.';
      res.status(500).json({ ok: false, error: msg.slice(0, 220) });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server e-Presensi berjalan pada http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
