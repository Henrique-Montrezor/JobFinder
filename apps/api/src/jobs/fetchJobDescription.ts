import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent, request as undiciRequest } from 'undici';
import { load } from 'cheerio';
import ipaddr from 'ipaddr.js';

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 8_000;

export type ResolveHost = (hostname: string) => Promise<string[]>;

export type SafeRequest = (input: {
  url: URL;
  resolvedAddress: string;
  maxBytes: number;
}) => Promise<{
  status: number;
  contentType: string | null;
  location: string | null;
  body: Uint8Array;
}>;

export class JobFetchError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'JobFetchError';
  }
}

const resolveHostByDns: ResolveHost = async (hostname) => {
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map(({ address }) => address);
};

function isPublicAddress(address: string): boolean {
  try {
    let parsed = ipaddr.parse(address);
    if (parsed.kind() === 'ipv6') {
      const ipv6 = parsed as ipaddr.IPv6;
      if (ipv6.isIPv4MappedAddress()) parsed = ipv6.toIPv4Address();
    }
    return parsed.range() === 'unicast';
  } catch {
    return false;
  }
}

function validateUrl(url: URL): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new JobFetchError('INVALID_JOB_URL', 'Job URL must use HTTP or HTTPS.');
  }
  if (url.username || url.password) {
    throw new JobFetchError('INVALID_JOB_URL', 'Job URL credentials are not allowed.');
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new JobFetchError('FORBIDDEN_JOB_DESTINATION', 'Job URL destination is not public.');
  }

  if (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80')) {
    throw new JobFetchError('FORBIDDEN_JOB_DESTINATION', 'Job URL port is not allowed.');
  }
}

async function getPublicAddress(url: URL, resolveHost: ResolveHost): Promise<string> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  let addresses: string[];

  try {
    addresses = isIP(hostname) ? [hostname] : await resolveHost(hostname);
  } catch {
    throw new JobFetchError('FORBIDDEN_JOB_DESTINATION', 'Job URL destination could not be resolved safely.');
  }

  if (addresses.length === 0 || addresses.some((address) => !isPublicAddress(address))) {
    throw new JobFetchError('FORBIDDEN_JOB_DESTINATION', 'Job URL destination is not public.');
  }

  return addresses[0]!;
}

const requestPinnedAddress: SafeRequest = async ({ url, resolvedAddress, maxBytes }) => {
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const family = ipaddr.parse(resolvedAddress).kind() === 'ipv4' ? 4 : 6;
  const dispatcher = new Agent({
    connect: {
      lookup: (requestedHostname, options, callback) => {
        if (requestedHostname.toLowerCase() !== hostname) {
          callback(Object.assign(new Error('Unexpected DNS lookup.'), { code: 'ENOTFOUND' }), '', 0);
          return;
        }
        if (options && typeof options === 'object' && 'all' in options && options.all) {
          callback(null, [{ address: resolvedAddress, family }]);
          return;
        }
        callback(null, resolvedAddress, family);
      },
    },
  });

  try {
    const response = await undiciRequest(url, {
      dispatcher,
      headersTimeout: REQUEST_TIMEOUT_MS,
      bodyTimeout: REQUEST_TIMEOUT_MS,
      headers: { accept: 'text/html,application/xhtml+xml' },
    });
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    for await (const chunk of response.body) {
      const buffer = Buffer.from(chunk);
      totalBytes += buffer.byteLength;
      if (totalBytes > maxBytes) {
        response.body.destroy();
        throw new JobFetchError('JOB_PAGE_TOO_LARGE', 'Job page exceeds the 2 MiB limit.');
      }
      chunks.push(buffer);
    }

    const contentType = response.headers['content-type'];
    const location = response.headers.location;
    return {
      status: response.statusCode,
      contentType: typeof contentType === 'string' ? contentType : null,
      location: typeof location === 'string' ? location : null,
      body: new Uint8Array(Buffer.concat(chunks)),
    };
  } finally {
    await dispatcher.close();
  }
};

function canonicalize(url: URL): string {
  const canonicalUrl = new URL(url);
  canonicalUrl.search = '';
  canonicalUrl.hash = '';
  return canonicalUrl.toString();
}

export async function fetchJobDescription(input: {
  url: string;
  resolveHost?: ResolveHost;
  requestImpl?: SafeRequest;
}): Promise<{ canonicalUrl: string; title: string | null; text: string }> {
  let currentUrl: URL;
  try {
    currentUrl = new URL(input.url);
  } catch {
    throw new JobFetchError('INVALID_JOB_URL', 'Job URL is invalid.');
  }

  const resolveHost = input.resolveHost ?? resolveHostByDns;
  const requestImpl = input.requestImpl ?? requestPinnedAddress;
  let redirectCount = 0;

  while (true) {
    validateUrl(currentUrl);
    const resolvedAddress = await getPublicAddress(currentUrl, resolveHost);
    let response: Awaited<ReturnType<SafeRequest>>;
    try {
      response = await requestImpl({ url: currentUrl, resolvedAddress, maxBytes: MAX_HTML_BYTES });
    } catch (error) {
      if (error instanceof JobFetchError) throw error;
      throw new JobFetchError('JOB_FETCH_FAILED', 'Job page could not be fetched.');
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.location) {
        throw new JobFetchError('JOB_FETCH_FAILED', 'Job page redirect is invalid.');
      }
      if (redirectCount >= MAX_REDIRECTS) {
        throw new JobFetchError('TOO_MANY_REDIRECTS', 'Job page exceeded the redirect limit.');
      }
      try {
        currentUrl = new URL(response.location, currentUrl);
      } catch {
        throw new JobFetchError('JOB_FETCH_FAILED', 'Job page redirect is invalid.');
      }
      redirectCount += 1;
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      throw new JobFetchError('JOB_FETCH_FAILED', 'Job page returned an unsuccessful status.');
    }
    if (response.body.byteLength > MAX_HTML_BYTES) {
      throw new JobFetchError('JOB_PAGE_TOO_LARGE', 'Job page exceeds the 2 MiB limit.');
    }
    if (!response.contentType?.toLowerCase().includes('text/html') && !response.contentType?.toLowerCase().includes('application/xhtml+xml')) {
      throw new JobFetchError('UNSUPPORTED_JOB_CONTENT', 'Job page must be HTML.');
    }

    const $ = load(new TextDecoder().decode(response.body));
    const title = $('title').first().text().replace(/\s+/g, ' ').trim() || null;
    $('script, style, noscript, template').remove();
    $('body').find('article, div, footer, h1, h2, h3, h4, h5, h6, header, li, p, section').each((_, element) => {
      $(element).prepend(' ').append(' ');
    });
    const text = $('body').text().replace(/\s+/g, ' ').trim();
    if (!text) throw new JobFetchError('EMPTY_JOB_DESCRIPTION', 'Job page contains no readable text.');

    return { canonicalUrl: canonicalize(currentUrl), title, text };
  }
}
