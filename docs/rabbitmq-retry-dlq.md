# Retry и DLQ

С 25 марта 2026 года `parser-worker` умеет не только обрабатывать happy-path задачи, но и корректно завершать неуспешные сценарии через retry queue и dead-letter queue.

## Как это работает

Сейчас в RabbitMQ используются три очереди:

- `amazon.parser.jobs`
- `amazon.parser.jobs.retry`
- `amazon.parser.jobs.dead`

Роли очередей:

- `amazon.parser.jobs` принимает обычные crawl jobs
- `amazon.parser.jobs.retry` держит retriable сообщения с задержкой и потом возвращает их обратно в main queue
- `amazon.parser.jobs.dead` хранит jobs, которые либо исчерпали лимит попыток, либо признаны неретраебельными

## Какие ошибки считаются retriable

Сейчас worker повторяет задачу для таких типов ошибок:

- `AUTH_REQUIRED`
- `BLOCKED`
- сетевые ошибки `koffi-curl`, например `timeout`, `ECONNRESET`, `SSL`, `TLS`, `CURL error`

Сейчас worker не повторяет задачу для таких ошибок:

- `INVALID_PAGE`
- `NOT_FOUND`
- неизвестные ошибки, которые не классифицировались как сетевые

## Как считается количество попыток

Поле `crawl_jobs.attempt` увеличивается на каждом фактическом запуске worker-а.

Правило сейчас такое:

- если `attempt <= CRAWL_JOB_MAX_RETRIES`, задача получает статус `RETRYING` и публикуется в retry queue
- если лимит исчерпан, задача получает `FAILED` и публикуется в DLQ

При `CRAWL_JOB_MAX_RETRIES=1` получается:

1. первая обработка
2. одна повторная попытка
3. затем `FAILED + DLQ`

## Задержка перед retry

Сейчас используется линейная задержка:

```text
retryDelayMs = currentAttempt * CRAWL_JOB_RETRY_DELAY_MS
```

Например, если база задержки `5000`:

- после 1-й неудачи retry через `5000ms`
- после 2-й неудачи retry через `10000ms`
- после 3-й неудачи retry через `15000ms`

## Что пишется в базу

При retriable ошибке:

- `status = RETRYING`
- `scheduledAt` сдвигается вперед
- `errorMessage` получает текст ошибки и информацию о следующем retry

При окончательной ошибке:

- `status = FAILED`
- `finishedAt` заполняется
- `errorMessage` получает финальную причину

## Что кладется в DLQ

В DLQ сейчас публикуется JSON-пакет с такими полями:

- `pattern`
- `data.failedAt`
- `data.job`
- `data.attempt`
- `data.maxRetries`
- `data.delayMs`
- `data.retryable`
- `data.failureCode`
- `data.errorMessage`
- `data.deadLetterReason`

Сейчас возможные `deadLetterReason`:

- `NON_RETRIABLE_ERROR`
- `MAX_RETRIES_EXCEEDED`
- `FAILURE_HANDLING_ERROR`

## Smoke-проверка

Команда:

```powershell
powershell -ExecutionPolicy Bypass -File backend\scripts\rabbitmq-retry-dlq-smoke.ps1
```

Что делает скрипт:

- поднимает API и worker
- задает `CRAWL_JOB_MAX_RETRIES=1`
- задает `CRAWL_JOB_RETRY_DELAY_MS=1000`
- отправляет `SEARCH_RESULTS_PAGE` на `https://example.com`
- дожидается финального `FAILED`
- читает одно сообщение из DLQ

## Зафиксированный результат

На локальной проверке 25 марта 2026 года:

- job `cfe80fdc-6705-4bd5-8056-00572d0cac7c`
- `type = SEARCH_RESULTS_PAGE`
- `sourceUrl = https://example.com`
- финальный статус `FAILED`
- `attempt = 2`
- `failureCode = NETWORK_ERROR`
- `deadLetterReason = MAX_RETRIES_EXCEEDED`

Финальный `errorMessage` в БД:

```text
NETWORK_ERROR: CURL 错误 (60): SSL peer certificate or SSH remote key was not OK. Max retries exceeded after attempt 2 of 2.
```

Это подтверждает, что:

- первая попытка пошла в worker
- затем был retry через retry queue
- после второй неудачи задача попала в DLQ
- API при этом не зависал и не держал долгий HTTP request
