import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { CurlSession, LogLevel, logger, libcurlVersion } from 'koffi-curl';
import { CookieJar } from 'tough-cookie';

const copiedCookie = `session-id=141-5242416-9206355; i18n-prefs=USD; lc-main=en_US; ubid-main=132-2446206-9877420; sso-state-main=Xdsso|ZQG7g3AgfWlIv5KAROi1GH_SiHWITgmsXBBhDqokNKx1mGoZwKy7snA94KCfidhK2ykSEelueBsQ0UsVbVehysxiSKwGTruIBgJTnIjyzL_GaFrE; at-main=Atza|gQAUyyoFAwEBAM-I1uLimDGzpz6ZMiHTce7RjQ2tnjax9lhmskuC6GdFaW7lR2HOXP6fiMCEpqmBGQOVeBadx7uEHr7-ARi1GsfTkClCsIcAEk4uAuvgPivZSVz-B-ZMDFD7oX8mngn7w14EvLdUNiBzkcpeiDMgi1tej97RrLQOw1jZ3c5rbJsnlMBqEFTnTPBvLVwoJ_j-rNSsEch5V9gOKazTFFoStr86wvUnOI4B4OB8Ikm_uC2qJQ4JjdqiXoS_TnzQmrvwPhZaboQQxP5CgUAiYOncM5blQPal9EHL7DJqx_q0dpCkeh2mtzVdsHKhRB29gkfMo3O2KMqsUdKo-e92l9krc-w77XCC_5YCUKgj; sess-at-main=aO/gRf1Nsb58C4KetIe04GxChVDynsOuqRVe4NoN0Js=; sst-main=Sst1|PQL0l1ger9YNvA1dogCFSj_5CXpLir9LBu5fyb8C8CeKU90mk7udkvaqKnabSNnvPUi2_FpRUnTfoUMfTfeV-hvpmLUFfLWzcY8j27wmFep6PWLWAKNfGKw0q-BFuAoq452YbPutJAfZR4H3j60oA0YTOo87CjiQzmg3pX7V__qyVxldNNa9dFaEbAi_uukDZ95fz93CunQxFF2yWficEe7IsTVMYocs1iRe--kq-D6M1yyj0IGLtW_AYamdbnXQQ8siujAb7dFjfLFOakEjQ1AqQNBlLGV9w-PHeMCpkmpspv8; skin=noskin; session-id-time=2082787201l; x-main="7W3S2UYeyL5qk8GLihEZ3NQdKJoeOM1rnl?HFLAvTFV4tAD7qmStMgZMNmfWIlHd"; session-token=hw7Ynu7nHbGoIwron9J8B3HCABOuu81jByX/Hg63yEH1jl5tlTyjjmRwWx7bo5QY6eqbsblbr30krd6L0rOT7tbuqWn0ABOF+qloErsJt1ue3ymgiUBzH9X/tmH6SgAfFh0fiD+E182pbu7yCxEG2Fc13sUx9s7fI9ZGAMmmsjLOricbtb+ai2TJPLhB6drNjck3m13J+TbtAb4W0fPe4+K0rXgEwPKWv213iaQhaXb0OXpN9pp3SH5xjE+U+ObO`

const DEFAULT_TIMEOUT_MS = Number.parseInt(
    process.env.PARSER_TIMEOUT_MS ?? '30000',
    10,
);
const SAFE_DEFAULT_TIMEOUT_MS = Number.isNaN(DEFAULT_TIMEOUT_MS)
    ? 30000
    : DEFAULT_TIMEOUT_MS;
const DEFAULT_HARD_TIMEOUT_MS = Number.parseInt(
    process.env.PARSER_HARD_TIMEOUT_MS ??
        String(SAFE_DEFAULT_TIMEOUT_MS + 5000),
    10,
);
const SAFE_DEFAULT_HARD_TIMEOUT_MS = Number.isNaN(DEFAULT_HARD_TIMEOUT_MS)
    ? SAFE_DEFAULT_TIMEOUT_MS + 5000
    : DEFAULT_HARD_TIMEOUT_MS;
