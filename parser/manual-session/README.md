# Ручной session pipeline

Этот каталог нужен для прозрачной ручной работы с HTTP-сессией:

- запуск одной `koffi-curl` сессии с `impersonate`
- последовательность понятных `GET` и `POST` шагов
- накопление cookies внутри одной session
- сохранение HTML и cookie snapshot после каждого шага

Важно:

- используйте этот pipeline только там, где у вас есть право на тестирование и сбор данных
- модуль не автоматизирует CAPTCHA и не пытается скрыть шаги от сервера
- каждый шаг намеренно описывается явно, чтобы было видно, какой запрос зачем идет

## Структура

- `session.js` — импортирует запуск сессии из `parser/index.js`
- `cookies.js` — чтение и сохранение cookies
- `pipeline.js` — исполнитель цепочки шагов
- `pipelines/amazon-warmup.pipeline.js` — стартовый понятный шаблон
- `index.js` — CLI точка входа

## Как это работает

1. Создается одна `CurlSession`.
2. Pipeline выполняет шаги по порядку.
3. После каждого шага сохраняются:
   - текст ответа
   - JSON summary
   - snapshot cookie jar
4. Следующий шаг использует те же cookies автоматически, потому что requests идут через ту же session.

## Запуск

```bash
npm run parser:manual -- --target-url "https://www.amazon.com/dp/B0BSVJT9J8"
```

Если у вас уже есть сохраненный cookie snapshot, его можно загрузить в новую сессию:

```bash
npm run parser:manual -- --cookies-file "parser/manual-session/artifacts/latest/final-cookies.json"
```

То же самое можно включить через переменную окружения:

```text
AMAZON_COOKIE_SNAPSHOT_PATH=parser/manual-session/artifacts/latest/final-cookies.json
```

По умолчанию артефакты будут записаны в:

```text
parser/manual-session/artifacts/latest
```

## Как добавить свой GET/POST шаг

Откройте `pipelines/amazon-warmup.pipeline.js` и добавьте новый объект в массив:

```js
{
  name: 'custom-step',
  method: 'POST',
  url: 'https://example.com/form',
  bodyType: 'form',
  data: {
    fieldOne: 'value-1',
    fieldTwo: 'value-2',
  },
  headers: {
    Referer: 'https://example.com/form',
  },
  note: 'Описание, зачем нужен этот шаг.',
}
```

Поддерживаются:

- `method: 'GET'`
- `method: 'POST'`
- `bodyType: 'form'`
- `bodyType: 'json'`
- `enabled: false`, если шаг пока нужно оставить как шаблон

## Что смотреть после запуска

- `pipeline-report.json` — общий результат по всем шагам
- `*.summary.json` — детали конкретного шага
- `*.cookies.json` — состояние cookie jar после шага
- `final-cookies.json` — финальный snapshot cookies для дальнейшей ручной работы

## Как использовать cookies в worker

`parser-worker` импортирует ту же Amazon session из `parser/index.js`, поэтому для него работает тот же snapshot:

```text
AMAZON_COOKIE_SNAPSHOT_PATH=parser/manual-session/artifacts/latest/final-cookies.json
```

После этого worker будет стартовать с уже прогретым `jar`, а не с пустой сессией.
