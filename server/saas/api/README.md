# Изолированный B1 API

## Запуск

Сначала [установите базу и задайте пароль приложения](../README.md). Из корня репозитория выполните команды PowerShell.

```powershell
Set-Location server
npx prisma generate --config saas/prisma.config.ts
npx tsc --project saas/tsconfig.json
node --test saas/api.test.mjs
node saas/.prisma/build/saas/api/main.js
```

Перед запуском задайте `SAAS_APP_URL` в доверенном окружении процесса. Это строка подключения выделенной базы для `saas_app` к `saas_pilot`. Не помещайте её в исходники, README, историю команд или логи. Сервер слушает только `127.0.0.1`, порт по умолчанию `3100`, изменить его можно через `SAAS_PORT`. Размещайте API за доверенным локальным прокси.

## Маршруты

Все пути имеют префикс `/saas`.

- `POST /saas/auth/login` проверяет email и пароль. `GET /saas/auth/workspaces` возвращает доступные кабинеты, `POST /saas/auth/logout` завершает сеанс.
- `GET /saas/workspaces/:slug/topics` и ресурсные маршруты `/topics`, `/topics/:topicId/questions`, `/links` и `/attempts` служат для работы с тестами в кабинете. `GET /saas/workspaces/:slug/staff` показывает сотрудников.
- `GET /saas/t/:code` возвращает заголовок опубликованной версии, `POST /saas/t/:code/resume` проверяет попытку по токену.
- `/saas/admin/platform/workspaces` предназначен только для платформенного администратора.

Успешный вход устанавливает cookie `saas_session`. Браузер должен передавать её с запросами. Cookie имеет `HttpOnly`, `SameSite=Strict`, путь `/saas` и в production флаг `Secure`. Все изменяющие запросы и POST для продолжения попытки, включая вход и выход, должны содержать заголовок `x-saas-client: 1`.

Сеанс действует восемь часов. Для входа нужна активная учётная запись с подтверждённым адресом и хешем пароля Argon2. Пустая установка и начальные демоданные пользователей не создают. Проверка T02 создаёт их только в одноразовой БД. Регистрация, доставка писем, повторные фоновые анализы и экспорт в B1 не входят.

Для допуска в кабинет администратор платформы выдаёт стартовый код через `POST /saas/admin/platform/workspaces/:slug/initial`. Администратор кабинета выдаёт последующие коды через `POST /saas/workspaces/:slug/invitations`. Получатель передаёт код через `POST /saas/auth/accept`. Срок действия нового приглашения по умолчанию сутки.

Чтобы экспортировать схему без подключения к БД, выполните из каталога `server` команду `node saas/.prisma/build/saas/api/main.js --openapi saas/.prisma/openapi.json`. Для защиты браузерных запросов используется один источник без CORS, [отдельный заголовок](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) и [cookie сеанса](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). Внешний доступ к пилоту пока закрыт.
