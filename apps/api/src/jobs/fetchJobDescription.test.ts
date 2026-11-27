import { describe, expect, it, vi } from 'vitest';
import { fetchJobDescription } from './fetchJobDescription.js';

const publicAddress = '93.184.216.34';
const htmlResponse = (html: string) => ({
  status: 200,
  contentType: 'text/html; charset=utf-8',
  location: null,
  body: new TextEncoder().encode(html),
});

describe('fetchJobDescription', () => {
  it('extracts visible job text and strips query and fragment from the canonical URL', async () => {
    const requestImpl = vi.fn(async () => htmlResponse(
      '<html><head><title>Senior Engineer</title></head><body><h1>Role</h1><p>Build reliable APIs</p><script>secret()</script><style>.hidden{}</style></body></html>',
    ));

    const result = await fetchJobDescription({
      url: 'https://jobs.example/roles/1?token=secret#details',
      resolveHost: async () => [publicAddress],
      requestImpl,
    });

    expect(result).toEqual({
      canonicalUrl: 'https://jobs.example/roles/1',
      title: 'Senior Engineer',
      text: 'Role Build reliable APIs',
    });
    expect(requestImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects non-HTTP schemes without making a request', async () => {
    const requestImpl = vi.fn();

    await expect(fetchJobDescription({
      url: 'file:///etc/passwd',
      resolveHost: async () => [publicAddress],
      requestImpl,
    })).rejects.toMatchObject({ code: 'INVALID_JOB_URL' });

    expect(requestImpl).not.toHaveBeenCalled();
  });

  it('blocks localhost and private IP literals before resolving or fetching', async () => {
    const resolveHost = vi.fn(async () => [publicAddress]);
    const requestImpl = vi.fn();

    await expect(fetchJobDescription({
      url: 'http://127.0.0.1/job?token=secret',
      resolveHost,
      requestImpl,
    })).rejects.toMatchObject({ code: 'FORBIDDEN_JOB_DESTINATION' });

    expect(resolveHost).not.toHaveBeenCalled();
    expect(requestImpl).not.toHaveBeenCalled();
  });

  it('blocks DNS results that resolve to private addresses before fetching', async () => {
    const requestImpl = vi.fn();

    await expect(fetchJobDescription({
      url: 'https://jobs.example/role',
      resolveHost: async () => ['10.0.0.8'],
      requestImpl,
    })).rejects.toMatchObject({ code: 'FORBIDDEN_JOB_DESTINATION' });

    expect(requestImpl).not.toHaveBeenCalled();
  });

  it('blocks redirects to internal destinations before the redirected request', async () => {
    const requestImpl = vi.fn(async () => ({
      status: 302,
      contentType: null,
      location: 'http://127.0.0.1/internal',
      body: new Uint8Array(),
    }));

    await expect(fetchJobDescription({
      url: 'https://jobs.example/role',
      resolveHost: async () => [publicAddress],
      requestImpl,
    })).rejects.toMatchObject({ code: 'FORBIDDEN_JOB_DESTINATION' });

    expect(requestImpl).toHaveBeenCalledTimes(1);
  });

  it('stops after three redirects', async () => {
    const requestImpl = vi.fn(async ({ url }: { url: URL }) => ({
      status: 302,
      contentType: null,
      location: `https://jobs.example/redirect-${Number(url.pathname.split('-').at(-1) ?? 0) + 1}`,
      body: new Uint8Array(),
    }));

    await expect(fetchJobDescription({
      url: 'https://jobs.example/redirect-0',
      resolveHost: async () => [publicAddress],
      requestImpl,
    })).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' });

    expect(requestImpl).toHaveBeenCalledTimes(4);
  });

  it('rejects non-HTML responses', async () => {
    await expect(fetchJobDescription({
      url: 'https://jobs.example/file',
      resolveHost: async () => [publicAddress],
      requestImpl: async () => ({ ...htmlResponse('not html'), contentType: 'application/pdf' }),
    })).rejects.toMatchObject({ code: 'UNSUPPORTED_JOB_CONTENT' });
  });

  it('rejects response bodies larger than 2 MiB', async () => {
    await expect(fetchJobDescription({
      url: 'https://jobs.example/large',
      resolveHost: async () => [publicAddress],
      requestImpl: async () => ({ ...htmlResponse(''), body: new Uint8Array(2 * 1024 * 1024 + 1) }),
    })).rejects.toMatchObject({ code: 'JOB_PAGE_TOO_LARGE' });
  });
});
