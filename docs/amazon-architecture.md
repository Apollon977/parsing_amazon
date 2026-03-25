# Архитектура Парсинга Amazon

## Область задачи

Парсер работает с SSR-страницами Amazon, где ответ приходит в виде HTML, а не JSON.

На первом этапе система покрывает такие типы страниц:

- карточка товара: `/dp/{ASIN}`
- страница отзывов: `/product-reviews/{ASIN}`
- страница офферов: `/gp/offer-listing/{ASIN}`
- страницы поиска и категорий для discovery новых товаров

## Слои хранения

Система разделена на два слоя данных.

### 1. Ingestion-слой

Этот слой хранит намерение на парсинг, метаданные запроса и сырые HTML-снапшоты.

- `crawl_jobs`
- `raw_pages`

Зачем он нужен:

- безопасно повторять неуспешные задачи
- перепарсивать старый HTML после изменения extractor-логики
- разбирать ошибки парсинга без повторного запроса к Amazon
- отделить сетевое получение данных от нормализации доменных сущностей

### 2. Domain-слой

Этот слой хранит уже нормализованные сущности Amazon.

- `products`
- `categories`
- `product_categories`
- `sellers`
- `product_offers`
- `review_authors`
- `reviews`
- `product_review_stats`

## ER-модель

### Product

Одна продаваемая сущность Amazon, идентифицируемая через `asin` внутри marketplace.

Ключевые поля:

- внутренний `id`
- `marketplace_code`
- `asin`
- `parent_product_id` для вариаций
- `title`
- `brand`
- `description`
- `product_url`
- `main_image_url`
- `average_rating`
- `ratings_count`
- `reviews_count`
- `status`
- `last_seen_at`

Связи:

- товар может принадлежать многим категориям
- товар может иметь много офферов
- товар может иметь много отзывов
- товар может иметь родительский товар и дочерние вариации
- товар может иметь одну агрегированную строку статистики отзывов

### Category

Категория Amazon или browse node.

Ключевые поля:

- внутренний `id`
- `marketplace_code`
- `category_key`
- `browse_node_id`
- `name`
- `slug`
- `path`
- `depth`
- `parent_id`

Связи:

- категория может иметь родительскую категорию
- категория может иметь дочерние категории
- категория может содержать много товаров через `product_categories`

### ProductCategory

Связующая таблица между товарами и категориями.

Ключевые поля:

- `product_id`
- `category_id`
- `is_primary`
- `rank_in_category`
- `first_seen_at`
- `last_seen_at`

### Seller

Продавец или merchant account на Amazon.

Ключевые поля:

- внутренний `id`
- `marketplace_code`
- `seller_key`
- `name`
- `store_url`
- `rating_percent`
- `ratings_count`
- `country_code`
- `last_seen_at`

Связи:

- продавец может иметь много `product_offers`

### ProductOffer

Текущее известное предложение продавца по товару.

Ключевые поля:

- внутренний `id`
- `marketplace_code`
- `product_id`
- `seller_id`
- `listing_url`
- `condition_type`
- `fulfillment_channel`
- `currency_code`
- `price_amount`
- `shipping_amount`
- `is_buy_box`
- `availability_text`
- `ships_from_text`
- `sold_by_text`
- `captured_at`
- `last_seen_at`

Связи:

- оффер принадлежит одному товару
- оффер принадлежит одному продавцу

### ReviewAuthor

Видимый автор отзыва на Amazon.

Ключевые поля:

- внутренний `id`
- `marketplace_code`
- `author_key`
- `display_name`
- `profile_url`

Связи:

- автор может иметь много отзывов

### Review

Отзыв на конкретный товар.

Ключевые поля:

- внутренний `id`
- `marketplace_code`
- `external_id`
- `product_id`
- `author_id`
- `rating`
- `title`
- `body`
- `reviewed_at`
- `verified_purchase`
- `vine_voice`
- `helpful_votes`
- `first_seen_at`
- `last_seen_at`
- `is_deleted`

Связи:

- отзыв принадлежит одному товару
- отзыв может принадлежать одному автору

### ProductReviewStat

Агрегированная статистика отзывов для быстрых read-запросов.

Ключевые поля:

- `product_id`
- `reviews_count`
- `average_rating`
- `rating_1_count`
- `rating_2_count`
- `rating_3_count`
- `rating_4_count`
- `rating_5_count`
- `last_review_at`

