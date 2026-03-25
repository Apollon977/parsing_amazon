# Ручной pipeline для cookies

Этот модуль нужен для ручной отладки HTTP-сессии, когда важно увидеть:

- какие `GET` и `POST` шаги выполняются
- какие cookies появились после каждого шага
- какой HTML вернулся на каждом этапе
- с какими cookies идти в следующий запрос

## Где лежит код

Новая папка:

```text
parser/manual-session
```

Точка входа:

```text
parser/manual-session/index.js
```

Запуск:

```bash
npm run parser:manual -- --target-url "https://www.amazon.com/dp/B0BSVJT9J8"
```

Если нужно продолжить работу уже с собранными cookies:

```bash
npm run parser:manual -- --cookies-file "parser/manual-session/artifacts/latest/final-cookies.json"
```

## Что внутри

- `session.js` — импортирует старт `CurlSession` из `parser/index.js`
- `cookies.js` — читает cookies из `jar` и сохраняет snapshot
- `pipeline.js` — исполняет цепочку шагов
- `pipelines/amazon-warmup.pipeline.js` — понятный стартовый шаблон
- `README.md` — локальная инструкция рядом с кодом

## Как устроен поток

1. Создается одна `koffi-curl` session с `impersonate`.
2. Pipeline выполняет шаги по порядку.
3. После каждого шага сохраняются:
   - тело ответа
   - summary по шагу
   - cookies после шага
4. Следующий запрос использует те же cookies, потому что остается в той же session.

## Куда пишутся артефакты

По умолчанию:

```text
parser/manual-session/artifacts/latest
```

Там появляются:

- `pipeline-report.json`
- `*.summary.json`
- `*.cookies.json`
- `*.body.txt`
- `final-cookies.json`

## Как передать cookies в worker

И `manual-session`, и `parser-worker` теперь используют один и тот же session profile из `parser/index.js`.

Чтобы worker стартовал с уже собранными cookies, достаточно задать:

```text
AMAZON_COOKIE_SNAPSHOT_PATH=parser/manual-session/artifacts/latest/final-cookies.json
```

Тогда сохраненный `jar` будет загружен при создании Amazon session.

## Зачем это полезно

Такой pipeline помогает разложить ручную работу на явные шаги и не терять контекст сессии. Он особенно удобен, когда нужно понять:

- на каком запросе сервер начинает выдавать другой HTML
- какие cookies сервер выставил до целевой страницы
- какие шаги стоит повторять перед следующими запросами

Модуль специально сделан прозрачным: без скрытых ретраев, без неявных переходов и без автоматизации CAPTCHA.
