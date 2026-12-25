import { renderSVG } from "uqr";

export interface PanelOptions {
  origin: string;
  secret: string;
  nodeName: string;
  primaryVlessUri: string;
  subUrl: string;
  singBoxUrl: string;
  clashUrl: string;
  colo: string;
  country: string;
  proxyIpDefault: string;
  nodeCount: number;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function encodeBase64Safe(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function renderIconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="shield" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="50%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#22d3ee"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <circle cx="256" cy="256" r="176" fill="none" stroke="rgba(56,189,248,0.18)" stroke-width="4"/>
  <path d="M256 88L392 140V250C392 336 332 406 256 432C180 406 120 336 120 250V140L256 88Z" fill="rgba(56,189,248,0.1)" stroke="url(#shield)" stroke-width="20" stroke-linejoin="round"/>
  <path d="M276 164L194 274H252L236 352L318 242H260L276 164Z" fill="url(#shield)"/>
</svg>`;
}

export function renderManifestJson(secret: string): string {
  const encodedSecret = encodeURIComponent(secret);
  return JSON.stringify(
    {
      name: "KazumaVPN",
      short_name: "KazumaVPN",
      description: "Панель управления KazumaVPN для iPhone",
      start_url: `/${encodedSecret}`,
      scope: "/",
      display: "standalone",
      background_color: "#090d16",
      theme_color: "#090d16",
      lang: "ru",
      icons: [
        {
          src: "/icon.svg",
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any maskable",
        },
      ],
    },
    null,
    2,
  );
}

export function renderDecoyHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Edge Status</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0b0f17;
      color: #e2e8f0;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 420px;
      padding: 32px;
      border-radius: 16px;
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.14);
      text-align: center;
    }
    .dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #22c55e;
      box-shadow: 0 0 12px rgba(34, 197, 94, 0.65);
      margin-right: 8px;
      vertical-align: middle;
    }
    h1 {
      font-size: 20px;
      font-weight: 600;
      margin-bottom: 10px;
      letter-spacing: -0.02em;
    }
    p {
      color: #94a3b8;
      font-size: 14px;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1><span class="dot"></span>Service Operational</h1>
    <p>All edge systems are running normally. No action is required.</p>
  </main>
</body>
</html>`;
}

export function renderSetupNeededHtml(): string {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>KazumaVPN — Требуется настройка</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
      background: radial-gradient(circle at top, #172554 0%, #090d16 55%);
      color: #f8fafc;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 460px;
      padding: 28px;
      border-radius: 24px;
      background: rgba(15, 23, 42, 0.82);
      border: 1px solid rgba(148, 163, 184, 0.2);
      backdrop-filter: blur(20px);
    }
    h1 { font-size: 22px; margin-bottom: 12px; }
    p { color: #cbd5e1; font-size: 14px; line-height: 1.55; margin-bottom: 14px; }
    code {
      display: block;
      background: #020617;
      border: 1px solid rgba(56, 189, 248, 0.25);
      border-radius: 12px;
      padding: 12px 14px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      color: #38bdf8;
      margin: 10px 0 16px;
      overflow-x: auto;
    }
    ol { padding-left: 18px; color: #cbd5e1; font-size: 14px; line-height: 1.65; }
    li { margin-bottom: 6px; }
  </style>
</head>
<body>
  <main class="card">
    <h1>Нужно задать секрет UUID</h1>
    <p>Сервер KazumaVPN уже запущен, но переменная окружения <strong>UUID</strong> ещё не добавлена.</p>
    <ol>
      <li>Откройте Cloudflare Dashboard → Workers &amp; Pages → <strong>kazumavpn</strong>.</li>
      <li>Перейдите в <strong>Settings → Variables and Secrets</strong>.</li>
      <li>Добавьте Secret с именем <strong>UUID</strong> и значением случайного UUID v4.</li>
    </ol>
    <code>wrangler secret put UUID</code>
    <p style="margin-bottom:0;color:#94a3b8;font-size:13px;">После сохранения откройте <code>/ваш-UUID</code> для входа в панель управления.</p>
  </main>
</body>
</html>`;
}

export function renderQrSvg(text: string): string {
  return renderSVG(text, {
    ecc: "M",
    border: 2,
    whiteColor: "#ffffff",
    blackColor: "#090d16",
  });
}

export function renderPanelHtml(opts: PanelOptions): string {
  const initialQrSvg = renderQrSvg(opts.subUrl);
  const encodedSub = encodeURIComponent(opts.subUrl);
  const encodedSingBox = encodeURIComponent(opts.singBoxUrl);
  const encodedName = encodeURIComponent(opts.nodeName);
  const shadowrocketSub = encodeBase64Safe(opts.subUrl);

  const deepLinks = {
    hiddify: `hiddify://import/${opts.subUrl}#${encodedName}`,
    streisand: `streisand://import/${opts.subUrl}#${encodedName}`,
    singbox: `sing-box://import-remote-profile?url=${encodedSingBox}#${encodedName}`,
    v2box: `v2box://install-sub?url=${encodedSub}&name=${encodedName}`,
    shadowrocket: `shadowrocket://add/sub://${shadowrocketSub}?remarks=${encodedName}`,
  };

  const clientState = safeJsonForScript({
    origin: opts.origin,
    secret: opts.secret,
    nodeName: opts.nodeName,
    subUrl: opts.subUrl,
    singBoxUrl: opts.singBoxUrl,
    clashUrl: opts.clashUrl,
    vlessUri: opts.primaryVlessUri,
    proxyIpDefault: opts.proxyIpDefault,
  });

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#090d16" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="KazumaVPN" />
  <meta name="robots" content="noindex,nofollow" />
  <title>${escapeHtml(opts.nodeName)} — Панель для iPhone</title>
  <link rel="icon" type="image/svg+xml" href="/icon.svg" />
  <link rel="apple-touch-icon" href="/icon.svg" />
  <link rel="manifest" href="/manifest-${encodeURIComponent(opts.secret)}.webmanifest" />
  <style>
    :root {
      color-scheme: dark;
      --bg: #090d16;
      --card: rgba(15, 23, 42, 0.72);
      --card-border: rgba(148, 163, 184, 0.16);
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --accent-2: #6366f1;
      --success: #22c55e;
      --radius: 22px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    body {
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", sans-serif;
      background:
        radial-gradient(600px 320px at 50% -60px, rgba(56, 189, 248, 0.22), transparent 70%),
        radial-gradient(500px 300px at 100% 20%, rgba(99, 102, 241, 0.16), transparent 65%),
        var(--bg);
      color: var(--text);
      padding: calc(env(safe-area-inset-top) + 18px) 16px calc(env(safe-area-inset-bottom) + 36px);
      line-height: 1.45;
    }
    .container {
      width: 100%;
      max-width: 520px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 2px 6px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand img {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(56, 189, 248, 0.22);
    }
    .brand h1 {
      font-size: 21px;
      font-weight: 700;
      letter-spacing: -0.025em;
    }
    .brand p {
      font-size: 12px;
      color: var(--muted);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      background: rgba(34, 197, 94, 0.12);
      color: #86efac;
      border: 1px solid rgba(34, 197, 94, 0.28);
    }
    .badge::before {
      content: "";
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 8px var(--success);
    }
    .card {
      background: var(--card);
      border: 1px solid var(--card-border);
      border-radius: var(--radius);
      padding: 18px;
      backdrop-filter: blur(22px);
      -webkit-backdrop-filter: blur(22px);
      box-shadow: 0 12px 32px rgba(2, 6, 23, 0.35);
    }
    .card-title {
      font-size: 15px;
      font-weight: 650;
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      letter-spacing: -0.01em;
    }
    .proto-pill {
      font-size: 11px;
      font-weight: 600;
      color: #bae6fd;
      background: rgba(56, 189, 248, 0.12);
      border: 1px solid rgba(56, 189, 248, 0.26);
      border-radius: 999px;
      padding: 4px 9px;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 14px;
    }
    .stat {
      background: rgba(2, 6, 23, 0.52);
      border: 1px solid rgba(148, 163, 184, 0.12);
      border-radius: 14px;
      padding: 10px;
    }
    .stat-label {
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 2px;
    }
    .stat-value {
      font-size: 15px;
      font-weight: 700;
      color: var(--text);
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      padding: 13px 16px;
      border-radius: 14px;
      border: 1px solid rgba(148, 163, 184, 0.18);
      background: rgba(30, 41, 59, 0.72);
      color: var(--text);
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease;
    }
    .btn:active { transform: scale(0.98); }
    .btn-primary {
      background: linear-gradient(135deg, #0ea5e9, #6366f1);
      border-color: rgba(125, 211, 252, 0.4);
      color: #fff;
      box-shadow: 0 8px 20px rgba(14, 165, 233, 0.28);
    }
    .import-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .import-grid .full { grid-column: 1 / -1; }
    .btn-sub {
      flex-direction: column;
      gap: 2px;
      padding: 12px 10px;
      text-align: center;
    }
    .btn-sub span {
      font-size: 11px;
      font-weight: 500;
      color: rgba(226, 232, 240, 0.78);
    }
    .tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      background: rgba(2, 6, 23, 0.65);
      border-radius: 12px;
      padding: 4px;
      margin-bottom: 14px;
    }
    .tab {
      border: 0;
      background: transparent;
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      padding: 8px 6px;
      border-radius: 9px;
      cursor: pointer;
    }
    .tab.active {
      background: rgba(56, 189, 248, 0.18);
      color: #e0f2fe;
    }
    .qr-wrap {
      display: flex;
      justify-content: center;
      align-items: center;
      background: #fff;
      border-radius: 16px;
      padding: 12px;
      width: 220px;
      height: 220px;
      margin: 0 auto 10px;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35);
    }
    .qr-wrap svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .qr-hint {
      text-align: center;
      font-size: 12px;
      color: var(--muted);
    }
    .copy-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .copy-item {
      background: rgba(2, 6, 23, 0.52);
      border: 1px solid rgba(148, 163, 184, 0.14);
      border-radius: 14px;
      padding: 12px;
    }
    .copy-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }
    .copy-head strong { font-size: 13px; }
    .copy-btn {
      border: 0;
      background: rgba(56, 189, 248, 0.16);
      color: #7dd3fc;
      border-radius: 9px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .copy-val {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
      color: #cbd5e1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .proxy-row {
      display: flex;
      gap: 8px;
      margin-top: 8px;
    }
    .proxy-input {
      flex: 1;
      min-width: 0;
      background: rgba(2, 6, 23, 0.65);
      border: 1px solid rgba(148, 163, 184, 0.24);
      border-radius: 12px;
      padding: 11px 12px;
      color: var(--text);
      font-size: 13px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .proxy-input:focus {
      outline: none;
      border-color: var(--accent);
    }
    .proxy-row .btn {
      width: auto;
      padding: 0 16px;
      white-space: nowrap;
    }
    .note {
      font-size: 12.5px;
      color: var(--muted);
      line-height: 1.5;
    }
    .steps {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 12px;
    }
    .step {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      font-size: 13.5px;
      color: #e2e8f0;
    }
    .step-num {
      flex: 0 0 24px;
      height: 24px;
      border-radius: 50%;
      background: rgba(56, 189, 248, 0.16);
      border: 1px solid rgba(56, 189, 248, 0.35);
      color: #7dd3fc;
      display: grid;
      place-items: center;
      font-size: 12px;
      font-weight: 700;
    }
    .store-links {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      margin-top: 8px;
    }
    .store-link {
      font-size: 12px;
      color: #bae6fd;
      text-decoration: none;
      background: rgba(2, 6, 23, 0.5);
      border: 1px solid rgba(148, 163, 184, 0.14);
      border-radius: 10px;
      padding: 8px 10px;
      text-align: center;
    }
    .toast {
      position: fixed;
      left: 50%;
      bottom: calc(env(safe-area-inset-bottom) + 20px);
      transform: translate(-50%, 16px);
      background: rgba(15, 23, 42, 0.96);
      border: 1px solid rgba(56, 189, 248, 0.4);
      color: #f8fafc;
      padding: 10px 18px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease, transform 0.2s ease;
      z-index: 50;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
    }
    .toast.show {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  </style>
</head>
<body>
  <main class="container">
    <header class="header">
      <div class="brand">
        <img src="/icon.svg" alt="KazumaVPN" />
        <div>
          <h1>${escapeHtml(opts.nodeName)}</h1>
          <p>Личный VPN на Cloudflare Workers</p>
        </div>
      </div>
      <span class="badge">Online</span>
    </header>

    <section class="card">
      <div class="card-title">
        <span>Статус узла</span>
        <span class="proto-pill">VLESS • WS • TLS • ED</span>
      </div>
      <div class="stats-grid">
        <div class="stat">
          <div class="stat-label">Узел CF</div>
          <div class="stat-value" id="stat-colo">${escapeHtml(opts.colo)}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Локация</div>
          <div class="stat-value" id="stat-country">${escapeHtml(opts.country)}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Задержка</div>
          <div class="stat-value" id="stat-ping">— мс</div>
        </div>
      </div>
      <div class="copy-item" style="margin-bottom:12px;">
        <div class="copy-head">
          <strong>Выходной IP (Instagram / TikTok)</strong>
          <span class="proto-pill" id="egress-code">—</span>
        </div>
        <div class="copy-val" id="egress-summary">Проверяю внешний адрес узла...</div>
      </div>
      <button type="button" class="btn" id="btn-ping">Проверить задержку и выходной IP</button>
    </section>

    <section class="card">
      <div class="card-title">
        <span>Подключение в 1 тап на iPhone</span>
        <span class="proto-pill">${opts.nodeCount} узл.</span>
      </div>
      <div class="import-grid">
        <a class="btn btn-primary btn-sub full" id="link-hiddify" href="${escapeHtml(deepLinks.hiddify)}">
          Открыть в Hiddify
          <span>Рекомендуется • Бесплатно в App Store</span>
        </a>
        <a class="btn btn-sub" id="link-streisand" href="${escapeHtml(deepLinks.streisand)}">
          Streisand
          <span>Бесплатно</span>
        </a>
        <a class="btn btn-sub" id="link-singbox" href="${escapeHtml(deepLinks.singbox)}">
          sing-box
          <span>Профиль JSON</span>
        </a>
        <a class="btn btn-sub" id="link-v2box" href="${escapeHtml(deepLinks.v2box)}">
          V2Box
          <span>Бесплатно</span>
        </a>
        <a class="btn btn-sub" id="link-shadowrocket" href="${escapeHtml(deepLinks.shadowrocket)}">
          Shadowrocket
          <span>Если куплен</span>
        </a>
      </div>
    </section>

    <section class="card">
      <div class="card-title">
        <span>QR-код для сканирования</span>
      </div>
      <div class="tabs" role="tablist">
        <button type="button" class="tab active" data-qr="sub">Подписка</button>
        <button type="button" class="tab" data-qr="singbox">sing-box</button>
        <button type="button" class="tab" data-qr="vless">VLESS</button>
      </div>
      <div class="qr-wrap" id="qr-container">${initialQrSvg}</div>
      <p class="qr-hint" id="qr-hint">Отсканируйте камерой iPhone или из приложения Hiddify / Streisand.</p>
    </section>

    <section class="card">
      <div class="card-title">
        <span>Ссылки и быстрое копирование</span>
      </div>
      <div class="copy-list">
        <div class="copy-item">
          <div class="copy-head">
            <strong>Универсальная подписка</strong>
            <button type="button" class="copy-btn" data-copy="sub">Копировать</button>
          </div>
          <div class="copy-val" id="val-sub">${escapeHtml(opts.subUrl)}</div>
        </div>
        <div class="copy-item">
          <div class="copy-head">
            <strong>Профиль sing-box</strong>
            <button type="button" class="copy-btn" data-copy="singbox">Копировать</button>
          </div>
          <div class="copy-val" id="val-singbox">${escapeHtml(opts.singBoxUrl)}</div>
        </div>
        <div class="copy-item">
          <div class="copy-head">
            <strong>Прямая VLESS-ссылка</strong>
            <button type="button" class="copy-btn" data-copy="vless">Копировать</button>
          </div>
          <div class="copy-val" id="val-vless">${escapeHtml(opts.primaryVlessUri)}</div>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-title">
        <span>Резервный ProxyIP</span>
      </div>
      <p class="note">Необязательно. Помогает открывать сайты, которые сами работают за Cloudflare (например, host или host:port).</p>
      <div class="proxy-row">
        <input type="text" class="proxy-input" id="proxy-input" value="${escapeHtml(opts.proxyIpDefault)}" placeholder="например: proxy.example.com:443" autocomplete="off" autocapitalize="off" spellcheck="false" />
        <button type="button" class="btn btn-primary" id="btn-apply-proxy">Применить</button>
      </div>
      <p class="note" style="margin-top:8px;" id="proxy-status">Используется конфигурация по умолчанию.</p>
    </section>

    <section class="card">
      <div class="card-title">
        <span>Как подключить iPhone за 1 минуту</span>
      </div>
      <div class="steps">
        <div class="step">
          <span class="step-num">1</span>
          <div>Установите бесплатный клиент из App Store — лучше всего <strong>Hiddify</strong> или <strong>Streisand</strong>.</div>
        </div>
        <div class="step">
          <span class="step-num">2</span>
          <div>Нажмите <strong>«Открыть в Hiddify»</strong> выше — профиль добавится автоматически.</div>
        </div>
        <div class="step">
          <span class="step-num">3</span>
          <div>Нажмите большую кнопку подключения в приложении и разрешите добавление конфигурации VPN в iOS.</div>
        </div>
      </div>
      <p class="note">Совет: нажмите «Поделиться» в Safari → <strong>«На экран «Домой»»</strong>, чтобы панель KazumaVPN открывалась как приложение.</p>
      <div class="store-links">
        <a class="store-link" href="https://apps.apple.com/app/hiddify-proxy-vpn/id6596777532" target="_blank" rel="noopener">App Store: Hiddify</a>
        <a class="store-link" href="https://apps.apple.com/app/streisand/id6450534064" target="_blank" rel="noopener">App Store: Streisand</a>
        <a class="store-link" href="https://apps.apple.com/app/sing-box-vt/id6673731168" target="_blank" rel="noopener">App Store: sing-box</a>
        <a class="store-link" href="https://apps.apple.com/app/v2box-v2ray-client/id6446814690" target="_blank" rel="noopener">App Store: V2Box</a>
      </div>
    </section>
  </main>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>

  <script>
    const STATE = ${clientState};
    let activeQrMode = "sub";
    let customProxy = "";

    const toastEl = document.getElementById("toast");
    let toastTimer = null;
    function showToast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
    }

    function base64Utf8(str) {
      const bytes = new TextEncoder().encode(str);
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    }

    function computeUrls() {
      const sub = new URL(STATE.subUrl);
      const sb = new URL(STATE.singBoxUrl);
      const clash = new URL(STATE.clashUrl);
      let vless = STATE.vlessUri;

      if (customProxy) {
        sub.searchParams.set("proxyip", customProxy);
        sb.searchParams.set("proxyip", customProxy);
        clash.searchParams.set("proxyip", customProxy);
        try {
          const parsed = new URL(vless);
          parsed.searchParams.set("path", "/ws?ed=2048&proxyip=" + encodeURIComponent(customProxy));
          vless = parsed.toString();
        } catch {}
      }

      return {
        sub: sub.toString(),
        singbox: sb.toString(),
        clash: clash.toString(),
        vless,
      };
    }

    async function refreshQr(text) {
      const qrBox = document.getElementById("qr-container");
      try {
        const res = await fetch(
          "/api/" + encodeURIComponent(STATE.secret) + "/qr?text=" + encodeURIComponent(text),
          { cache: "no-store" }
        );
        if (!res.ok) throw new Error("QR error");
        qrBox.innerHTML = await res.text();
      } catch {
        showToast("Не удалось обновить QR-код");
      }
    }

    function applyUrls(shouldRefreshQr) {
      const urls = computeUrls();
      const nameEnc = encodeURIComponent(STATE.nodeName);

      document.getElementById("val-sub").textContent = urls.sub;
      document.getElementById("val-singbox").textContent = urls.singbox;
      document.getElementById("val-vless").textContent = urls.vless;

      document.getElementById("link-hiddify").href = "hiddify://import/" + urls.sub + "#" + nameEnc;
      document.getElementById("link-streisand").href = "streisand://import/" + urls.sub + "#" + nameEnc;
      document.getElementById("link-singbox").href = "sing-box://import-remote-profile?url=" + encodeURIComponent(urls.singbox) + "#" + nameEnc;
      document.getElementById("link-v2box").href = "v2box://install-sub?url=" + encodeURIComponent(urls.sub) + "&name=" + nameEnc;
      document.getElementById("link-shadowrocket").href = "shadowrocket://add/sub://" + base64Utf8(urls.sub) + "?remarks=" + nameEnc;

      if (shouldRefreshQr) {
        const text = activeQrMode === "singbox" ? urls.singbox : activeQrMode === "vless" ? urls.vless : urls.sub;
        refreshQr(text);
      }
    }

    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        activeQrMode = tab.getAttribute("data-qr") || "sub";
        const hint = document.getElementById("qr-hint");
        if (activeQrMode === "singbox") {
          hint.textContent = "Профиль JSON для приложения sing-box на iPhone.";
        } else if (activeQrMode === "vless") {
          hint.textContent = "Прямой ключ VLESS (один узел без автообновления).";
        } else {
          hint.textContent = "Отсканируйте камерой iPhone или из приложения Hiddify / Streisand.";
        }
        applyUrls(true);
      });
    });

