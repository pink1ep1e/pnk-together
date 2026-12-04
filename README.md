# PNK Together

Комнаты для совместного просмотра видео. Next.js App Router, Socket.IO и PostgreSQL через Prisma.

## Запуск

1. Выполните `npm ci`.
2. Скопируйте `.env.example` в `.env` и заполните `DATABASE_URL`, `TOGETHER_URL`, `PNK_ID_URL` и `PNK_ID_CLIENT_SECRET`.
3. Выполните `npm run db:deploy`, затем `npm run dev`. По умолчанию приложение открывается на `http://localhost:3000`.
4. Для рабочего сервера используйте `npm run build` и `npm start`. Reverse proxy должен передавать исходный `Host` и поддерживать WebSocket Upgrade для `/socket.io/`.

`PORT` и `HOST` задаются окружением процесса. По умолчанию процесс слушает `127.0.0.1:3000`. Если локально работают Together и Mail, запустите их на разных портах и используйте точный адрес Together в OAuth. При запуске за HTTPS задайте внешний HTTPS-адрес в `TOGETHER_URL`. Для обращения к ID по внутреннему адресу используйте `PNK_ID_INTERNAL_URL`.

## Интеграция с PNK ID

Together использует тот же first-party сценарий, что и Mail. Вместе с параметром `service=together` он передаёт в PNK ID callback и состояние попытки входа. Изменения в исходниках PNK ID также собраны в [интеграционном патче](integrations/pnk-id.patch) для переноса в другой checkout.

1. В окружении PNK ID задайте `NEXT_PUBLIC_TOGETHER_URL` с адресом из `TOGETHER_URL` и `PNK_TOGETHER_OAUTH_CLIENT_SECRET` с секретом из `PNK_ID_CLIENT_SECRET`.
2. В проекте PNK ID выполните `npx tsx scripts/register-together-client.ts`. Команда добавит или обновит только OAuth-клиент `pnk-together` с точным callback и областями `openid` и `profile`.
3. Пересоберите и перезапустите PNK ID с заданным `NEXT_PUBLIC_TOGETHER_URL`.

Для локального входа нужны веб PNK ID и его Nest API. Например, веб доступен на `http://localhost:3100`, а API на `http://localhost:3101`. При таком запуске задайте в вебе PNK ID `NEXT_PUBLIC_ID_API_URL=http://localhost:3101` и `ID_API_INTERNAL_URL=http://127.0.0.1:3101`. Nest API должен разрешать origin веба PNK ID, а оба процесса должны использовать одну базу PNK ID и одинаковый JWT issuer.

Для единого входа примените [патч PNK ID](integrations/pnk-id-sso.patch) и направьте точный HTTPS-маршрут `/v1/sso` на веб PNK ID. Браузер передаёт cookie PNK ID этому маршруту, а сервис получает одноразовый OAuth-код через уже зарегистрированный callback. После проверки маршрута задайте `PNK_ID_ENABLE_SSO=1` в Together и в Mail с [патчем Mail](integrations/pnk-mail-sso.patch). Без активной сессии публичные страницы остаются доступными, а кнопка входа открывает форму PNK ID.

## Просмотр

Ссылка-приглашение открывает комнату и выдаёт новым посетителям гостевой профиль со случайным ником. Ник можно изменить в настройках комнаты. Для создания комнаты нужен вход через PNK ID. Участники могут менять видео, синхронно запускать его, ставить на паузу и перематывать. Комната хранит позицию видео и доступна 7 дней с момента создания.

Для общего меню аккаунтов задайте одинаковый `PNK_MAIL_LINK_KEY` на Together и PNK Mail. PNK Mail должен обслуживать `/api/auth/together`, а OAuth-клиент Together в PNK ID — иметь разрешение `email`.

Подсказки появляются после ввода трёх букв или цифр. Одновременно проверяются RUTUBE, Kodik (через Shikimori), PeerTube, Wikimedia Commons и Internet Archive. Для поиска по каталогу Kodik задайте `KODIK_API_TOKEN`, для YouTube задайте `YOUTUBE_DATA_API_KEY`, для VK Видео задайте `VK_VIDEO_SEARCH_TOKEN` с доступом к методу `video.search`.

Карточки фильмов и сериалов берут названия и год из Wikidata и показывают постер из Wikimedia Commons или TVmaze при наличии. Когда постера нет, используется миниатюра подходящего видео. Для Turbo, AllohaTV и Vibix настройте разрешённые партнёром публичные iframe URL в `TURBO_EMBED_TEMPLATE`, `ALLOHA_EMBED_TEMPLATE` и `VIBIX_EMBED_TEMPLATE`. Используйте `{imdb}` или `{kp}` для подстановки ID. Для синхронизации включите в плеере партнёра PlayerJS postMessage API.

Участник подключается к воспроизведению автоматически, когда это позволяет браузер. Если автозапуск заблокирован, есть кнопка «Присоединиться к просмотру». Громкость и полноэкранный режим локальные. После переподключения клиент запрашивает актуальный источник, состояние воспроизведения и последние сообщения.

Поддерживаются ссылки на YouTube, VK Видео, RUTUBE, Kodik, PeerTube и прямые HTTPS-адреса MP4 или WebM.
