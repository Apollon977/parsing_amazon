import type {
  CrawlJobResponse,
  CrawlJobStatus,
  CrawlJobStatusGroup,
  CrawlJobType,
  CrawlTargetType,
} from './types';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
export const SOCKET_BASE_URL = import.meta.env.VITE_SOCKET_URL;

export const JOB_TYPE_META: Record<
  CrawlJobType,
  {
    targetType: CrawlTargetType;
    title: string;
    description: string;
    placeholder: string;
  }
> = {
  PRODUCT_PAGE: {
    targetType: 'PRODUCT',
    title: 'Карточка товара',
    description:
      'Запускает основной пайплайн: карточку товара, follow-up на отзывы и follow-up на продавцов.',
    placeholder: 'https://www.amazon.com/dp/B0BSVJT9J8',
  },
  PRODUCT_REVIEWS_PAGE: {
    targetType: 'REVIEWS',
    title: 'Отзывы товара',
    description:
      'Подходит для ручного прогона review page или проверки пагинации отзывов.',
    placeholder: 'https://www.amazon.com/product-reviews/B0BSVJT9J8',
  },
  OFFER_LISTING_PAGE: {
    targetType: 'OFFER_LISTING',
    title: 'Список продавцов',
    description:
      'Полезно для ручной проверки offer-listing extractor и блока other sellers.',
    placeholder:
      'https://www.amazon.com/gp/product/ajax/aodAjaxMain/ref=dp_aod_NEW_mbc?asin=B0BSVJT9J8&m=&qid=&smid=&sourcecustomerorglistid=&sourcecustomerorglistitemid=&sr=&pc=dp',
  },
  SEARCH_RESULTS_PAGE: {
    targetType: 'SEARCH_QUERY',
    title: 'Поисковая выдача',
    description:
      'Хорошо подходит для smoke-проверок очереди и будущего search parser layer.',
    placeholder: 'https://www.amazon.com/s?k=pigeon+toy',
  },
  CATEGORY_PAGE: {
    targetType: 'CATEGORY',
    title: 'Категория',
    description:
      'Нужна для листинга категории и обхода browse pages по дереву категорий.',
    placeholder: 'https://www.amazon.com/s?i=toys-and-games',
  },
  SELLER_PAGE: {
    targetType: 'SELLER',
    title: 'Страница продавца',
    description:
      'Задел под отдельный seller extractor и сбор расширенного профиля продавца.',
    placeholder: 'https://www.amazon.com/sp?seller=A1XAJB9J3EEKC1',
  },
};

export const SUPPORTED_JOB_TYPES: CrawlJobType[] = [
  'PRODUCT_PAGE',
  'CATEGORY_PAGE',
];

JOB_TYPE_META.PRODUCT_PAGE = {
  ...JOB_TYPE_META.PRODUCT_PAGE,
  title: 'Карточка товара',
  description:
    'Запускает полный pipeline для одного товара: карточка, продавцы и все страницы отзывов.',
};

JOB_TYPE_META.CATEGORY_PAGE = {
  ...JOB_TYPE_META.CATEGORY_PAGE,
  title: 'Категория',
  description:
    'Парсит листинг категории, затем автоматически ставит задачи на товары, отзывы и продавцов.',
  placeholder:
    'https://www.amazon.com/Notebooks-Laptop-Computers/b/?ie=UTF8&node=565108&ref_=sv_pc_1',
};

export function getTaskTypeMeta(type?: CrawlJobType) {
  if (!type) {
    return SUPPORTED_JOB_TYPES.reduce(
      (accumulator, jobType) => {
        accumulator[jobType] = JOB_TYPE_META[jobType];
        return accumulator;
      },
      {} as Pick<typeof JOB_TYPE_META, (typeof SUPPORTED_JOB_TYPES)[number]>,
    );
  }

  return JOB_TYPE_META[type];
}

export function deriveTargetKey(
  type: CrawlJobType,
  sourceUrl: string,
  manualValue: string,
): string {
  const trimmedManual = manualValue.trim();

  if (trimmedManual) {
    return trimmedManual;
  }

  const trimmedSourceUrl = sourceUrl.trim();

  if (!trimmedSourceUrl) {
    return '';
  }

  try {
    const url = new URL(trimmedSourceUrl);
    const pathAsin = url.pathname.match(
      /\/(?:dp|gp\/product|product-reviews)\/([A-Z0-9]{10})(?:[/?]|$)/i,
    )?.[1];

    switch (type) {
      case 'PRODUCT_PAGE':
      case 'PRODUCT_REVIEWS_PAGE':
        return pathAsin?.toUpperCase() ?? '';
      case 'OFFER_LISTING_PAGE':
        return (
          url.searchParams.get('asin')?.toUpperCase() ??
          pathAsin?.toUpperCase() ??
          ''
        );
      case 'SELLER_PAGE':
        return url.searchParams.get('seller')?.toUpperCase() ?? '';
      case 'SEARCH_RESULTS_PAGE':
      case 'CATEGORY_PAGE':
        return `${url.hostname}${url.pathname}${url.search}`.slice(0, 255);
      default:
        return '';
    }
  } catch {
    return '';
  }
}

export function isActiveStatus(status: CrawlJobStatus): boolean {
  return status === 'PENDING' || status === 'IN_PROGRESS' || status === 'RETRYING';
}

export function matchStatusGroup(
  job: CrawlJobResponse,
  statusGroup: CrawlJobStatusGroup,
): boolean {
  if (statusGroup === 'all') {
    return true;
  }

  if (statusGroup === 'active') {
    return isActiveStatus(job.status);
  }

  if (statusGroup === 'completed') {
    return job.status === 'COMPLETED';
  }

  return !isActiveStatus(job.status);
}

export function sortJobsDescending(left: CrawlJobResponse, right: CrawlJobResponse) {
  return new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime();
}

export function upsertJob(
  previousJobs: CrawlJobResponse[],
  nextJob: CrawlJobResponse,
): CrawlJobResponse[] {
  const nextJobs = previousJobs.filter((job) => job.publicId !== nextJob.publicId);
  nextJobs.unshift(nextJob);
  return nextJobs.sort(sortJobsDescending);
}

export function getStatusLabel(status: CrawlJobStatus): string {
  switch (status) {
    case 'PENDING':
      return 'В очереди';
    case 'IN_PROGRESS':
      return 'В работе';
    case 'COMPLETED':
      return 'Завершено';
    case 'FAILED':
      return 'Ошибка';
    case 'RETRYING':
      return 'Повтор';
    case 'CANCELLED':
      return 'Отменено';
    default:
      return status;
  }
}

export function getStatusTone(status: CrawlJobStatus): string {
  return status.toLowerCase();
}

export function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(value));
}
