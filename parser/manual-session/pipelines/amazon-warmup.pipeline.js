export function createPipeline({
  targetUrl = 'https://www.amazon.com/dp/B0BSVJT9J8',
} = {}) {
  return [
    {
      name: 'amazon-home',
      method: 'GET',
      url: 'https://www.amazon.com/',
      note: 'Первый прогрев сессии. Amazon часто выставляет базовые cookies уже на главной.',
    },
    {
      name: 'target-page',
      method: 'GET',
      url: targetUrl,
      note: 'Проверяем целевую страницу с теми cookies, которые уже накопились в той же сессии.',
    },
    {
      name: 'manual-post-template',
      enabled: false,
      method: 'POST',
      url: 'https://www.amazon.com/replace-me',
      bodyType: 'form',
      data: {
        exampleField: 'replace-me',
      },
      headers: {
        Referer: 'https://www.amazon.com/',
      },
      note: 'Шаблон для ручного POST шага. По умолчанию отключен, чтобы pipeline оставался безопасным и явным.',
    },
  ];
}

export default createPipeline();
