# Frontend realtime dashboard

В проекте появился отдельный frontend на React + Vite в папке `frontend/`.

Он работает поверх backend API и использует Socket.IO для получения статусов парсинга в реальном времени.

## Что умеет интерфейс

- создавать `crawl_job` через `POST /api/crawl-jobs`
- открывать отдельные маршруты:
- `/jobs/new` — создание новой задачи
- `/jobs/active` — активные задачи
- `/jobs/finished` — завершенные задачи, включая `COMPLETED`, `FAILED` и `CANCELLED`
- `/jobs/:publicId` — карточка конкретной задачи
- загружать список задач через `GET /api/crawl-jobs?limit=50&statusGroup=...`
- загружать результат парсинга через `GET /api/crawl-jobs/:publicId/result`
- получать live-обновления через namespace `/crawl-jobs`
- показывать процент выполнения, текущий шаг, live-логи worker-а и итоговый результат парсинга
- показывать карточку товара, продавцов, отзывы и сырой HTML на экране завершенной задачи

## Поддерживаемые типы в селекторе

В форме создания задачи сейчас видны только реально рабочие типы:

- `PRODUCT_PAGE`
- `PRODUCT_REVIEWS_PAGE`
- `OFFER_LISTING_PAGE`

Типы `CATEGORY_PAGE`, `SEARCH_RESULTS_PAGE` и `SELLER_PAGE` не показываются в UI, чтобы не создавать ложное ожидание, пока их pipeline не реализован полноценно.

## Что будет, если не заполнять `targetKey`

Если поле `targetKey` оставить пустым, backend попробует вычислить его автоматически из `sourceUrl`.

Сейчас поддержаны такие варианты:

- `PRODUCT_PAGE` и `PRODUCT_REVIEWS_PAGE` — берется `ASIN` из URL
- `OFFER_LISTING_PAGE` — сначала ищется `asin` в query string, затем `ASIN` в пути
- `SELLER_PAGE` — берется параметр `seller`
- `SEARCH_RESULTS_PAGE` и `CATEGORY_PAGE` — используется нормализованный URL целиком

Если по `sourceUrl` ключ вычислить нельзя, API вернет `400 Bad Request`. Во frontend это дополнительно подсвечено прямо на форме создания задачи: кнопка отправки неактивна, пока ключ нельзя определить ни вручную, ни автоматически.

## Как устроена realtime-связка

На backend:

- `CrawlJobsGateway` поднимает Socket.IO namespace `/crawl-jobs`
- `CrawlJobsMonitorService` следит за изменениями в таблице `crawl_jobs`
- как только у job меняется `updatedAt`, gateway отправляет событие `crawl-jobs.job-updated`

Это позволяет frontend видеть смену статуса даже тогда, когда job обновляет отдельный `parser-worker` процесс.

Дополнительно worker теперь пишет runtime-данные прямо в `crawl_job`:

- `progressPercent` — прогресс в процентах
- `statusMessage` — человекочитаемый текущий шаг
- `runtimeLogs` — последние сообщения worker-а
- `resultSummary` — краткая сводка по распарсенным сущностям

За счет этого активная задача показывает не только статус `IN_PROGRESS`, но и понятный прогресс, а завершенная задача открывается как экран результата, а не как пустая карточка метаданных.

## Логи в терминале

При запуске worker-а в терминале теперь видны обязательные логи по каждому `publicId`:

- получение сообщения из RabbitMQ
- начало fetch
- HTTP-ответ
- сохранение raw HTML
- запись нормализованных сущностей
- постановка follow-up задач
- retry / failure / ack

Это выводит именно `parser-worker`, поэтому для live-обработки нужно держать открытым отдельный терминал:

```powershell
npm run backend:worker
```

## Команды запуска

Backend API:

```powershell
npm run backend:dev
```

Parser worker:

```powershell
npm run backend:worker
```

Frontend:

```powershell
npm run frontend:dev
```

Сборка frontend:

```powershell
npm run frontend:build
```

## Dev proxy

Во время разработки Vite проксирует:

- `/api` -> `http://127.0.0.1:3001`
- `/socket.io` -> `ws://127.0.0.1:3001`

Поэтому локально frontend можно запускать без ручной настройки CORS или base URL.

## Что проверено

Локально подтверждено:

- React dashboard открывается на `http://127.0.0.1:5173`
- подключение к Socket.IO устанавливается
- список задач подтягивается с backend
- маршруты `/jobs/new`, `/jobs/active`, `/jobs/finished` и `/jobs/:publicId` открываются корректно
- создание задачи с пустым `targetKey` работает, если ключ можно вывести из `sourceUrl`
- в UI видны реальные `crawl_jobs`, включая `FAILED`, `COMPLETED` и `RETRYING` сценарии
- на экране задачи видны проценты, текущий шаг и live-логи worker-а
- на экране завершенной задачи видны реальные распарсенные данные: товар, продавцы, отзывы и `raw_pages`
- в терминале `backend:worker` видны подробные логи обработки по каждому `publicId`

## Пул воркеров

Для запуска нескольких consumer-процессов добавлен отдельный launcher:

```powershell
npm run backend:worker:pool
```

Он поднимает несколько `parser-worker` процессов через `child_process/fork` и полезен, когда нужно распараллелить I/O-heavy обработку без изменения самого worker-кода.

## Табы и счетчики

Карточка задачи теперь разделена на табы:

- `Обзор`
- `Логи`
- `Товар`
- `Продавцы`
- `Отзывы`
- `Raw HTML`

Для отзывов интерфейс теперь явно разделяет три разные метрики:

- `отзывов на Amazon` — сколько отзывов всего есть у товара на стороне Amazon
- `отзывов сохранено` — сколько отзывов уже лежит в нашей базе
- `показано` — сколько сохраненных отзывов сейчас выведено на экране

Это убирает путаницу, когда у товара, например, `2949` отзывов на Amazon, а в UI одновременно видно только `8` уже сохраненных записей.
