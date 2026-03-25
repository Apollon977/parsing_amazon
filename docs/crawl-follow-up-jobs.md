# Follow-up задачи парсинга

`parser-worker` умеет автоматически продолжать цепочку парсинга после успешной обработки карточки товара Amazon.

## Общая цепочка

После успешного `PRODUCT_PAGE` worker:

1. сохраняет `raw_page`
2. нормализует `product`, `categories`, buy box offer и `product_review_stats`
3. при необходимости создает `PRODUCT_REVIEWS_PAGE`
4. при наличии ссылки на список продавцов создает `OFFER_LISTING_PAGE`

После успешного `PRODUCT_REVIEWS_PAGE` worker:

1. сохраняет `raw_page`
2. нормализует текущую страницу отзывов в `reviews` и `review_authors`
3. ищет ссылку на следующую страницу пагинации
4. если ссылка найдена, создает следующий `PRODUCT_REVIEWS_PAGE`

После успешного `OFFER_LISTING_PAGE` worker:

1. сохраняет `raw_page`
2. нормализует страницу списка продавцов
3. обновляет `sellers` и `product_offers`

## Когда создается follow-up на отзывы

Follow-up на `PRODUCT_REVIEWS_PAGE` создается, если:

- у товара `reviewsCount` не равен `0`
- для этого `ASIN` сейчас нет активной reviews-задачи в статусах:
- `PENDING`
- `IN_PROGRESS`
- `RETRYING`

Здесь дедупликация идет по `ASIN`, чтобы несколько подряд обработок одной и той же карточки не создавали дубликаты первой review page.

## Когда создается pagination follow-up

Follow-up на следующую страницу отзывов создается, если:

- extractor нашел `nextPageUrl`
- `nextPageUrl` не совпадает с текущим `sourceUrl`
- для этого точного `sourceUrl` еще нет активной задачи в статусах:
- `PENDING`
- `IN_PROGRESS`
- `RETRYING`

Здесь дедупликация идет уже по точному URL страницы отзывов, потому что у одного товара может быть много review pages.

## Когда создается follow-up на список продавцов

Follow-up на `OFFER_LISTING_PAGE` создается, если:

- на карточке товара найден `listingUrl` для списка продавцов
- из него можно собрать точный Amazon AOD endpoint
- для этого точного `sourceUrl` еще нет активной offer-listing задачи в статусах:
- `PENDING`
- `IN_PROGRESS`
- `RETRYING`

Сейчас worker использует AJAX endpoint вида:

```text
https://www.amazon.com/gp/product/ajax/aodAjaxMain/ref=dp_aod_NEW_mbc?asin={ASIN}&m=&qid=&smid=&sourcecustomerorglistid=&sourcecustomerorglistitemid=&sr=&pc=dp
```

Именно он возвращает HTML для блока "Other sellers on Amazon".

## Что кладется в follow-up job

Для первой страницы отзывов:

- `type = PRODUCT_REVIEWS_PAGE`
- `targetType = REVIEWS`
- `targetKey = ASIN`
- `sourceUrl = /product-reviews/{ASIN}`
- `payload.trigger = "product-page-follow-up"`
- `payload.parentJobPublicId = publicId` родительской product job

Для pagination follow-up:

- `type = PRODUCT_REVIEWS_PAGE`
- `targetType = REVIEWS`
- `targetKey = ASIN`
- `sourceUrl = exact nextPageUrl`
- `payload.trigger = "reviews-pagination-follow-up"`
- `payload.currentPageNumber`
- `payload.nextPageNumber`
- `payload.parentJobPublicId = publicId` предыдущей reviews job

Для списка продавцов:

- `type = OFFER_LISTING_PAGE`
- `targetType = OFFER_LISTING`
- `targetKey = ASIN`
- `sourceUrl = exact AOD endpoint`
- `payload.trigger = "product-offer-listing-follow-up"`
- `payload.parentJobPublicId = publicId` родительской product job

## Что происходит при ошибке публикации

Если row в `crawl_jobs` уже создан, но RabbitMQ не принял follow-up сообщение:

- родительский `PRODUCT_PAGE` или `PRODUCT_REVIEWS_PAGE` не откатывается
- follow-up job помечается как `FAILED`
- причина записывается в `errorMessage`

Это позволяет не терять уже сохраненные доменные данные и отдельно видеть, что сломалась именно публикация продолжения цепочки.
