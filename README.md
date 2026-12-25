# KazumaVPN

Бесплатный личный VPN на **Cloudflare Workers** с протоколом **VLESS over WebSocket + TLS** и удобной **веб-панелью (PWA) для iPhone** на русском языке. Подключение к бесплатным iOS-клиентам из App Store (**Hiddify**, **Streisand**, **sing-box**, **V2Box**) работает в один тап.

## Почему без собственного `.ipa`?

Apple разрешает использовать системный VPN (`NetworkExtension`) только приложениям с платным **Apple Developer Account (\$99/год)** или платным сертификатом подписи. Поэтому **100% бесплатный** путь на iPhone — ваш собственный сервер на Cloudflare Workers + ваша PWA-панель, которую можно добавить на экран «Домой» в Safari + бесплатный клиент из App Store.

## Возможности

- **VLESS over WebSocket + TLS** с поддержкой `Early Data` (`?ed=2048`), `fp=ios` и `alpn=http/1.1` для стабильной работы на iOS.
- **DNS через DoH (UDP/53)** — запросы DNS идут безопасно через `https://cloudflare-dns.com/dns-query`.
- **Автоматический fallback на ProxyIP** — если прямое TCP-соединение не открылось или вернуло 0 байт (часто бывает с сайтами за Cloudflare), сервер автоматически пробует резервный `PROXY_IP`.
- **Секретная PWA-панель для iPhone** — живая проверка задержки (пинг до ближайшего PoP Cloudflare), QR-коды (переключаются между подпиской, sing-box и прямой ссылкой), кнопки импорта в 1 тап и настройка `ProxyIP`.
- **Нейтральная главная страница `/`** — по корню домена отображается обычная страница статуса сервиса, а панель и подписки доступны только по секретному токену.
- **Автовыбор формата подписки** — один URL `/sub/<secret>` сам отдаёт формат для **V2Ray/Hiddify/Streisand**, **sing-box** (JSON с `tun` и `hijack-dns`) или **Clash Meta/Mihomo** (YAML).
- **Безопасность** — сравнение токенов и UUID через constant-time проверку (`crypto.subtle.timingSafeEqual`), без секретов в репозитории.

---

## Быстрый запуск (Способ 1 — через Cloudflare Dashboard, 2 минуты)

Терминал не нужен, банковская карта не нужна.

1. Зарегистрируйтесь или войдите на [dash.cloudflare.com](https://dash.cloudflare.com/).
2. Перейдите в **Workers & Pages → Create → Import a repository**.
3. Выберите репозиторий **`kazumaiq/kazumavpn`** и нажмите **Deploy** (настройки сборки менять не нужно).
4. После деплоя откройте проект **kazumavpn → Settings → Variables and Secrets → Add**:
   - **Type:** `Secret`
   - **Name:** `UUID`
   - **Value:** любой случайный UUID v4 (например, сгенерируйте на [uuidgenerator.net](https://www.uuidgenerator.net/) или в терминале командой `uuidgen`).
5. Сохраните и дождитесь перезапуска Worker (обычно несколько секунд).
6. Откройте в Safari на iPhone:

   ```text
   https://<ваш-воркер>.workers.dev/<ваш-UUID>
   ```

### Необязательные переменные

| Имя | Тип | Зачем нужно |
| --- | --- | --- |
| `SUB_TOKEN` | Secret | Отдельный секретный токен для URL панели и подписки (если не задан — используется первый `UUID`). |
| `PROXY_IP` | Var / Secret | Резервный адрес `host` или `host:port` (можно несколько через запятую) для доступа к сайтам, которые сами стоят за Cloudflare. |
| `CUSTOM_DOMAINS` | Var | Дополнительные домены/эндпоинты в формате `host[:port][#Название]` через запятую. |
| `NODE_NAME` | Var | Отображаемое имя профиля (по умолчанию `KazumaVPN`). |
| `DOH_URL` | Var | URL DoH-сервера (по умолчанию `https://cloudflare-dns.com/dns-query`). |

---

## Запуск через CLI (Способ 2)

```bash
npm install
npx wrangler login
npx wrangler secret put UUID
npm run deploy
```

Для локальной разработки скопируйте `.dev.vars.example` в `.dev.vars`, впишите свой тестовый `UUID` и запустите:

```bash
npm run dev
```

---

## Подключение на iPhone за 1 минуту

1. Установите любой бесплатный клиент из App Store:
   - [Hiddify](https://apps.apple.com/app/hiddify-proxy-vpn/id6596777532) (рекомендуется)
   - [Streisand](https://apps.apple.com/app/streisand/id6450534064)
   - [sing-box VT](https://apps.apple.com/app/sing-box-vt/id6673731168)
   - [V2Box](https://apps.apple.com/app/v2box-v2ray-client/id6446814690)
2. Откройте вашу панель `https://<ваш-воркер>.workers.dev/<ваш-секрет>` в Safari.
3. Нажмите **«Открыть в Hiddify»** (или другую кнопку клиента) и разрешите добавление конфигурации VPN в iOS.
4. Совет: нажмите кнопку **«Поделиться»** в Safari → **«На экран «Домой»»**, чтобы панель KazumaVPN открывалась как отдельное приложение.

---

## Честно об ограничениях бесплатного Cloudflare Workers

- **Лимит запросов:** 100 000 запросов в сутки на бесплатном тарифе (для 1–2 человек на iPhone обычно хватает с запасом).
- **Только TCP + DNS (DoH):** полноценный произвольный UDP-трафик (например, некоторые онлайн-игры и звонки WebRTC/QUIC) Cloudflare Workers не проксируют.
- **Сайты за Cloudflare:** без `PROXY_IP` Workers могут не открывать сайты, которые сами находятся в сети Cloudflare. Укажите рабочий `PROXY_IP` в настройках или прямо в блоке «Резервный ProxyIP» в панели.

---

## Проверки разработки

```bash
npm run types       # обновить worker-configuration.d.ts
npm run typecheck   # проверка TypeScript (strict)
npm test            # тесты в рантайме Workers (@cloudflare/vitest-plugin)
npm run deploy:dry  # тестовая сборка без деплоя
```
