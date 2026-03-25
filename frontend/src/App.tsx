import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { JobsProvider, useJobs } from './jobs-context';
import {
  API_BASE_URL,
  deriveTargetKey,
  formatDateTime,
  getStatusLabel,
  getStatusTone,
  getTaskTypeMeta,
  isActiveStatus,
} from './jobs';
import type {
  CrawlJobParsedResultResponse,
  CrawlJobResponse,
  CrawlJobRuntimeLog,
  CrawlJobResultSummary,
  CrawlJobType,
} from './types';

type JobDetailsTab =
  | 'overview'
  | 'logs'
  | 'pipeline'
  | 'products'
  | 'product'
  | 'offers'
  | 'reviews'
  | 'raw';

function App() {
  return (
    <JobsProvider>
      <Routes>
        <Route path="/" element={<AppLayout />}>
          <Route index element={<Navigate to="/jobs/active" replace />} />
          <Route path="jobs">
            <Route path="new" element={<CreateJobPage />} />
            <Route path="active" element={<JobsListPage statusGroup="active" />} />
            <Route path="finished" element={<JobsListPage statusGroup="finished" />} />
            <Route path=":publicId" element={<JobDetailsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/jobs/active" replace />} />
        </Route>
      </Routes>
    </JobsProvider>
  );
}

function AppLayout() {
  const { connectionState, jobs } = useJobs();
  const activeCount = jobs.filter((job) => isActiveStatus(job.status)).length;
  const finishedCount = jobs.filter((job) => !isActiveStatus(job.status)).length;

  return (
    <div className="app-shell">
      <div className="app-backdrop app-backdrop-left" />
      <div className="app-backdrop app-backdrop-right" />

      <aside className="sidebar">
        <Link className="brand" to="/jobs/active">
          <span className="brand-kicker">Amazon Parser</span>
          <strong>Control Room</strong>
          <small>очередь, worker, realtime-статусы и распарсенные данные</small>
        </Link>

        <nav className="nav-list" aria-label="Основная навигация">
          <NavLink className={resolveNavClassName} to="/jobs/new">
            <span>Новая задача</span>
            <small>вставить ссылку и запустить парсинг</small>
          </NavLink>
          <NavLink className={resolveNavClassName} to="/jobs/active">
            <span>Активные задачи</span>
            <small>{activeCount} в очереди, в работе или на retry</small>
          </NavLink>
          <NavLink className={resolveNavClassName} to="/jobs/finished">
            <span>Завершенные задачи</span>
            <small>{finishedCount} задач с результатом или ошибкой</small>
          </NavLink>
        </nav>

        <div className="sidebar-card">
          <div className="status-line">
            <span className={`status-dot status-${connectionState}`} />
            <span>
              Socket.IO:{' '}
              {connectionState === 'connected'
                ? 'подключен'
                : connectionState === 'connecting'
                  ? 'подключение'
                  : 'отключен'}
            </span>
          </div>
          <p>
            Во время парсинга страница задачи показывает процент, текущий шаг и live-логи
            worker-а. После завершения здесь же виден результат: карточка товара, продавцы,
            отзывы и сырой HTML.
          </p>
        </div>
      </aside>

      <div className="page-shell">
        <header className="page-header">
          <div className="page-header-copy">
            <span className="eyebrow">Realtime Parsing Dashboard</span>
            <h1>Понятно, что делает задача и что уже спарсилось</h1>
            <p>
              Интерфейс разделен на отдельные маршруты: создание новой задачи, активная
              очередь, завершенные задачи и экран результата с live-прогрессом.
            </p>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function CreateJobPage() {
  const navigate = useNavigate();
  const { createJob, refreshJobs } = useJobs();
  const [type, setType] = useState<CrawlJobType>('PRODUCT_PAGE');
  const [sourceUrl, setSourceUrl] = useState('https://www.amazon.com/dp/B0BSVJT9J8');
  const [targetKey, setTargetKey] = useState('');
  const [parserVersion, setParserVersion] = useState('ui-manual');
  const [priority, setPriority] = useState(100);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const typeMeta = getTaskTypeMeta(type);
  const derivedTargetKey = useMemo(
    () => deriveTargetKey(type, sourceUrl, targetKey),
    [sourceUrl, targetKey, type],
  );
  const manualTargetKey = targetKey.trim();
  const canSubmit = sourceUrl.trim().length > 0 && derivedTargetKey.length > 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorText(null);

    if (!canSubmit) {
      setErrorText(
        'Для этой задачи нужен либо корректный URL, либо target key, который можно вычислить из ссылки.',
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const job = await createJob({
        type,
        targetType: typeMeta.targetType,
        sourceUrl,
        targetKey: manualTargetKey || undefined,
        parserVersion: parserVersion.trim() || 'ui-manual',
        priority,
      });

      await refreshJobs('active');
      navigate(`/jobs/${job.publicId}`);
    } catch (error) {
      setErrorText(
        error instanceof Error ? error.message : 'Не удалось создать задачу.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="route-stack">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span className="panel-kicker">Создание</span>
            <h2>Новая задача парсинга</h2>
            <p className="panel-text">
              Вставь ссылку Amazon, нажми запуск и сразу попадешь на экран live-прогресса.
            </p>
          </div>
        </div>

        <form className="form-stack" onSubmit={handleSubmit}>
          <label className="field">
            <span>Тип страницы</span>
            <select
              value={type}
              onChange={(event) => setType(event.target.value as CrawlJobType)}
            >
              {Object.entries(getTaskTypeMeta()).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.title}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Source URL</span>
            <input
              type="url"
              placeholder={typeMeta.placeholder}
              value={sourceUrl}
              onChange={(event) => setSourceUrl(event.target.value)}
            />
          </label>

          <label className="field">
            <span>Target key</span>
            <input
              type="text"
              placeholder="Можно оставить пустым"
              value={targetKey}
              onChange={(event) => setTargetKey(event.target.value.toUpperCase())}
            />
          </label>

          <div className="field-row">
            <label className="field field-grow">
              <span>Parser version</span>
              <input
                type="text"
                value={parserVersion}
                onChange={(event) => setParserVersion(event.target.value)}
              />
            </label>

            <label className="field field-compact">
              <span>Priority</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={priority}
                onChange={(event) => setPriority(Number(event.target.value))}
              />
            </label>
          </div>

          <div className="note-card">
            <strong>{typeMeta.title}</strong>
            <p>{typeMeta.description}</p>
            <p>
              Если поле <code>targetKey</code> оставить пустым, backend попробует вычислить
              его автоматически из <code>sourceUrl</code>.
            </p>
            <p>
              Сейчас будет использовано:{' '}
              <code>{derivedTargetKey || 'ключ пока не определяется'}</code>
            </p>
            <p className="note-muted">
              После создания задача откроется на экране деталей: там будет крутилка,
              процент выполнения, текущий шаг и live-логи worker-а.
            </p>
          </div>

          <TaskLaunchPlan type={type} />

          {isSubmitting ? (
            <div className="progress-inline">
              <span className="loading-ring" />
              <span>Создаем задачу и переключаемся на live-экран...</span>
            </div>
          ) : null}

          {errorText ? <div className="flash flash-error">{errorText}</div> : null}

          <div className="actions-row">
            <button className="primary-button" disabled={!canSubmit || isSubmitting} type="submit">
              {isSubmitting ? 'Создаем...' : 'Создать задачу'}
            </button>
            <Link className="ghost-button link-button" to="/jobs/active">
              Перейти к активным задачам
            </Link>
          </div>
        </form>
      </section>
    </div>
  );
}

function TaskLaunchPlan(props: { type: CrawlJobType }) {
  const steps =
    props.type === 'CATEGORY_PAGE'
      ? [
          '1. Корневая задача разбирает category/listing page и находит ссылки на товары.',
          '2. Для каждого найденного товара автоматически создается отдельный PRODUCT_PAGE job.',
          '3. Каждый product job сам ставит follow-up на отзывы и offer listing.',
          '4. Параллельность обеспечивает RabbitMQ и пул worker-процессов, поэтому товары и их дочерние jobs идут одновременно.',
        ]
      : [
          '1. Корневая задача разбирает карточку товара и сохраняет сам product.',
          '2. Затем автоматически создается PRODUCT_REVIEWS_PAGE job для отзывов.',
          '3. Если у карточки есть other sellers или offer listing, создается отдельный OFFER_LISTING_PAGE job.',
          '4. Отзывы и продавцы обрабатываются отдельными worker-процессами и не блокируют API.',
        ];

  return (
    <div className="note-card launch-plan-card">
      <strong>Что именно запустится</strong>
      <div className="launch-plan-list">
        {steps.map((step) => (
          <p key={step}>{step}</p>
        ))}
      </div>
    </div>
  );
}

function JobsListPage(props: { statusGroup: 'active' | 'finished' }) {
  const { connectionState, jobs, refreshJobs, loadingState, lastError } = useJobs();

  useEffect(() => {
    void refreshJobs(props.statusGroup);
  }, [props.statusGroup, refreshJobs]);

  useEffect(() => {
    if (connectionState === 'connected') {
      return;
    }

    const intervalHandle = window.setInterval(() => {
      void refreshJobs(props.statusGroup);
    }, 3000);

    return () => {
      window.clearInterval(intervalHandle);
    };
  }, [connectionState, props.statusGroup, refreshJobs]);

  const filteredJobs = useMemo(
    () =>
      jobs.filter((job) =>
        props.statusGroup === 'active'
          ? isActiveStatus(job.status)
          : !isActiveStatus(job.status),
      ),
    [jobs, props.statusGroup],
  );

  const title =
    props.statusGroup === 'active' ? 'Активные задачи' : 'Завершенные задачи';
  const description =
    props.statusGroup === 'active'
      ? 'Здесь видно, какая задача сейчас качает HTML, разбирает страницу или пишет данные в Postgres.'
      : 'Здесь виден итог парсинга: какие карточки, продавцы и отзывы уже сохранены.';

  return (
    <div className="route-stack">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span className="panel-kicker">Список задач</span>
            <h2>{title}</h2>
            <p className="panel-text">{description}</p>
          </div>

          <button
            className="ghost-button"
            type="button"
            onClick={() => void refreshJobs(props.statusGroup)}
          >
            Обновить
          </button>
        </div>

        {lastError ? <div className="flash flash-error">{lastError}</div> : null}

        <div className="summary-row">
          <div className="summary-pill">
            <strong>{filteredJobs.length}</strong>
            <span>задач в этом разделе</span>
          </div>
          <div className="summary-pill">
            <strong>{loadingState[props.statusGroup] ? '...' : 'готово'}</strong>
            <span>
              {loadingState[props.statusGroup]
                ? 'обновляем список'
                : 'данные синхронизированы'}
            </span>
          </div>
        </div>

        <div className="cards-column">
          {filteredJobs.length === 0 ? (
            <div className="empty-state">
              <p>
                {props.statusGroup === 'active'
                  ? 'Сейчас нет активных задач.'
                  : 'Завершенных задач пока нет.'}
              </p>
            </div>
          ) : null}

          {filteredJobs.map((job) => (
            <JobCard
              key={job.publicId}
              job={job}
              showResultPreview={props.statusGroup === 'finished'}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function JobDetailsPage() {
  const params = useParams<{ publicId: string }>();
  const { connectionState, ensureJobLoaded, jobs, loadingState, refreshJob } = useJobs();
  const publicId = params.publicId ?? '';
  const [result, setResult] = useState<CrawlJobParsedResultResponse | null>(null);
  const [resultState, setResultState] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  );
  const [resultError, setResultError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<JobDetailsTab>('overview');

  useEffect(() => {
    if (publicId) {
      void ensureJobLoaded(publicId);
    }
  }, [ensureJobLoaded, publicId]);

  useEffect(() => {
    setResult(null);
    setResultState('idle');
    setResultError(null);
    setActiveTab('overview');
  }, [publicId]);

  const job = jobs.find((item) => item.publicId === publicId) ?? null;
  const isListingRootJob =
    job?.type === 'CATEGORY_PAGE' || job?.type === 'SEARCH_RESULTS_PAGE';
  const canPreviewResultWhileActive = Boolean(isListingRootJob);

  const loadResult = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!publicId) {
        return;
      }

      if (!options?.silent) {
        setResultState('loading');
      }

      setResultError(null);

      const response = await fetch(`${API_BASE_URL}/api/crawl-jobs/${publicId}/result`);
      const payload = (await response.json()) as
        | CrawlJobParsedResultResponse
        | { message?: string };

      if (!response.ok) {
        throw new Error(
          typeof payload === 'object' && payload && 'message' in payload
            ? payload.message ?? `Не удалось загрузить результат (${response.status}).`
            : `Не удалось загрузить результат (${response.status}).`,
        );
      }

      setResult(payload as CrawlJobParsedResultResponse);
      setResultState('ready');
    },
    [publicId],
  );

  useEffect(() => {
    if (!publicId) {
      return;
    }

    if (!job || isActiveStatus(job.status) || connectionState !== 'connected') {
      const intervalHandle = window.setInterval(() => {
        void refreshJob(publicId);
      }, 1500);

      return () => {
        window.clearInterval(intervalHandle);
      };
    }

    return;
  }, [connectionState, job, publicId, refreshJob]);

  useEffect(() => {
    if (!publicId || !job || isActiveStatus(job.status)) {
      return;
    }

    let isMounted = true;

    void loadResult().catch((error: unknown) => {
      if (!isMounted) {
        return;
      }

      setResultState('error');
      setResultError(
        error instanceof Error ? error.message : 'Не удалось загрузить результат.',
      );
    });

    return () => {
      isMounted = false;
    };
  }, [canPreviewResultWhileActive, job, loadResult, publicId]);

  useEffect(() => {
    const shouldPollResult = Boolean(
      publicId &&
        job &&
        ((canPreviewResultWhileActive && isActiveStatus(job.status)) ||
          result?.pipeline.hasActiveJobs),
    );

    if (!shouldPollResult) {
      return;
    }

    const intervalHandle = window.setInterval(() => {
      void loadResult({ silent: true }).catch((error: unknown) => {
        setResultError(
          error instanceof Error ? error.message : 'Не удалось загрузить результат.',
        );
      });
    }, 2500);

    return () => {
      window.clearInterval(intervalHandle);
    };
  }, [
    canPreviewResultWhileActive,
    job,
    loadResult,
    publicId,
    result?.pipeline.hasActiveJobs,
  ]);

  if (!publicId) {
    return <Navigate to="/jobs/active" replace />;
  }

  const resultTabsAvailable =
    !isActiveStatus(job?.status ?? 'PENDING') ||
    Boolean(
      canPreviewResultWhileActive &&
        result &&
        (result.hasData ||
          result.pipeline.totalJobsCount > 0 ||
          result.discoveredProducts.length > 0),
    );
  const tabs: Array<{ key: JobDetailsTab; label: string; meta?: string | null }> = [
    {
      key: 'overview',
      label: 'Обзор',
      meta: job ? getStatusLabel(job.status) : null,
    },
    {
      key: 'logs',
      label: 'Логи',
      meta: job ? String(job.runtimeLogs.length) : null,
    },
  ];

  if (resultTabsAvailable) {
    tabs.push({
      key: 'pipeline',
      label: 'Pipeline',
      meta:
        resultState === 'ready' && result
          ? `${result.pipeline.completedJobsCount}/${result.pipeline.totalJobsCount}`
          : null,
    });

    if (isListingRootJob) {
      tabs.push(
        {
          key: 'products',
          label: 'Товары',
          meta:
            resultState === 'ready' && result
              ? String(result.discoveredProducts.length || result.pipeline.productJobsCount)
              : null,
        },
        {
          key: 'raw',
          label: 'Raw HTML',
          meta:
            resultState === 'ready' && result
              ? String(result.summary.rawPagesStoredCount)
              : null,
        },
      );
    } else {
      tabs.push(
        {
          key: 'product',
          label: 'Товар',
          meta: result?.product?.asin ?? null,
        },
        {
          key: 'offers',
          label: 'Продавцы',
          meta:
            resultState === 'ready' && result
              ? String(result.summary.offersStoredCount)
              : null,
        },
        {
          key: 'reviews',
          label: 'Отзывы',
          meta:
            resultState === 'ready' && result
              ? String(result.summary.reviewsStoredCount)
              : null,
        },
        {
          key: 'raw',
          label: 'Raw HTML',
          meta:
            resultState === 'ready' && result
              ? String(result.summary.rawPagesStoredCount)
              : null,
        },
      );
    }
  }

  return (
    <div className="route-stack">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span className="panel-kicker">Карточка задачи</span>
            <h2>Live-статус и результат парсинга</h2>
          </div>
          <div className="actions-row">
            <Link className="ghost-button link-button" to="/jobs/active">
              Активные
            </Link>
            <Link className="ghost-button link-button" to="/jobs/finished">
              Завершенные
            </Link>
          </div>
        </div>

        {!job && loadingState.single ? (
          <div className="empty-state">
            <p>Загружаем задачу...</p>
          </div>
        ) : null}

        {job ? (
          <>
            <ProgressHero job={job} pipeline={result?.pipeline ?? null} />
            <DetailsTabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />

            {activeTab === 'overview' ? (
              <>
                <div className="detail-list">
                  <DetailRow label="Public ID" value={job.publicId} />
                  <DetailRow label="Тип" value={job.type} />
                  <DetailRow label="Target type" value={job.targetType} />
                  <DetailRow label="Marketplace" value={job.marketplaceCode} />
                  <DetailRow label="Priority" value={String(job.priority)} />
                  <DetailRow label="Parser version" value={job.parserVersion ?? '—'} />
                  <DetailRow label="Создана" value={formatDateTime(job.createdAt)} />
                  <DetailRow label="Scheduled" value={formatDateTime(job.scheduledAt)} />
                  <DetailRow
                    label="Started"
                    value={job.startedAt ? formatDateTime(job.startedAt) : '—'}
                  />
                  <DetailRow
                    label="Finished"
                    value={job.finishedAt ? formatDateTime(job.finishedAt) : '—'}
                  />
                  <DetailRow label="Обновлена" value={formatDateTime(job.updatedAt)} />
                </div>

                {resultState === 'loading' ? (
                  <div className="progress-inline">
                    <span className="loading-ring" />
                    <span>Загружаем агрегированный результат пайплайна...</span>
                  </div>
                ) : null}

                {resultError ? <div className="flash flash-error">{resultError}</div> : null}

                {resultState === 'ready' && result ? (
                  <PipelineOverviewPanel
                    result={result}
                    isListingRootJob={Boolean(isListingRootJob)}
                  />
                ) : null}

                <div className="note-card">
                  <strong>Комментарий worker</strong>
                  <p>
                    {job.errorMessage ??
                      job.statusMessage ??
                      'Ошибок нет. Следим за прогрессом в реальном времени.'}
                  </p>
                </div>
              </>
            ) : null}

            {activeTab === 'logs' ? (
              <section className="panel-section">
                <div className="section-heading">
                  <h3>Live-логи worker-а</h3>
                  <span>{job.runtimeLogs.length} записей</span>
                </div>
                <RuntimeLogs logs={job.runtimeLogs} />
              </section>
            ) : null}

            {!isActiveStatus(job.status) && activeTab !== 'overview' && activeTab !== 'logs' ? (
              <section className="panel-section">
                <div className="section-heading">
                  <h3>Что уже спарсилось</h3>
                  <span>данные из Postgres и raw_pages</span>
                </div>

                {resultState === 'loading' ? (
                  <div className="progress-inline">
                    <span className="loading-ring" />
                    <span>Загружаем распарсенный результат...</span>
                  </div>
                ) : null}

                {resultError ? <div className="flash flash-error">{resultError}</div> : null}

                {resultState === 'ready' && result ? (
                  <ParsedResult
                    activeTab={activeTab}
                    result={result}
                    isListingRootJob={Boolean(isListingRootJob)}
                  />
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

function ProgressHero(props: {
  job: CrawlJobResponse;
  pipeline: CrawlJobParsedResultResponse['pipeline'] | null;
}) {
  const hasPipeline = Boolean(props.pipeline) && (props.pipeline?.totalJobsCount ?? 0) > 1;
  const hasActivePipeline = Boolean(props.pipeline?.hasActiveJobs);
  const isWorking = isActiveStatus(props.job.status) || hasActivePipeline;
  const progressPercent = hasPipeline
    ? props.pipeline?.progressPercent ?? 0
    : props.job.progressPercent ?? (props.job.status === 'COMPLETED' ? 100 : 0);
  const title = props.job.resultSummary?.title ?? props.job.targetKey;
  const statusText = hasActivePipeline
    ? `Дочерний pipeline: ${props.pipeline?.completedJobsCount ?? 0}/${props.pipeline?.totalJobsCount ?? 0} задач завершено, активных ${props.pipeline?.activeJobsCount ?? 0}.`
    : hasPipeline
      ? `Корневая страница уже разобрана. Полный pipeline завершен на ${props.pipeline?.progressPercent ?? 0}% (${props.pipeline?.completedJobsCount ?? 0}/${props.pipeline?.totalJobsCount ?? 0}).`
      : props.job.statusMessage ?? 'Ждем следующий шаг worker-а.';

  return (
    <section className="progress-card">
      <div className="progress-card-main">
        <div className="progress-title-row">
          <span className={`badge badge-${getStatusTone(props.job.status)}`}>
            {getStatusLabel(props.job.status)}
          </span>
          {hasActivePipeline ? (
            <span className="chip chip-primary">Follow-up pipeline active</span>
          ) : hasPipeline ? (
            <span className="chip">Есть дочерний pipeline</span>
          ) : null}
          {isWorking ? <span className="loading-ring" /> : null}
        </div>

        <h3>{title}</h3>
        <p>{props.job.sourceUrl}</p>

        <div className="progress-inline">
          <strong>{progressPercent}%</strong>
          <span>{statusText}</span>
        </div>

        <div className="progress-meter" aria-label={`Прогресс ${progressPercent}%`}>
          <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
        </div>
      </div>

      <div className="progress-side">
        <div className="detail-attempt">
          <span>Попытка</span>
          <strong>{props.job.attempt}</strong>
        </div>
        {hasPipeline && props.pipeline ? (
          <div className="chip-row">
            <span className="chip">{props.pipeline.totalJobsCount} задач в pipeline</span>
            <span className="chip">{props.pipeline.productJobsCount} товаров</span>
            <span className="chip">{props.pipeline.reviewJobsCount} review jobs</span>
          </div>
        ) : null}
        <ResultSummaryChips summary={props.job.resultSummary} />
      </div>
    </section>
  );
}

function JobCard(props: { job: CrawlJobResponse; showResultPreview: boolean }) {
  const progressPercent =
    props.job.progressPercent ?? (props.job.status === 'COMPLETED' ? 100 : 0);

  return (
    <Link className="job-card" to={`/jobs/${props.job.publicId}`}>
      <div className="job-card-top">
        <span className={`badge badge-${getStatusTone(props.job.status)}`}>
          {getStatusLabel(props.job.status)}
        </span>
        <span className="job-card-time">{formatDateTime(props.job.updatedAt)}</span>
      </div>

      <strong>{props.job.resultSummary?.title ?? props.job.targetKey}</strong>
      <span className="job-card-meta">
        {props.job.type} · попытка {props.job.attempt}
      </span>
      <span className="job-card-url">{props.job.sourceUrl}</span>

      <div className="progress-inline progress-inline-tight">
        {isActiveStatus(props.job.status) ? <span className="loading-ring loading-ring-small" /> : null}
        <span>
          {progressPercent}% · {props.job.statusMessage ?? 'Статус обновится автоматически.'}
        </span>
      </div>

      <div className="progress-meter progress-meter-small">
        <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
      </div>

      {props.showResultPreview ? <ResultSummaryChips summary={props.job.resultSummary} /> : null}
    </Link>
  );
}

function DetailsTabs(props: {
  tabs: Array<{ key: JobDetailsTab; label: string; meta?: string | null }>;
  activeTab: JobDetailsTab;
  onChange(nextTab: JobDetailsTab): void;
}) {
  return (
    <div className="tabs-row" role="tablist" aria-label="Навигация по карточке задачи">
      {props.tabs.map((tab) => (
        <button
          key={tab.key}
          aria-selected={props.activeTab === tab.key}
          className={props.activeTab === tab.key ? 'tab-button tab-button-active' : 'tab-button'}
          role="tab"
          type="button"
          onClick={() => props.onChange(tab.key)}
        >
          <span>{tab.label}</span>
          {tab.meta ? <small>{tab.meta}</small> : null}
        </button>
      ))}
    </div>
  );
}

function ResultSummaryChips(props: { summary: CrawlJobResultSummary | null }) {
  if (!props.summary) {
    return null;
  }

  const primaryItems = [
    props.summary.subtitle,
    props.summary.productsDiscovered !== null &&
    props.summary.productsDiscovered !== undefined
      ? `${props.summary.productsDiscovered} товаров найдено`
      : null,
    props.summary.categoriesCount !== null
      ? `${props.summary.categoriesCount} категорий`
      : null,
    props.summary.offersCount !== null ? `${props.summary.offersCount} офферов` : null,
    props.summary.sellersCount !== null
      ? `${props.summary.sellersCount} продавцов`
      : null,
    props.summary.reviewsParsed !== null
      ? `${props.summary.reviewsParsed} отзывов на этой странице`
      : null,
    props.summary.reviewsCount !== null
      ? `${props.summary.reviewsCount} отзывов на Amazon`
      : null,
    props.summary.currentPageNumber !== null
      ? `страница ${props.summary.currentPageNumber}`
      : null,
    props.summary.nextPageScheduled === true
      ? 'следующая страница поставлена в очередь'
      : null,
  ].filter((item): item is string => Boolean(item));

  if (primaryItems.length === 0) {
    return null;
  }

  return (
    <div className="chip-row">
      {primaryItems.map((item) => (
        <span
          key={item}
          className={item === props.summary.subtitle ? 'chip chip-subtle' : 'chip'}
        >
          {item}
        </span>
      ))}
    </div>
  );

  const items = [
    props.summary.categoriesCount !== null
      ? `${props.summary.categoriesCount} РєР°С‚РµРіРѕСЂРёР№`
      : null,
    props.summary.offersCount !== null ? `${props.summary.offersCount} РѕС„С„РµСЂРѕРІ` : null,
    props.summary.sellersCount !== null
      ? `${props.summary.sellersCount} РїСЂРѕРґР°РІС†РѕРІ`
      : null,
    props.summary.reviewsParsed !== null
      ? `${props.summary.reviewsParsed} РѕС‚Р·С‹РІРѕРІ РЅР° СЌС‚РѕР№ СЃС‚СЂР°РЅРёС†Рµ`
      : null,
    props.summary.reviewsCount !== null
      ? `${props.summary.reviewsCount} РѕС‚Р·С‹РІРѕРІ РІСЃРµРіРѕ`
      : null,
    props.summary.currentPageNumber !== null
      ? `СЃС‚СЂР°РЅРёС†Р° ${props.summary.currentPageNumber}`
      : null,
    props.summary.nextPageScheduled === true ? 'СЃР»РµРґСѓСЋС‰Р°СЏ СЃС‚СЂР°РЅРёС†Р° РїРѕСЃС‚Р°РІР»РµРЅР° РІ РѕС‡РµСЂРµРґСЊ' : null,
  ].filter((item): item is string => Boolean(item));

  if (items.length === 0 && !props.summary.subtitle) {
    return null;
  }

  return (
    <div className="chip-row">
      {props.summary.subtitle ? <span className="chip chip-subtle">{props.summary.subtitle}</span> : null}
      {items.map((item) => (
        <span key={item} className="chip">
          {item}
        </span>
      ))}
    </div>
  );
}

function RuntimeLogs(props: { logs: CrawlJobRuntimeLog[] }) {
  if (props.logs.length === 0) {
    return (
      <div className="empty-state empty-state-compact">
        <p>Логи worker-а появятся здесь сразу после начала обработки.</p>
      </div>
    );
  }

  return (
    <div className="log-list">
      {props.logs
        .slice()
        .reverse()
        .map((entry) => (
          <div key={`${entry.at}-${entry.message}`} className={`log-row log-${entry.level}`}>
            <span className="log-time">{formatDateTime(entry.at)}</span>
            <strong>{entry.level.toUpperCase()}</strong>
            <span>{entry.message}</span>
          </div>
        ))}
    </div>
  );
}

function ParsedResult(props: {
  activeTab: JobDetailsTab;
  result: CrawlJobParsedResultResponse;
  isListingRootJob: boolean;
}) {
  if (!props.result.hasData) {
    return (
      <div className="empty-state empty-state-compact">
        <p>Для этой задачи пока нет сохраненного результата.</p>
      </div>
    );
  }

  if (props.activeTab === 'pipeline') {
    return <PipelineResultSection result={props.result} />;
  }

  if (props.isListingRootJob) {
    if (props.activeTab === 'products') {
      return <DiscoveredProductsSection result={props.result} />;
    }

    if (props.activeTab === 'raw') {
      return <RawPagesResultSection result={props.result} />;
    }

    return null;
  }

  if (props.activeTab === 'product') {
    return <ProductResultSection result={props.result} />;
  }

  if (props.activeTab === 'offers') {
    return <OffersResultSection result={props.result} />;
  }

  if (props.activeTab === 'reviews') {
    return <ReviewsResultSection result={props.result} />;
  }

  if (props.activeTab === 'raw') {
    return <RawPagesResultSection result={props.result} />;
  }

  return null;
}

function PipelineOverviewPanel(props: {
  result: CrawlJobParsedResultResponse;
  isListingRootJob: boolean;
}) {
  return (
    <section className="panel-section">
      <SectionTitle
        meta={`${props.result.pipeline.completedJobsCount} из ${props.result.pipeline.totalJobsCount} задач завершено`}
        subtitle="Сводка показывает, как движется дочерний pipeline по товарам, отзывам и офферам."
        title="Сводка пайплайна"
      />

      <PipelineOverviewCard result={props.result} />

      {props.isListingRootJob ? (
        <div className="note-card">
          <strong>Как читать category job</strong>
          <p>
            Корневая category-задача быстро разбирает листинг, а затем параллельно ставит
            дочерние product, review и offer jobs. Именно их сводка показана ниже.
          </p>
        </div>
      ) : null}

      <PipelineResultSection result={props.result} />
    </section>
  );
}

function PipelineResultSection(props: { result: CrawlJobParsedResultResponse }) {
  const { pipeline, pipelineJobs } = props.result;

  if (pipelineJobs.length === 0) {
    return (
      <div className="empty-state empty-state-compact">
        <p>У этой задачи пока нет дочерних jobs.</p>
      </div>
    );
  }

  return (
    <div className="entity-list">
      {pipelineJobs.map((job) => (
        <Link
          key={job.publicId}
          className="entity-card entity-card-compact link-card"
          to={`/jobs/${job.publicId}`}
        >
          <div className="entity-copy">
            <div className="status-inline">
              <span className={`badge badge-${getStatusTone(job.status)}`}>
                {getStatusLabel(job.status)}
              </span>
              <span>{job.type}</span>
            </div>
            <strong>{job.title}</strong>
            <span>{job.targetKey}</span>
            <span>{job.progressPercent ?? 0}%</span>
            <span>{job.statusMessage ?? 'Статус обновится автоматически.'}</span>
            <span>{formatDateTime(job.updatedAt)}</span>
          </div>
        </Link>
      ))}
      {pipeline.hasActiveJobs ? (
        <div className="note-card">
          <strong>Пайплайн еще работает</strong>
          <p>
            Список выше будет обновляться автоматически, пока есть активные дочерние задачи.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function DiscoveredProductsSection(props: { result: CrawlJobParsedResultResponse }) {
  const { discoveredProducts, pipeline } = props.result;

  return (
    <section className="panel-section">
      <SectionTitle
        meta={`${discoveredProducts.length} найдено в root job`}
        subtitle="Каждая карточка ниже показывает, что уже нашлось на листинге и насколько глубоко дошел дочерний pipeline по товару."
        title="Товары из листинга"
      />

      <div className="metric-row">
        <MetricCard label="Найдено товаров" note="в корневой category job" value={discoveredProducts.length} />
        <MetricCard label="Завершено" note="дочерних задач" tone="cool" value={pipeline.completedJobsCount} />
        <MetricCard label="Активно" note="еще обрабатывается" value={pipeline.activeJobsCount} />
        <MetricCard label="С ошибкой" note="нужна проверка" tone="warm" value={pipeline.failedJobsCount} />
      </div>

      {pipeline.hasActiveJobs ? (
        <div className="note-card">
          <strong>Парсинг категории продолжается</strong>
          <p>
            Category job уже нашел товары. Теперь дочерние product/review/offer jobs продолжают
            обогащать данные параллельно.
          </p>
        </div>
      ) : null}

      {discoveredProducts.length === 0 ? (
        <div className="empty-state empty-state-compact">
          <p>В этой задаче пока не найдено товаров.</p>
        </div>
      ) : (
        <div className="entity-list">
          {discoveredProducts.map((product) => (
            <div key={product.publicId} className="entity-card">
              {product.mainImageUrl ? (
                <img alt={product.title} className="product-thumb" src={product.mainImageUrl} />
              ) : null}

              <div className="entity-copy">
                <div className="status-inline">
                  <span className={`badge badge-${getStatusTone(product.status)}`}>
                    {getStatusLabel(product.status)}
                  </span>
                  <span>ASIN {product.targetKey}</span>
                  {product.position ? <span>Позиция {product.position}</span> : null}
                </div>
                <strong className="entity-title">{product.title}</strong>
                <div className="entity-meta">
                  <span>{product.brand ?? 'Бренд не указан'}</span>
                  <span>
                    Рейтинг: {product.averageRating ?? '—'} · отзывов на Amazon:{' '}
                    {product.reviewsReportedTotalCount ?? '—'}
                  </span>
                  <span>
                    В открытом HTML найдено: {product.reviewsAvailableCount ?? '—'} · сохранено отзывов:{' '}
                    {product.reviewsStoredCount}
                  </span>
                  <span>
                    Сохранено офферов: {product.offersStoredCount} · review jobs:{' '}
                    {product.reviewJobsCompletedCount}/{product.reviewJobsCount} · offer jobs:{' '}
                    {product.offerJobsCompletedCount}/{product.offerJobsCount}
                  </span>
                </div>
                <div className="entity-supporting">
                  <span>{product.statusMessage ?? 'Ожидаем обновление статуса.'}</span>
                  <span>{product.progressPercent ?? 0}% · {formatDateTime(product.updatedAt)}</span>
                </div>

                <div className="actions-row actions-row-wrap">
                  <Link className="ghost-button link-button" to={`/jobs/${product.publicId}`}>
                    Открыть job товара
                  </Link>
                  <a className="ghost-button link-button" href={product.sourceUrl} rel="noreferrer" target="_blank">
                    Открыть Amazon
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function SectionTitle(props: {
  title: string;
  subtitle: string;
  meta?: string | null;
}) {
  return (
    <div className="section-heading">
      <div className="section-title">
        <h3>{props.title}</h3>
        <p>{props.subtitle}</p>
      </div>
      {props.meta ? <span>{props.meta}</span> : null}
    </div>
  );
}

function MetricCard(props: {
  label: string;
  value: string | number;
  note?: string;
  tone?: 'default' | 'warm' | 'cool';
}) {
  return (
    <div className={`metric-card metric-card-${props.tone ?? 'default'}`}>
      <span className="metric-label">{props.label}</span>
      <strong className="metric-value">{props.value}</strong>
      {props.note ? <span className="metric-note">{props.note}</span> : null}
    </div>
  );
}

function PipelineOverviewCard(props: { result: CrawlJobParsedResultResponse }) {
  const { pipeline } = props.result;

  return (
    <div className="note-card note-card-spaced">
      <strong>Статус дочернего pipeline</strong>
      <p>
        {pipeline.hasActiveJobs
          ? 'Корневая задача уже разобрала исходную страницу, а дочерние jobs продолжают собирать товары, отзывы и офферы.'
          : 'Дочерний pipeline закончил обработку товаров, отзывов и офферов для этой корневой задачи.'}
      </p>
      <div className="metric-row">
        <MetricCard
          label="Завершено"
          note="успешно обработанных задач"
          value={pipeline.completedJobsCount}
        />
        <MetricCard
          label="Активно"
          note="в очереди или в работе"
          tone="cool"
          value={pipeline.activeJobsCount}
        />
        <MetricCard
          label="С ошибкой"
          note="задач, требующих внимания"
          tone="warm"
          value={pipeline.failedJobsCount}
        />
        <MetricCard label="Товары" note="product jobs" value={pipeline.productJobsCount} />
        <MetricCard label="Отзывы" note="review jobs" value={pipeline.reviewJobsCount} />
        <MetricCard label="Офферы" note="offer jobs" value={pipeline.offerJobsCount} />
      </div>
      <div
        className="progress-meter progress-meter-spaced"
        aria-label={`Pipeline ${pipeline.progressPercent}%`}
      >
        <div
          className="progress-fill"
          style={{ width: `${pipeline.progressPercent}%` }}
        />
      </div>
    </div>
  );
}

function ResultCountsNote(props: { result: CrawlJobParsedResultResponse }) {
  const { summary } = props.result;
  const hasReviewGap = summary.reviewsReportedTotalCount > summary.reviewsStoredCount;

  return (
    <div className="note-card">
      <strong>Что означают счетчики отзывов</strong>
      <p>
        На product page Amazon сейчас заявлено <strong>{summary.reviewsReportedTotalCount}</strong>{' '}
        отзывов. В открытом HTML, который отдал парсер, мы увидели{' '}
        <strong>{summary.reviewsAvailableCount}</strong>. В нашей базе уже сохранено{' '}
        <strong>{summary.reviewsStoredCount}</strong>, а на текущем экране показываются{' '}
        <strong>{summary.reviewsShownCount}</strong> последних сохраненных отзывов.
      </p>
      {hasReviewGap ? (
        <p>
          Amazon может отдавать только ограниченную часть отзывов в открытом HTML-ответе, поэтому
          количество отзывов на карточке и количество реально сохраненных отзывов иногда заметно
          отличаются.
        </p>
      ) : null}
    </div>
  );
}

function ProductResultSection(props: { result: CrawlJobParsedResultResponse }) {
  const { product, summary } = props.result;

  if (!product) {
    return (
      <section className="panel-section">
        <div className="section-heading">
          <h3>Товар</h3>
          <span>карточка пока не сохранена</span>
        </div>
        <div className="empty-state empty-state-compact">
          <p>Карточка товара пока не сохранена в базе.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="panel-section">
      <SectionTitle
        meta={product.asin}
        subtitle="Здесь видно ядро карточки товара: что Amazon показывает на странице и что уже реально сохранено у нас."
        title="Карточка товара"
      />

      <div className="metric-row">
        <MetricCard label="Категории" note="связано с товаром" value={summary.categoriesCount} />
        <MetricCard label="Отзывы на Amazon" note="число с карточки" tone="cool" value={summary.reviewsReportedTotalCount} />
        <MetricCard label="Открыто в HTML" note="реально увидели в ответе" value={summary.reviewsAvailableCount} />
        <MetricCard label="Сохранено отзывов" note="лежит у нас в базе" tone="warm" value={summary.reviewsStoredCount} />
      </div>

      <div className="entity-card entity-card-featured">
        {product.mainImageUrl ? (
          <img alt={product.title} className="product-thumb" src={product.mainImageUrl} />
        ) : null}

        <div className="entity-copy">
          <strong className="entity-title entity-title-lg">{product.title}</strong>
          <div className="entity-meta">
            <span>{product.brand ?? 'Бренд не указан'}</span>
            <span>
              Рейтинг: {product.averageRating ?? '—'} · отзывов на Amazon: {product.reviewsCount ?? '—'}
            </span>
          </div>
          {product.productUrl ? (
            <a href={product.productUrl} rel="noreferrer" target="_blank">
              Открыть карточку на Amazon
            </a>
          ) : null}
          {product.description ? <p>{product.description}</p> : null}
        </div>
      </div>

      {product.categories.length > 0 ? (
        <div className="chip-row">
          {product.categories.map((category) => (
            <span
              key={`${category.categoryKey}-${category.isPrimary ? 'primary' : 'secondary'}`}
              className={category.isPrimary ? 'chip chip-primary' : 'chip'}
            >
              {category.name}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function OffersResultSection(props: { result: CrawlJobParsedResultResponse }) {
  const { offers, summary } = props.result;

  return (
    <section className="panel-section">
      <SectionTitle
        meta={`показано ${summary.offersShownCount} из ${summary.offersStoredCount}`}
        subtitle="Это текущие предложения продавцов, которые удалось сохранить для товара."
        title="Продавцы и офферы"
      />

      <div className="metric-row">
        <MetricCard label="Сохранено" note="офферов в базе" value={summary.offersStoredCount} />
        <MetricCard label="Показано" note="в текущем интерфейсе" tone="cool" value={summary.offersShownCount} />
        <MetricCard label="Продавцы" note="уникальных sellers" value={summary.sellersCount} />
      </div>

      {offers.length === 0 ? (
        <div className="empty-state empty-state-compact">
          <p>Офферы пока не сохранены.</p>
        </div>
      ) : (
        <div className="entity-list">
          {offers.map((offer) => (
            <div key={offer.id} className="entity-card entity-card-compact">
              <div className="entity-copy">
                <strong className="entity-title">
                  {offer.sellerName} {offer.isBuyBox ? 'В· Buy Box' : ''}
                </strong>
                <div className="entity-meta">
                  <span>
                    Цена: {offer.priceAmount ?? '—'} {offer.currencyCode ?? ''}
                  </span>
                  <span>
                    Condition: {offer.conditionType} · Fulfillment: {offer.fulfillmentChannel}
                  </span>
                  <span>{offer.availabilityText ?? 'Наличие не указано'}</span>
                </div>
                <div className="entity-supporting">
                  <span>Seen: {formatDateTime(offer.lastSeenAt)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ReviewsResultSection(props: { result: CrawlJobParsedResultResponse }) {
  const { reviews, summary } = props.result;

  return (
    <section className="panel-section">
      <SectionTitle
        meta={`показано ${summary.reviewsShownCount} из ${summary.reviewsStoredCount} сохраненных`}
        subtitle="Отдельно показываем, сколько Amazon заявляет на карточке, сколько отзывов реально было доступно в открытом HTML и сколько уже лежит у нас."
        title="Комментарии и отзывы"
      />

      <div className="metric-row">
        <MetricCard label="Amazon показывает" note="общее число на карточке" tone="cool" value={summary.reviewsReportedTotalCount} />
        <MetricCard label="Открыто в HTML" note="реально попало в ответ" value={summary.reviewsAvailableCount} />
        <MetricCard label="Сохранено" note="отзывов в базе" tone="warm" value={summary.reviewsStoredCount} />
        <MetricCard label="Показано" note="на текущем экране" value={summary.reviewsShownCount} />
      </div>

      <ResultCountsNote result={props.result} />

      {reviews.length === 0 ? (
        <div className="empty-state empty-state-compact">
          <p>Отзывы пока не сохранены.</p>
        </div>
      ) : (
        <div className="entity-list">
          {reviews.map((review) => (
            <div key={review.id} className="entity-card entity-card-compact">
              <div className="entity-copy">
                <strong className="entity-title">{review.title ?? 'Без заголовка'}</strong>
                <div className="entity-meta">
                  <span>
                    {review.author?.displayName ?? 'Аноним'} · рейтинг {review.rating ?? '—'} ·{' '}
                    {review.reviewedAt ? formatDateTime(review.reviewedAt) : 'Дата не указана'}
                  </span>
                  <span>
                    Helpful votes: {review.helpfulVotes} · Verified purchase:{' '}
                    {review.verifiedPurchase ? 'yes' : 'no'} · Vine: {review.vineVoice ? 'yes' : 'no'}
                  </span>
                </div>
                {review.body ? <p>{review.body}</p> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function RawPagesResultSection(props: { result: CrawlJobParsedResultResponse }) {
  const { rawPages, summary } = props.result;

  return (
    <section className="panel-section">
      <SectionTitle
        meta={`показано ${summary.rawPagesShownCount} из ${summary.rawPagesStoredCount}`}
        subtitle="Сырые HTML-страницы сохраняются отдельно, чтобы можно было перепарсить данные без повторного запроса к Amazon."
        title="Сырые страницы"
      />

      <div className="metric-row">
        <MetricCard label="Сохранено raw pages" note="всего в базе" value={summary.rawPagesStoredCount} />
        <MetricCard label="Показано" note="в этом результате" tone="cool" value={summary.rawPagesShownCount} />
      </div>

      {rawPages.length === 0 ? (
        <div className="empty-state empty-state-compact">
          <p>Raw HTML еще не сохранен.</p>
        </div>
      ) : (
        <div className="entity-list">
          {rawPages.map((rawPage) => (
            <div key={rawPage.id} className="entity-card entity-card-compact">
              <div className="entity-copy">
                <strong className="entity-title">{rawPage.pageType}</strong>
                <div className="entity-meta">
                  <span>HTTP: {rawPage.httpStatus ?? '—'}</span>
                  <span>{rawPage.storageKey}</span>
                </div>
                <div className="entity-supporting">
                  <span>{formatDateTime(rawPage.fetchedAt)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DetailRow(props: { label: string; value: string }) {
  return (
    <div className="detail-row">
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </div>
  );
}

function resolveNavClassName(props: { isActive: boolean }) {
  return props.isActive ? 'nav-link nav-link-active' : 'nav-link';
}

export default App;

