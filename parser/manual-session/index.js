import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { DEFAULT_COOKIE_SNAPSHOT_PATH } from '../index.js';
import { writeCookieSnapshot } from './cookies.js';
import { runPipeline } from './pipeline.js';
import { createManualAmazonSession, describeManualSession } from './session.js';

const CURRENT_FILE = fileURLToPath(import.meta.url);
const DEFAULT_PIPELINE = './pipelines/amazon-warmup.pipeline.js';

function parseCliArgs(argv) {
  const args = {
    pipeline: DEFAULT_PIPELINE,
    targetUrl: 'https://www.amazon.com/dp/B0BSVJT9J8',
    artifactsDir: path.resolve('parser', 'manual-session', 'artifacts', 'latest'),
    continueOnError: false,
    cookiesFile: DEFAULT_COOKIE_SNAPSHOT_PATH,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];

    if (value === '--pipeline') {
      args.pipeline = argv[index + 1];
      index += 1;
      continue;
    }

    if (value === '--target-url') {
      args.targetUrl = argv[index + 1];
      index += 1;
      continue;
    }

    if (value === '--artifacts-dir') {
      args.artifactsDir = path.resolve(argv[index + 1]);
      index += 1;
      continue;
    }

    if (value === '--cookies-file') {
      args.cookiesFile = path.resolve(argv[index + 1]);
      index += 1;
      continue;
    }

    if (value === '--continue-on-error') {
      args.continueOnError = true;
    }
  }

  return args;
}

async function loadPipelineModule(pipelinePath) {
  const resolvedPath = path.isAbsolute(pipelinePath)
    ? pipelinePath
    : path.resolve(path.dirname(CURRENT_FILE), pipelinePath);

  const imported = await import(pathToFileURL(resolvedPath).href);

  if (typeof imported.createPipeline === 'function') {
    return imported.createPipeline;
  }

  if (Array.isArray(imported.default)) {
    return () => imported.default;
  }

  throw new Error(
    'Pipeline module must export createPipeline(options) or a default array of steps.',
  );
}

function printUsage() {
  console.log('Manual session pipeline for cookie collection');
  console.log('');
  console.log('Usage: npm run parser:manual -- [options]');
  console.log('');
  console.log('Options:');
  console.log(
    '  --pipeline <path>       Relative path to a pipeline module inside parser/manual-session',
  );
  console.log('  --target-url <url>      Override the target page for the default pipeline');
  console.log('  --artifacts-dir <path>  Directory for HTML, summaries and cookies');
  console.log('  --cookies-file <path>   Preload cookies from a saved final-cookies.json snapshot');
  console.log('  --continue-on-error     Continue even if one of the steps fails');
  console.log('');
  console.log('Examples:');
  console.log(
    '  npm run parser:manual -- --target-url "https://www.amazon.com/dp/B0BSVJT9J8"',
  );
  console.log(
    '  npm run parser:manual -- --cookies-file "parser/manual-session/artifacts/latest/final-cookies.json"',
  );
  console.log(
    '  npm run parser:manual -- --pipeline ./pipelines/amazon-warmup.pipeline.js',
  );
}

export {
  createManualAmazonSession,
  describeManualSession,
  runPipeline,
  writeCookieSnapshot,
};

async function runCli() {
  const args = parseCliArgs(process.argv.slice(2));

  if (process.argv.includes('--help')) {
    printUsage();
    return;
  }

  const session = createManualAmazonSession({
    ...(args.cookiesFile ? { cookieSnapshotPath: args.cookiesFile } : {}),
  });
  const sessionInfo = describeManualSession(session);
  const buildPipeline = await loadPipelineModule(args.pipeline);
  const pipeline = buildPipeline({
    targetUrl: args.targetUrl,
  });

  console.log('Session info:');
  console.log(JSON.stringify(sessionInfo, null, 2));
  console.log('');
  console.log('Pipeline steps:');
  console.log(
    JSON.stringify(
      pipeline.map((step) => ({
        name: step.name,
        enabled: step.enabled ?? true,
        method: step.method ?? 'GET',
        url: step.url,
        note: step.note ?? null,
      })),
      null,
      2,
    ),
  );
  console.log('');

  const result = await runPipeline({
    session,
    steps: pipeline,
    artifactsDir: args.artifactsDir,
    continueOnError: args.continueOnError,
  });

  const finalCookiesFile = path.join(result.artifactsDir, 'final-cookies.json');
  await writeCookieSnapshot(session, finalCookiesFile);

  console.log('Pipeline completed.');
  console.log(`Artifacts: ${result.artifactsDir}`);
  console.log(`Report: ${result.reportFile}`);
  console.log(`Final cookies: ${finalCookiesFile}`);
  console.log('');

  for (const step of result.results) {
    console.log(
      `[${step.status}] ${step.name} -> ${step.requestUrl}${step.httpStatus ? ` (${step.httpStatus})` : ''
      }`,
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === CURRENT_FILE) {
  void runCli().catch((error) => {
    console.error('Manual session pipeline failed:', error);
    process.exitCode = 1;
  });
}