const DEFAULT_IMPERSONATE = process.env.PARSER_IMPERSONATE ?? 'chrome146';
const AMAZON_BASE_URL = 'https://www.amazon.com';
const DEFAULT_COOKIE_SNAPSHOT_PATH =
    process.env.AMAZON_COOKIE_SNAPSHOT_PATH ?? null;
const CURRENT_FILE = fileURLToPath(import.meta.url);
const AMAZON_BROWSER_HEADER_OVERRIDES = Object.freeze({
    'viewport-width': '1920',
    'device-memory': '8',
    downlink: '9.5',
    dpr: '1',
    ect: '4g',
    rtt: '100',
    'sec-ch-device-memory': '8',
    'sec-ch-dpr': '1',
    'sec-ch-ua': `"Chromium";v="146", "Not-A.Brand";v="24", "Google Chrome";v="146"`,
    'sec-ch-ua-full-version-list': `"Chromium";v="146.0.7680.80", "Not-A.Brand";v="24.0.0.0", "Google Chrome";v="146.0.7680.80"`,
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'sec-ch-ua-platform-version': '"10.0.0"',
    'sec-ch-viewport-width': '1920',
    Cookie: copiedCookie
});
const AMAZON_HEADER_OVERRIDE_KEYS = new Set(
    Object.keys(AMAZON_BROWSER_HEADER_OVERRIDES),
);

logger.setLevel(
    process.env.KOFFI_CURL_DEBUG === '1' ? LogLevel.DEBUG : LogLevel.ERROR,
);

function normalizeBody(data) {
    if (typeof data === 'string') {
        return data;
    }

    if (Buffer.isBuffer(data)) {
        return data.toString('utf8');
    }

    return JSON.stringify(data, null, 2);
}

function buildAmazonHeaders(headers = {}) {
    return {
        Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
        'Upgrade-Insecure-Requests': '1',
        ...AMAZON_BROWSER_HEADER_OVERRIDES,
        ...headers,
    };
}

function splitSessionConfig(overrides = {}) {
    const sessionConfig = {};
    const headerOverrides = {};

    for (const [key, value] of Object.entries(overrides)) {
        if (key === 'headers' || key === 'cookieSnapshotPath') {
            continue;
        }

        if (AMAZON_HEADER_OVERRIDE_KEYS.has(key)) {
            headerOverrides[key] = String(value);
            continue;
        }

        sessionConfig[key] = value;
    }

    return { sessionConfig, headerOverrides };
}

function loadCookieJarFromSnapshot(cookieSnapshotPath) {
    if (!cookieSnapshotPath) {
        return { jar: undefined, resolvedPath: null };
    }

    const resolvedPath = path.resolve(cookieSnapshotPath);
    const snapshot = JSON.parse(readFileSync(resolvedPath, 'utf8'));

    return {
        jar: CookieJar.deserializeSync(snapshot),
        resolvedPath,
    };
}

export function createAmazonSession(overrides = {}) {
    const { headers = {}, cookieSnapshotPath = DEFAULT_COOKIE_SNAPSHOT_PATH } =
        overrides;
    const { sessionConfig, headerOverrides } = splitSessionConfig(overrides);
    const { jar, resolvedPath } = loadCookieJarFromSnapshot(cookieSnapshotPath);

    const session = new CurlSession({
        baseURL: AMAZON_BASE_URL,
        timeout: SAFE_DEFAULT_TIMEOUT_MS,
        followRedirects: true,
        maxRedirects: 5,
        verifySsl: true,
        impersonate: DEFAULT_IMPERSONATE,
        headers: buildAmazonHeaders({
            ...headerOverrides,
            ...headers,
        }),
        ...(jar ? { jar } : {}),
        ...sessionConfig,
    });

    session._cookieSnapshotPath = resolvedPath;

    return session;
}

export { libcurlVersion };
export { AMAZON_BROWSER_HEADER_OVERRIDES, DEFAULT_COOKIE_SNAPSHOT_PATH };
export const amazonSession = createAmazonSession();

export function describeAmazonSession(session = amazonSession) {
    const cookieCount =
        session?.jar?.serializeSync?.()?.cookies?.length ?? 0;

    return {
        libcurlVersion: libcurlVersion(),
        impersonate: session?._config?.impersonate ?? DEFAULT_IMPERSONATE,
        baseURL: session?._config?.baseURL ?? null,
        hasCookieJar: Boolean(session?.jar),
        cookieCount,
        cookieSnapshotPath: session?._cookieSnapshotPath ?? null,
    };
}

