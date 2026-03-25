# Amazon Parser Test Project

Проект состоит из четырех частей:

- `backend/` — NestJS API + Prisma + PostgreSQL + RabbitMQ orchestration
- `frontend/` — React + Vite интерфейс для запуска и мониторинга задач
- `parser/` — HTTP-слой на `koffi-curl` для запросов к Amazon
- `docs/` — технические заметки и runbook-и

## Что умеет проект

- создавать задачи парсинга через HTTP API
- отправлять задачи в RabbitMQ
- обрабатывать задачи в отдельном `parser-worker`
- сохранять сырой HTML в `backend/storage/raw-pages`
- нормализовать данные в PostgreSQL
- показывать прогресс, live-логи и результат во frontend

Поддерживаемые сценарии:

- `PRODUCT_PAGE` — карточка товара
- `PRODUCT_REVIEWS_PAGE` — отзывы товара
- `OFFER_LISTING_PAGE` — список продавцов
- `CATEGORY_PAGE` — категория с постановкой дочерних задач на товары и их отзывы

## Требования

Нужно, чтобы локально были доступны:

- `Node.js 24+`
- `PostgreSQL` на `localhost:5432`
- `RabbitMQ` на `localhost:5672`

Проверенные локальные адреса:

- backend API: `http://127.0.0.1:3001`
- frontend: `http://127.0.0.1:5173`
- RabbitMQ Management UI: `http://127.0.0.1:15672`

## Установка зависимостей

Установи зависимости отдельно в корне, backend и frontend:

```powershell
npm install
npm --prefix backend install
npm --prefix frontend install
```

## Настройка backend `.env`

Создай файл [backend/.env](c:/react-sites/testovoe/backend/.env#L1), если его еще нет.

Минимальный пример:

```env
PORT=3001
NODE_ENV=development

DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/testovoe_backend?schema=public"

RABBITMQ_URL=amqp://localhost:5672
RABBITMQ_QUEUE=amazon.parser.jobs
RABBITMQ_RETRY_QUEUE=amazon.parser.jobs.retry
RABBITMQ_DLQ=amazon.parser.jobs.dead
RABBITMQ_PREFETCH_COUNT=2

CRAWL_JOB_MAX_RETRIES=2
CRAWL_JOB_RETRY_DELAY_MS=5000

DEFAULT_MARKETPLACE_CODE=US
RAW_PAGE_STORAGE_DIR=storage/raw-pages

# необязательно
AMAZON_COOKIE_SNAPSHOT_PATH=
```

Если используешь прогретые cookies, можно указать путь к snapshot:

```env
AMAZON_COOKIE_SNAPSHOT_PATH=../parser/manual-session/artifacts/latest/final-cookies.json
```

## Подготовка базы данных

Если база пустая, сначала примени миграции:

```powershell
cmd /c npm --prefix backend run prisma:migrate:deploy
cmd /c npm --prefix backend run prisma:generate
```

Если нужен dev-режим Prisma:

```powershell
cmd /c npm run backend:prisma:migrate
```

## Правильный порядок запуска

Проект нужно запускать в трех отдельных терминалах.

### 1. Backend API

```powershell
cmd /c npm run backend:dev
```

### 2. Parser worker

```powershell
cmd /c npm run backend:worker
```

Если нужен пул воркеров:

```powershell
cmd /c npm run backend:worker:pool
```

### 3. Frontend

```powershell
cmd /c npm run frontend:dev
```

После этого открой:

```text
http://127.0.0.1:5173
```

## Как работать через UI

Во frontend доступны основные маршруты:

- `/jobs/new` — создать новую задачу
- `/jobs/active` — активные задачи
- `/jobs/finished` — завершенные задачи
- `/jobs/:publicId` — детальная карточка задачи

Что видно на карточке задачи:

- прогресс в процентах
- текущий шаг парсинга
- live-логи worker-а
- вкладки с результатом: товар, продавцы, отзывы, raw HTML

## Что обязательно должно быть запущено

Если frontend открыт, но задачи не двигаются, обычно не запущен именно `parser-worker`.

Нужно помнить:

- `backend:dev` принимает HTTP-запросы и отдает UI данные
- `backend:worker` реально парсит Amazon и пишет логи в терминал
- без worker-а задача останется в `PENDING`

## Логи

Основные логи обработки идут в терминале `backend:worker`.

Там видны:

- получение сообщения из RabbitMQ
- старт `fetch`
- HTTP статус страницы
- сохранение raw HTML
- запись нормализованных сущностей
- постановка follow-up задач
- retry / failure / ack

## Полезные команды

Сборка backend:

```powershell
cmd /c npm run backend:build
```

Сборка frontend:

```powershell
cmd /c npm run frontend:build
```

Тесты backend:

```powershell
cmd /c npm run backend:test
```

Ручной запуск parser-а:

```powershell
cmd /c npm run parser:start -- https://www.amazon.com/dp/B0DKSKNC1K
```

Ручной session pipeline:

```powershell
cmd /c npm run parser:manual -- --target-url "https://www.amazon.com/"
```

## Smoke-проверки

Полезные сценарии лежат в `backend/scripts/`.

Например:

```powershell
powershell -ExecutionPolicy Bypass -File backend\scripts\rabbitmq-e2e-followups.ps1
```

Этот smoke-test проверяет цепочку:

`HTTP API -> RabbitMQ -> parser-worker -> PostgreSQL / Filesystem`

## Частые проблемы

### 1. `PENDING` и ничего не происходит

Скорее всего не запущен `backend:worker`.

### 2. `MODULE_NOT_FOUND dist/parser-worker.js`

Запускай worker через:

```powershell
cmd /c npm run backend:worker
```

Этот скрипт сам собирает backend перед стартом.

### 3. Задача зависла на fetch

Перезапусти `backend:worker`. В проекте уже добавлен hard-timeout на HTTP-запросы Amazon, поэтому бесконечно висеть job больше не должна.

### 4. После дропа БД worker ругается на отсутствующий `crawlJob`

Это обычно старые сообщения в RabbitMQ. Перезапусти worker или очисти очередь.

## Где смотреть детали

- архитектура: [docs/amazon-architecture.md](c:/react-sites/testovoe/docs/amazon-architecture.md#L1)
- realtime dashboard: [docs/frontend-realtime-dashboard.md](c:/react-sites/testovoe/docs/frontend-realtime-dashboard.md#L1)
- RabbitMQ E2E: [docs/rabbitmq-e2e.md](c:/react-sites/testovoe/docs/rabbitmq-e2e.md#L1)
- retry и DLQ: [docs/rabbitmq-retry-dlq.md](c:/react-sites/testovoe/docs/rabbitmq-retry-dlq.md#L1)
- ручной cookie pipeline: [docs/manual-session-pipeline.md](c:/react-sites/testovoe/docs/manual-session-pipeline.md#L1)
