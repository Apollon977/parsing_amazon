import { Buffer } from 'node:buffer';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  buildCookieHeader,
  listCookies,
  writeCookieSnapshot,
} from './cookies.js';

function normalizeBody(data) {
  if (typeof data === 'string') {
    return data;
  }

  if (Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }

  return JSON.stringify(data, null, 2);
}

function sanitizeSegment(value) {
  return value.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '');
}

function resolveAbsoluteUrl(session, url) {
  if (!url) {
    throw new Error('Request URL is required.');
  }

  const baseURL = session?._config?.baseURL ?? undefined;
  return new URL(url, baseURL).toString();
}

function buildRequestConfig(step) {
  return {
    headers: step.headers ?? {},
    params: step.params ?? undefined,
  };
}

function buildRequestData(step) {
  if (step.method === 'GET') {
    return undefined;
  }

  if (step.bodyType === 'form' && step.data && typeof step.data === 'object') {
    return new URLSearchParams(step.data).toString();
  }

  return step.data;
}

function buildRequestHeaders(step) {
  const headers = { ...(step.headers ?? {}) };

  if (step.method === 'POST' && step.bodyType === 'form') {
    headers['Content-Type'] ??= 'application/x-www-form-urlencoded';
  }

  if (step.method === 'POST' && step.bodyType === 'json') {
    headers['Content-Type'] ??= 'application/json';
  }

  return headers;
}

async function writeTextArtifact(filePath, contents) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, contents, 'utf8');
}

async function writeJsonArtifact(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8');
}

async function executeRequest(session, step) {
  const method = step.method.toUpperCase();
  const config = buildRequestConfig({
    ...step,
    headers: buildRequestHeaders(step),
  });

  if (method === 'GET') {
    return session.get(step.url, config);
  }

  if (method === 'POST') {
    return session.post(step.url, buildRequestData(step), config);
  }

  throw new Error(`Unsupported pipeline method: ${method}`);
}

export async function runPipeline({
  session,
  steps,
  artifactsDir = path.resolve('parser', 'manual-session', 'artifacts', 'latest'),
  continueOnError = false,
} = {}) {
  if (!session) {
    throw new Error('A session instance is required.');
  }

  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error('Pipeline steps are required.');
  }

  const results = [];

  await fs.mkdir(artifactsDir, { recursive: true });

  for (const [index, rawStep] of steps.entries()) {
    const step = {
      enabled: true,
      method: 'GET',
      bodyType: 'raw',
      ...rawStep,
    };

    const stepNumber = index + 1;
    const stepLabel = sanitizeSegment(step.name || `step-${stepNumber}`);
    const requestUrl = resolveAbsoluteUrl(session, step.url);

    if (!step.enabled) {
      const skipped = {
        stepNumber,
        name: step.name,
        method: step.method,
        requestUrl,
        status: 'SKIPPED',
        note: step.note ?? null,
      };

      results.push(skipped);
      continue;
    }

    const cookiesBefore = listCookies(session, requestUrl);

    try {
      const response = await executeRequest(session, step);
      const finalUrl = response.url ?? requestUrl;
      const responseBody = normalizeBody(response.data);
      const cookiesAfter = listCookies(session, finalUrl);
      const cookieNamesBefore = new Set(cookiesBefore.map((cookie) => cookie.key));
      const newCookies = cookiesAfter
        .filter((cookie) => !cookieNamesBefore.has(cookie.key))
        .map((cookie) => cookie.key);

      const bodyFile = path.join(
        artifactsDir,
        `${String(stepNumber).padStart(2, '0')}-${stepLabel}.body.txt`,
      );
      const summaryFile = path.join(
        artifactsDir,
        `${String(stepNumber).padStart(2, '0')}-${stepLabel}.summary.json`,
      );
      const cookiesFile = path.join(
        artifactsDir,
        `${String(stepNumber).padStart(2, '0')}-${stepLabel}.cookies.json`,
      );

      await writeTextArtifact(bodyFile, responseBody);
      await writeCookieSnapshot(session, cookiesFile);

      const summary = {
        stepNumber,
        name: step.name,
        note: step.note ?? null,
        method: step.method,
        requestUrl,
        finalUrl,
        httpStatus: response.status,
        cookiesBefore,
        cookiesAfter,
        newCookies,
        cookieHeader: buildCookieHeader(session, finalUrl),
        headers: response.headers,
        bodyFile,
      };

      await writeJsonArtifact(summaryFile, summary);

      results.push({
        ...summary,
        status: 'COMPLETED',
        summaryFile,
        bodyPreview: responseBody.slice(0, 200),
      });
    } catch (error) {
      const failure = {
        stepNumber,
        name: step.name,
        note: step.note ?? null,
        method: step.method,
        requestUrl,
        status: 'FAILED',
        error: error instanceof Error ? error.message : String(error),
      };

      const failureFile = path.join(
        artifactsDir,
        `${String(stepNumber).padStart(2, '0')}-${stepLabel}.error.json`,
      );

      await writeJsonArtifact(failureFile, failure);
      results.push({ ...failure, summaryFile: failureFile });

      if (!continueOnError) {
        throw new Error(
          `Pipeline stopped at step "${step.name}": ${failure.error}`,
        );
      }
    }
  }

  const reportFile = path.join(artifactsDir, 'pipeline-report.json');
  await writeJsonArtifact(reportFile, results);

  return {
    artifactsDir,
    reportFile,
    results,
  };
}