export async function fetchAmazonPage(urlOrPath, config = {}) {
    if (!urlOrPath) {
        throw new Error('Amazon URL or path is required.');
    }

    const {
        headers = {},
        session,
        timeout,
        hardTimeout,
        isolatedSession = true,
        ...requestConfig
    } = config;
    const resolvedTimeout = resolveTimeoutValue(timeout, SAFE_DEFAULT_TIMEOUT_MS);
    const resolvedHardTimeout = resolveTimeoutValue(
        hardTimeout,
        SAFE_DEFAULT_HARD_TIMEOUT_MS,
    );
    const requestSession =
        session ??
        (isolatedSession
            ? createAmazonSession({ timeout: resolvedTimeout })
            : amazonSession);
    let timeoutHandle;

    const requestPromise = requestSession.get(urlOrPath, {
        ...requestConfig,
        timeout: resolvedTimeout,
        headers: buildAmazonHeaders(headers),
    });

    try {
        const response = await Promise.race([
            requestPromise,
            new Promise((_, reject) => {
                timeoutHandle = setTimeout(() => {
                    reject(
                        new Error(
                            `Amazon request timed out after ${resolvedHardTimeout}ms: ${urlOrPath}`,
                        ),
                    );
                }, resolvedHardTimeout);
            }),
        ]);

        return {
            status: response.status,
            url: response.url,
            headers: response.headers,
            body: normalizeBody(response.data),
            rawBody: response.data,
        };
    } catch (error) {
        throw wrapAmazonRequestError(error, urlOrPath);
    } finally {
        if (timeoutHandle) {
            clearTimeout(timeoutHandle);
        }
    }
}

export async function fetchAmazonProductPage(asin, config = {}) {
    if (!asin) {
        throw new Error('ASIN is required.');
    }

    return fetchAmazonPage(`${AMAZON_BASE_URL}/dp/${asin}`, config);
}

export async function fetchAmazonReviewsPage(asin, config = {}) {
    if (!asin) {
        throw new Error('ASIN is required.');
    }

    return fetchAmazonPage(`${AMAZON_BASE_URL}/product-reviews/${asin}`, config);
}

export async function fetchJson(urlOrPath, config = {}) {
    const response = await fetchAmazonPage(urlOrPath, {
        ...config,
        headers: {
            Accept: 'application/json',
            ...config.headers,
        },
    });

    return typeof response.rawBody === 'string'
        ? JSON.parse(response.rawBody)
        : response.rawBody;
}

async function runCli() {
    const urlOrPath = process.argv[2];

    if (!urlOrPath) {
        console.log(`koffi-curl initialized. libcurl: ${libcurlVersion()}`);
        console.log(`Impersonate: ${DEFAULT_IMPERSONATE}`);
        console.log(
            `Session cookies enabled: ${Boolean(amazonSession.jar).toString()}`,
        );
        console.log('Usage: npm run parser:start -- <amazon-url-or-path>');
        return;
    }

    const response = await fetchAmazonPage(urlOrPath);

    console.log(`Status: ${response.status}`);
    console.log(`Final URL: ${response.url}`);
    console.log('');
    console.log(response.body.slice(0, 1000));
}

if (process.argv[1] && path.resolve(process.argv[1]) === CURRENT_FILE) {
    void runCli().catch((error) => {
        console.error('Parser request failed:', error);
        process.exitCode = 1;
    });
}

function resolveTimeoutValue(value, fallback) {
    const resolved =
        typeof value === 'number'
            ? value
            : Number.parseInt(String(value ?? fallback), 10);

    if (Number.isNaN(resolved) || resolved <= 0) {
        return fallback;
    }

    return resolved;
}

function wrapAmazonRequestError(error, urlOrPath) {
    if (error instanceof Error) {
        error.message = `Amazon request failed for ${urlOrPath}: ${error.message}`;
        return error;
    }

    return new Error(`Amazon request failed for ${urlOrPath}: ${String(error)}`);
}
