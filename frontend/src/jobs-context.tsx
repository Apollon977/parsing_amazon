import {
  createContext,
  PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { io, Socket } from 'socket.io-client';
import { API_BASE_URL, matchStatusGroup, SOCKET_BASE_URL, sortJobsDescending, upsertJob } from './jobs';
import type {
  CreateJobInput,
  CrawlJobResponse,
  CrawlJobStatusGroup,
  JobsLoadingState,
} from './types';

type JobsContextValue = {
  jobs: CrawlJobResponse[];
  connectionState: 'connecting' | 'connected' | 'disconnected';
  lastError: string | null;
  loadingState: JobsLoadingState;
  createJob(input: CreateJobInput): Promise<CrawlJobResponse>;
  refreshJobs(statusGroup?: CrawlJobStatusGroup): Promise<void>;
  ensureJobLoaded(publicId: string): Promise<void>;
  refreshJob(publicId: string): Promise<void>;
};

const initialLoadingState: JobsLoadingState = {
  active: false,
  completed: false,
  finished: false,
  all: false,
  single: false,
};

const JobsContext = createContext<JobsContextValue | null>(null);

export function JobsProvider(props: PropsWithChildren) {
  const [jobs, setJobs] = useState<CrawlJobResponse[]>([]);
  const [connectionState, setConnectionState] = useState<
    'connecting' | 'connected' | 'disconnected'
  >('connecting');
  const [lastError, setLastError] = useState<string | null>(null);
  const [loadingState, setLoadingState] = useState<JobsLoadingState>(initialLoadingState);

  useEffect(() => {
    void Promise.all([refreshJobsInternal('active'), refreshJobsInternal('finished')]);
  }, []);

  useEffect(() => {
    const socket: Socket = io(
      SOCKET_BASE_URL ? `${SOCKET_BASE_URL}/crawl-jobs` : '/crawl-jobs',
      {
        path: '/socket.io',
        transports: ['websocket'],
      },
    );

    socket.on('connect', () => {
      setConnectionState('connected');
    });

    socket.on('disconnect', () => {
      setConnectionState('disconnected');
    });

    socket.on('connect_error', () => {
      setConnectionState('disconnected');
    });

    socket.on('crawl-jobs.job-updated', (job: CrawlJobResponse) => {
      setJobs((previous) => upsertJob(previous, job));
    });

    return () => {
      socket.close();
    };
  }, []);

  const refreshJobs = useCallback(async (statusGroup: CrawlJobStatusGroup = 'all') => {
    await refreshJobsInternal(statusGroup);
  }, []);

  const refreshJob = useCallback(async (publicId: string) => {
    setLoadingState((previous) => ({
      ...previous,
      single: true,
    }));
    setLastError(null);

    try {
      const response = await fetch(`${API_BASE_URL}/api/crawl-jobs/${publicId}`);

      if (!response.ok) {
        throw new Error(`Не удалось загрузить задачу (${response.status}).`);
      }

      const job = (await response.json()) as CrawlJobResponse;
      setJobs((previous) => upsertJob(previous, job));
    } catch (error) {
      setLastError(
        error instanceof Error ? error.message : 'Не удалось загрузить задачу.',
      );
    } finally {
      setLoadingState((previous) => ({
        ...previous,
        single: false,
      }));
    }
  }, [jobs]);

  const ensureJobLoaded = useCallback(async (publicId: string) => {
    const existingJob = jobs.find((job) => job.publicId === publicId);

    if (existingJob) {
      return;
    }

    await refreshJob(publicId);
  }, [jobs, refreshJob]);

  const createJob = useCallback(async (input: CreateJobInput) => {
    setLastError(null);

    const response = await fetch(`${API_BASE_URL}/api/crawl-jobs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...input,
        sourceUrl: input.sourceUrl.trim(),
        targetKey: input.targetKey?.trim() || undefined,
      }),
    });

    const payload = (await response.json()) as
      | CrawlJobResponse
      | { message?: string | string[] };

    if (!response.ok) {
      const responseMessage = Array.isArray(payload.message)
        ? payload.message.join(', ')
        : payload.message;

      throw new Error(responseMessage ?? `Не удалось создать задачу (${response.status}).`);
    }

    const job = payload as CrawlJobResponse;
    setJobs((previous) => upsertJob(previous, job));
    return job;
  }, []);

  const value = useMemo<JobsContextValue>(
    () => ({
      jobs,
      connectionState,
      lastError,
      loadingState,
      createJob,
      refreshJobs,
      ensureJobLoaded,
      refreshJob,
    }),
    [
      connectionState,
      createJob,
      ensureJobLoaded,
      jobs,
      lastError,
      loadingState,
      refreshJob,
      refreshJobs,
    ],
  );

  return <JobsContext.Provider value={value}>{props.children}</JobsContext.Provider>;

  async function refreshJobsInternal(statusGroup: CrawlJobStatusGroup) {
    setLoadingState((previous) => ({
      ...previous,
      [statusGroup]: true,
    }));
    setLastError(null);

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/crawl-jobs?limit=50&statusGroup=${statusGroup}`,
      );

      if (!response.ok) {
        throw new Error(`Не удалось загрузить список задач (${response.status}).`);
      }

      const payload = (await response.json()) as CrawlJobResponse[];

      setJobs((previous) => {
        const nextJobs = [...previous];

        if (statusGroup !== 'all') {
          const preservedJobs = nextJobs.filter(
            (job) => !matchStatusGroup(job, statusGroup),
          );
          return [...preservedJobs, ...payload].sort(sortJobsDescending);
        }

        return [...payload].sort(sortJobsDescending);
      });
    } catch (error) {
      setLastError(
        error instanceof Error
          ? error.message
          : 'Не удалось загрузить список задач.',
      );
    } finally {
      setLoadingState((previous) => ({
        ...previous,
        [statusGroup]: false,
      }));
    }
  }
}

export function useJobs(): JobsContextValue {
  const context = useContext(JobsContext);

  if (!context) {
    throw new Error('useJobs must be used within JobsProvider.');
  }

  return context;
}