### CrawlJob

Одна единица фоновой работы.

Ключевые поля:

- внутренний `id`
- публичный `public_id`
- `marketplace_code`
- `type`
- `target_type`
- `status`
- `source_url`
- `target_key`
- `payload`
- `attempt`
- `priority`
- `parser_version`
- `error_message`
- `scheduled_at`
- `started_at`
- `finished_at`

Связи:

- одна задача может породить много `raw_pages`

### RawPage

Сырой HTML-ответ, сохраненный отдельно от доменных сущностей.

Ключевые поля:

- внутренний `id`
- `crawl_job_id`
- `marketplace_code`
- `page_type`
- `source_url`
- `canonical_url`
- `target_type`
- `target_key`
- `storage_provider`
- `storage_key`
- `content_sha256`
- `content_type`
- `byte_size`
- `http_status`
- `parser_version`
- `response_headers`
- `fetched_at`

Связи:

- raw page может принадлежать одной задаче парсинга

## Решения под масштаб

### Рост таблицы `reviews`

Самая тяжелая таблица в системе — `reviews`. Ее нужно сразу считать факт-таблицей.

Базовые решения:

- использовать surrogate key `BIGINT`
- хранить amazon-идентификаторы отдельными уникальными бизнес-ключами
- индексировать в первую очередь по `product_id`
- не хранить сырой HTML внутри `reviews`
- тяжелые агрегаты выносить в `product_review_stats`

### Партиционирование

Prisma описывает логическую модель, но физическое партиционирование лучше вводить отдельными SQL-миграциями PostgreSQL.

Рекомендуемое направление:

- `reviews` partition by `HASH(product_id)`

Причина:

- основной hot-path чтения — отзывы конкретного товара
- hash-partitioning равномернее распределяет большой поток данных

### Идемпотентность

Пайплайн обязан переживать повторную доставку сообщений и повторный парсинг той же страницы.

Обязательные бизнес-ключи:

- `products`: `(marketplace_code, asin)`
- `sellers`: `(marketplace_code, seller_key)`
- `reviews`: `(marketplace_code, external_id)`
- `categories`: `(marketplace_code, category_key)`

## Разделение backend-api и parser-worker

### backend-api

NestJS API отвечает за orchestration и чтение данных, но не должен сам ходить в Amazon.

Базовые модули:

- `database`
- `queue`
- `crawl-jobs`
- `products`
- `reviews`
- `categories`
- `sellers`
- `raw-pages`

Ответственность:

- создавать `crawl_job`
- публиковать сообщение в RabbitMQ
- отдавать `202 Accepted` для асинхронных запросов
- показывать статус фоновой задачи
- отдавать нормализованные данные из PostgreSQL

### parser-worker

`parser-worker` — отдельный процесс-потребитель очереди RabbitMQ.

Внутренние слои:

- `session`
- `fetchers`
- `extractors`
- `normalizers`
- `writers`
- `consumers`

Ответственность:

- получать HTML через `koffi-curl`
- переиспользовать cookies внутри одной сессии
- работать с browser impersonation
- сохранять метаданные raw HTML
- извлекать доменные сущности
- батчами писать данные в PostgreSQL
- делать `ack` только после завершения обработки

## Поток RabbitMQ

Типовые очереди:

- `amazon.product-pages`
- `amazon.review-pages`
- `amazon.offer-pages`

Базовый поток:

1. API создает `crawl_job`.
2. API публикует сообщение в RabbitMQ.
3. Worker получает сообщение и скачивает HTML.
4. Worker сохраняет `raw_page`.
5. Worker извлекает сущности и делает upsert в нормализованные таблицы.
6. Worker обновляет статус `crawl_job`.
7. Worker подтверждает сообщение только после успешного завершения логики.

Операционные правила:

- использовать manual acknowledgements
- ограничивать `prefetchCount`
- иметь dead-letter queue для poison messages
- не делать слишком большие транзакции записи

## Порядок реализации

1. Зафиксировать ER-модель и Prisma schema.
2. Добавить миграции PostgreSQL.
3. Подключить RabbitMQ в `backend-api`.
4. Поднять `parser-worker` на `koffi-curl`.
5. Добавить extractor-логику для product / reviews / offers.
6. После первого стабильного e2e ввести partitioning и более тяжелые агрегаты.
