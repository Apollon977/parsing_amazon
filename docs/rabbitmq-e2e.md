# RabbitMQ E2E проверка

Актуальная локальная проверка была выполнена 25 марта 2026 года.

## Что проверяем

Нас интересует вся цепочка:

`HTTP API -> RabbitMQ -> parser-worker -> PostgreSQL / Filesystem`

Проверка должна подтвердить:

- API публикует `crawl_jobs` в RabbitMQ
- worker забирает сообщения и не блокирует HTTP lifecycle
- `raw_pages` сохраняются на диск
- retry и DLQ работают для неуспешных задач
- follow-up jobs на отзывы и список продавцов создаются автоматически
- нормализованные `reviews`, `sellers` и `product_offers` попадают в PostgreSQL

## Предусловия

Для локальной проверки нужны:

- PostgreSQL на `localhost:5432`
- база `testovoe_backend`
- RabbitMQ на `localhost:5672`
- собранный backend (`dist/main.js` и `dist/parser-worker.js`)
- рабочий Amazon session profile в `parser/index.js`

Если нужно, сначала пересобери backend:

```powershell
npm --prefix backend run build
```

## Доступные smoke-scripts

### Базовый smoke-test

```powershell
powershell -ExecutionPolicy Bypass -File backend\scripts\rabbitmq-e2e-smoke.ps1
```

Этот скрипт проверяет родительские jobs и сохранение `raw_pages`, но не ждет всю цепочку дочерних follow-up задач.

### Полный smoke-test цепочки

```powershell
powershell -ExecutionPolicy Bypass -File backend\scripts\rabbitmq-e2e-followups.ps1
```

Этот скрипт:

- поднимает `backend-api`
- поднимает `parser-worker`
- создает `PRODUCT_PAGE` job для `B0BSVJT9J8`
- ждет завершения всей цепочки потомков
- снимает срез по `raw_pages`, `reviews`, `sellers` и `product_offers`

Дополнительно перед стартом он сбрасывает зависшие старые e2e-задачи со статусами `PENDING`, `IN_PROGRESS` и `RETRYING`, если у них `parserVersion` был `e2e-smoke` или `e2e-followups`.

### Smoke-test retry и DLQ

```powershell
powershell -ExecutionPolicy Bypass -File backend\scripts\rabbitmq-retry-dlq-smoke.ps1
```

Этот скрипт:

- поднимает `backend-api` и `parser-worker`
- задает `CRAWL_JOB_MAX_RETRIES=1`
- задает `CRAWL_JOB_RETRY_DELAY_MS=1000`
- отправляет заведомо падающую `SEARCH_RESULTS_PAGE` job на `https://example.com`
- ждет финального `FAILED`
- читает одно сообщение из DLQ и показывает его содержимое

## Зафиксированный результат полного smoke-test

Команда:

```powershell
powershell -ExecutionPolicy Bypass -File backend\scripts\rabbitmq-e2e-followups.ps1
```

Результат по job tree:

- `PRODUCT_PAGE` для `https://www.amazon.com/dp/B0BSVJT9J8` завершился `COMPLETED`
- автоматически создался `PRODUCT_REVIEWS_PAGE` и тоже завершился `COMPLETED`
- автоматически создался `OFFER_LISTING_PAGE` и тоже завершился `COMPLETED`
- все три `raw_pages` были сохранены с `httpStatus = 200`

Сохраненные raw pages:

- в каталоге `storage/raw-pages/US/2026/03/25/` появились три HTML-файла
- отдельно для `PRODUCT_PAGE`
- отдельно для `PRODUCT_REVIEWS_PAGE`
- отдельно для `OFFER_LISTING_PAGE`

Срез по данным в PostgreSQL после проверки:

- `asin = B0BSVJT9J8`
- `reviewsCount` на карточке товара: `177`
- `persistedReviewCount` после первой review page: `8`
- `offerCount`: `5`
- `averageRating`: `4.8`

Примеры сохраненных sellers/offers:

- buy box продавец `RMD Essentials`, `100%`, `10708 ratings`, цена `12.80 USD`
- `SMB Stores LLC`, `98%`, `237 ratings`, цена `12.85 USD`
- `Hour Loop`, `100%`, `153294 ratings`, цена `13.99 USD`

## Что это доказывает

Проверка подтверждает, что уже работает вся цепочка:

- `PRODUCT_PAGE -> PRODUCT_REVIEWS_PAGE`
- `PRODUCT_PAGE -> OFFER_LISTING_PAGE`
- сохранение `raw HTML`
- нормализация отзывов
- нормализация продавцов и офферов
- повторная постановка retriable jobs через retry queue
- отправка окончательно неуспешных jobs в DLQ

То есть очередь уже используется не только как транспорт, но и как orchestration layer для продолжения парсинга.

## Практический вывод

На текущем этапе проект уже умеет:

- принять crawl job по HTTP
- передать ее в RabbitMQ
- обработать карточку товара в worker
- ретраить сетевые и anti-bot ошибки через retry queue
- складывать исчерпавшие попытки или неретраебельные задачи в DLQ
- автоматически продолжить сбор отзывов и списка продавцов
- сохранить результат в PostgreSQL без блокировки API-запроса

Следующие логичные шаги после этой проверки:

1. стабильное восстановление зависших `IN_PROGRESS` jobs вне smoke-script
2. расширение пагинации отзывов на товары с несколькими страницами
3. отдельный extractor для seller page, если понадобится профиль продавца
4. при необходимости отдельный consumer для разбора DLQ и ручного re-drive