    document.querySelectorAll("[data-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const key = btn.getAttribute("data-copy");
        const urls = computeUrls();
        const value = urls[key] || urls.sub;
        try {
          await navigator.clipboard.writeText(value);
          showToast("Скопировано в буфер");
        } catch {
          const temp = document.createElement("textarea");
          temp.value = value;
          document.body.appendChild(temp);
          temp.select();
          document.execCommand("copy");
          temp.remove();
          showToast("Скопировано в буфер");
        }
      });
    });

    document.getElementById("btn-apply-proxy").addEventListener("click", () => {
      customProxy = document.getElementById("proxy-input").value.trim();
      const status = document.getElementById("proxy-status");
      status.textContent = customProxy
        ? "Активен ProxyIP: " + customProxy + ". Ссылки и QR обновлены."
        : "Используется конфигурация по умолчанию.";
      applyUrls(true);
      showToast(customProxy ? "ProxyIP применён" : "ProxyIP сброшен");
    });

    async function checkEgress() {
      const codeEl = document.getElementById("egress-code");
      const summaryEl = document.getElementById("egress-summary");
      try {
        const res = await fetch("/api/" + encodeURIComponent(STATE.secret) + "/egress", { cache: "no-store" });
        const data = await res.json();
        if (!data.ok) {
          codeEl.textContent = "—";
          summaryEl.textContent = data.error || "Не удалось определить выходной IP";
          return;
        }
        codeEl.textContent = data.countryCode || "OK";
        const parts = [data.country, data.city, data.ip, data.isp].filter(Boolean);
        summaryEl.textContent = parts.join(" • ");
      } catch {
        codeEl.textContent = "—";
        summaryEl.textContent = "Не удалось проверить выходной IP";
      }
    }

    async function measurePing() {
      const btn = document.getElementById("btn-ping");
      const pingEl = document.getElementById("stat-ping");
      btn.disabled = true;
      btn.textContent = "Проверяю...";
      const start = performance.now();
      try {
        const [pingRes] = await Promise.all([
          fetch("/api/" + encodeURIComponent(STATE.secret) + "/ping", { cache: "no-store" }),
          checkEgress(),
        ]);
        const ms = Math.round(performance.now() - start);
        const data = await pingRes.json();
        pingEl.textContent = ms + " мс";
        if (data.colo) document.getElementById("stat-colo").textContent = data.colo;
        if (data.country) document.getElementById("stat-country").textContent = data.country;
        showToast("Отклик: " + ms + " мс");
      } catch {
        pingEl.textContent = "Ошибка";
        showToast("Не удалось проверить задержку");
      } finally {
        btn.disabled = false;
        btn.textContent = "Проверить задержку и выходной IP";
      }
    }

    document.getElementById("btn-ping").addEventListener("click", measurePing);
    measurePing();
  </script>
</body>
</html>`;
}
