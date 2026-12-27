import type { Mock } from 'vitest';
/**
 * Tests for ApiService.
 * All network calls are intercepted with vi.spyOn(global, 'fetch').
 * AuthService is mocked so tokens are provided without hitting localStorage.
 */

import { apiService } from '../../services/api';
import * as authModule from '../../services/auth';

// ── mock AuthService ──────────────────────────────────────────────────────────

vi.mock('../../services/auth', () => ({
  AuthService: {
    ensureValidToken: vi.fn().mockResolvedValue('mock-token'),
    refreshToken: vi.fn().mockResolvedValue(null),
  },
}));

// ── fetch helpers ─────────────────────────────────────────────────────────────

const mockFetch = (body: unknown, status = 200) => {
  const bodyText = typeof body === 'string' ? body : JSON.stringify(body);
  vi.spyOn(global, 'fetch').mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    text: async () => bodyText,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    blob: async () => new Blob([bodyText]),
  } as unknown as Response);
};

const mockFetchError = (message: string) => {
  vi.spyOn(global, 'fetch').mockRejectedValueOnce(new Error(message));
};

// ── authenticatedRequest ──────────────────────────────────────────────────────

describe('ApiService – authenticatedRequest', () => {
  const { AuthService } = (authModule as unknown) as {
    AuthService: { ensureValidToken: Mock; refreshToken: Mock };
  };

  beforeEach(() => {
    AuthService.ensureValidToken.mockResolvedValue('mock-token');
  });
  afterEach(() => vi.restoreAllMocks());

  it('returns parsed JSON on 200', async () => {
    mockFetch({ data: [1, 2, 3] });
    const result = await (apiService as any).authenticatedRequest('/items');
    expect(result).toEqual({ data: [1, 2, 3] });
  });

  it('returns null for 204 No Content', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 204,
      text: async () => '',
      json: async () => null,
    } as unknown as Response);
    const result = await (apiService as any).authenticatedRequest('/empty', { method: 'DELETE' });
    expect(result).toBeNull();
  });

  it('throws when no token is available', async () => {
    AuthService.ensureValidToken.mockResolvedValueOnce(null);
    await expect((apiService as any).authenticatedRequest('/secure')).rejects.toThrow(
      'No valid authentication token available',
    );
  });

  it('throws on 4xx error response', async () => {
    mockFetch({ message: 'Forbidden' }, 403);
    await expect((apiService as any).authenticatedRequest('/forbidden')).rejects.toMatchObject({
      status: 403,
      response: {
        status: 403,
        data: { message: 'Forbidden' },
      },
    });
  });

  it('retries with refreshed token on 401', async () => {
    // First call → 401; refresh produces a new token; second call → 200
    vi.spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: false, status: 401, statusText: 'Unauthorized',
        text: async () => '{"message":"Unauthorized"}',
        json: async () => ({ message: 'Unauthorized' }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true, status: 200, statusText: 'OK',
        text: async () => '{"data":"retried"}',
        json: async () => ({ data: 'retried' }),
      } as unknown as Response);

    AuthService.ensureValidToken
      .mockResolvedValueOnce('old-token')
      .mockResolvedValueOnce('new-token');

    const result = await (apiService as any).authenticatedRequest('/retry');
    expect(result).toEqual({ data: 'retried' });
  });
});

// ── uploadFile ────────────────────────────────────────────────────────────────

describe('ApiService – uploadFile', () => {
  const { AuthService } = (authModule as unknown) as {
    AuthService: { ensureValidToken: Mock };
  };

  beforeEach(() => {
    AuthService.ensureValidToken.mockResolvedValue('mock-token');
  });
  afterEach(() => vi.restoreAllMocks());

  it('throws when no token is available', async () => {
    AuthService.ensureValidToken.mockResolvedValueOnce(null);
    const file = new File(['content'], 'test.ecore', { type: 'text/xml' });
    await expect(apiService.uploadFile(file, 'ECORE')).rejects.toThrow(
      'No valid authentication token available',
    );
  });

  it('returns result on successful upload', async () => {
    mockFetch({ data: 'file-id-42', message: 'Uploaded' });
    const file = new File(['<xml/>'], 'model.ecore', { type: 'text/xml' });
    const result = await apiService.uploadFile(file, 'ECORE');
    expect(result).toEqual({ data: 'file-id-42', message: 'Uploaded' });
  });

  it('throws on upload failure', async () => {
    mockFetch({ message: 'File too large' }, 413);
    const file = new File(['<xml/>'], 'model.ecore', { type: 'text/xml' });
    await expect(apiService.uploadFile(file, 'ECORE')).rejects.toThrow();
  });
});

// ── createMetaModel ───────────────────────────────────────────────────────────

describe('ApiService – createMetaModel', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  it('sends POST with correct body and returns response', async () => {
    const payload = { data: { id: 1 }, message: 'Created' };
    mockFetch(payload);

    const result = await apiService.createMetaModel({
      name: 'TestModel',
      description: 'A test',
      domain: 'Testing',
      keyword: ['test'],
      ecoreFileId: 10,
    });

    expect(result).toEqual(payload);
    const [, options] = (global.fetch as Mock).mock.calls[0];
    const body = JSON.parse(options.body);
    expect(body.name).toBe('TestModel');
    expect(body).not.toHaveProperty('applyGenModelFixes');
    expect(body).not.toHaveProperty('genModelFileId');
  });
});

// ── findMetaModels ────────────────────────────────────────────────────────────

describe('ApiService – findMetaModels', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  it('calls the correct endpoint with POST and returns data array', async () => {
    const payload = { data: [{ id: 1, name: 'M1' }], message: 'OK' };
    mockFetch(payload);

    const result = await apiService.findMetaModels({ pageNumber: 0, pageSize: 20 });
    expect(result.data).toHaveLength(1);
    expect(result.data[0].name).toBe('M1');
  });

  it('passes filters as POST body without pagination fields', async () => {
    mockFetch({ data: [], message: 'OK' });
    await apiService.findMetaModels({ name: 'eco', pageNumber: 0, pageSize: 10 });

    const [url, options] = (global.fetch as Mock).mock.calls[0];
    expect(url).toContain('pageNumber=0');
    expect(url).toContain('pageSize=10');
    expect(JSON.parse(options.body)).toEqual({ name: 'eco' });
  });

  it('normalizes paginated content arrays in the response body', async () => {
    mockFetch({ data: { content: [{ id: 3, name: 'Paged' }] }, message: 'OK' });
    const result = await apiService.findMetaModels({});
    expect(result.data).toEqual([{ id: 3, name: 'Paged' }]);
  });
});

// ── deleteFile ────────────────────────────────────────────────────────────────

describe('ApiService – deleteFile', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  it('resolves on 204', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, status: 204,
      text: async () => '',
      json: async () => null,
    } as unknown as Response);

    await expect(apiService.deleteFile(5)).resolves.toBeNull();
  });

  it('throws on error response', async () => {
    mockFetch({ message: 'Not found' }, 404);
    await expect(apiService.deleteFile(999)).rejects.toThrow();
  });
});

// ── downloadVsumProject ───────────────────────────────────────────────────────

describe('ApiService – downloadVsumProject', () => {
  const { AuthService } = (authModule as unknown) as {
    AuthService: { ensureValidToken: Mock; refreshToken: Mock };
  };

  const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]);

  const mockZipFetch = (status = 200) => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/zip' : null,
      },
      text: async () => '',
      blob: async () => new Blob([zipBytes], { type: 'application/zip' }),
    } as unknown as Response);
  };

  beforeEach(() => {
    AuthService.ensureValidToken.mockResolvedValue('mock-token');
  });
  afterEach(() => vi.restoreAllMocks());

  it('requests the project endpoint', async () => {
    mockZipFetch();
    await apiService.downloadVsumProject(42);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/project$/),
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('returns a ZIP blob on success', async () => {
    mockZipFetch();
    const blob = await apiService.downloadVsumProject(42);
    expect(blob.size).toBeGreaterThan(0);
    const header = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    expect(header[0]).toBe(0x50);
    expect(header[1]).toBe(0x4b);
  });

  it('throws when the response body is JSON instead of a ZIP', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/json' : null,
      },
      text: async () => '{"message":"Build failed"}',
      blob: async () => new Blob(['{"message":"Build failed"}'], { type: 'application/json' }),
    } as unknown as Response);

    await expect(apiService.downloadVsumProject(42)).rejects.toThrow('Build failed');
  });

  it('throws on non-ok status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Error',
      headers: { get: () => null },
      text: async () => '{"message":"Server error"}',
      blob: async () => new Blob([]),
    } as unknown as Response);

    await expect(apiService.downloadVsumProject(42)).rejects.toThrow('Server error');
  });
});

// ── downloadVsumJar ───────────────────────────────────────────────────────────

describe('ApiService – downloadVsumJar', () => {
  const { AuthService } = (authModule as unknown) as {
    AuthService: { ensureValidToken: Mock; refreshToken: Mock };
  };

  beforeEach(() => {
    AuthService.ensureValidToken.mockResolvedValue('mock-token');
  });
  afterEach(() => vi.restoreAllMocks());

  it('requests the build artifact and returns the jar', async () => {
    const jarBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]);
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/octet-stream' : null,
      },
      text: async () => '',
      blob: async () => new Blob([jarBytes], { type: 'application/octet-stream' }),
    } as unknown as Response);

    const blob = await apiService.downloadVsumJar(42, 7);

    expect(blob.size).toBe(jarBytes.length);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/builds\/7\/artifact$/),
      expect.objectContaining({ method: 'GET' }),
    );
  });
});

// ── structured build problems ─────────────────────────────────────────────────

describe('ApiService – structured build problems', () => {
  const { AuthService } = (authModule as unknown) as {
    AuthService: { ensureValidToken: Mock; refreshToken: Mock };
  };

  const problem = {
    source: 'REACTIONS',
    file: 'my.reactions',
    fileId: 7,
    line: 51,
    column: 30,
    message: 'Couldn\'t resolve reference to EClass \'Foo\'.',
  };

  beforeEach(() => {
    AuthService.ensureValidToken.mockResolvedValue('mock-token');
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps errorCode and problems of a failed JAR export on response.data', async () => {
    const body = {
      message: 'The uploaded reactions do not match the uploaded metamodels',
      errorCode: 'VSUM_REACTIONS_ERROR',
      problems: [problem],
    };
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 422,
      statusText: 'Error',
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify(body),
      blob: async () => new Blob([]),
    } as unknown as Response);

    const error = await apiService.downloadVsumJar(42, 7).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(body.message);
    expect((error as any).response.data).toMatchObject({
      errorCode: 'VSUM_REACTIONS_ERROR',
      problems: [problem],
    });
  });

  it('starts an asynchronous build', async () => {
    mockFetch({ data: { id: 3, vsumId: 42, status: 'QUEUED' }, message: 'started' }, 202);

    const result = await apiService.requestVsumBuild(42);

    expect(result.data.status).toBe('QUEUED');
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/builds$/),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('forces a new asynchronous build on request', async () => {
    mockFetch({ data: { id: 4, vsumId: 42, status: 'QUEUED' }, message: 'started' }, 202);

    await apiService.requestVsumBuild(42, true);

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/builds\?force=true$/),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('returns errorCode and problems of a failed asynchronous build', async () => {
    mockFetch({
      data: {
        id: 3,
        vsumId: 42,
        status: 'FAILED',
        errorMessage: 'The uploads do not compile',
        errorCode: 'VSUM_BUILD_FAILED',
        problems: [problem],
      },
      message: null,
    });

    const result = await apiService.getVsumBuild(42, 3);

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/builds\/3$/),
      expect.any(Object),
    );
    expect(result.data.errorCode).toBe('VSUM_BUILD_FAILED');
    expect(result.data.problems).toEqual([problem]);
  });

  it('publishes the working copy and returns the build to follow', async () => {
    mockFetch({ data: { id: 8, vsumId: 42, status: 'QUEUED' }, message: 'started' }, 202);

    const result = await apiService.publishVsum(42);

    expect(result.data.id).toBe(8);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/publish$/),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('reads the latest published version', async () => {
    const version = { number: 4, buildId: 9, createdBy: 'a@b.c', createdAt: '2026-11-05T10:00:00Z' };
    mockFetch({ data: version, message: null });

    await expect(apiService.getLatestVsumVersion(42)).resolves.toEqual(version);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/versions\/latest$/),
      expect.any(Object),
    );
  });

  it('treats a 404 as "not published yet"', async () => {
    mockFetch({ message: 'No version' }, 404);

    await expect(apiService.getLatestVsumVersion(42)).resolves.toBeNull();
  });

  it('treats a version without number or build as "not published yet"', async () => {
    mockFetch({ data: { buildId: 9 }, message: null });
    await expect(apiService.getLatestVsumVersion(42)).resolves.toBeNull();

    mockFetch({ data: { number: 1 }, message: null });
    await expect(apiService.getLatestVsumVersion(42)).resolves.toBeNull();
  });

  it('passes on other errors of the latest-version request', async () => {
    mockFetch({ message: 'Server error' }, 500);

    await expect(apiService.getLatestVsumVersion(42)).rejects.toThrow();
  });

  it('reads what the latest published version looks like on the canvas', async () => {
    const content = {
      number: 2,
      createdBy: 'a@b.c',
      createdAt: '2026-11-23T20:00:00Z',
      project: { id: 42, name: 'p', metaModels: [], layout: { metaModels: {} } },
      ruleSets: [],
    };
    mockFetch({ data: content, message: null });

    await expect(apiService.getLatestVsumVersionContent(42)).resolves.toEqual(content);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/vsums\/42\/versions\/latest\/content$/),
      expect.any(Object),
    );
  });

  it('treats a 404 of the version content as "nothing to show"', async () => {
    mockFetch({ message: 'Vsum version' }, 404);

    await expect(apiService.getLatestVsumVersionContent(42)).resolves.toBeNull();
  });

  it('passes on other errors of the version content request', async () => {
    mockFetch({ message: 'Server error' }, 500);

    await expect(apiService.getLatestVsumVersionContent(42)).rejects.toThrow();
  });
});

// ── downloadVsumBundle ────────────────────────────────────────────────────────

describe('ApiService – downloadVsumBundle', () => {
  const { AuthService } = (authModule as unknown) as {
    AuthService: { ensureValidToken: Mock; refreshToken: Mock };
  };

  const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]);

  const mockZipFetch = (status = 200) => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/zip' : null,
      },
      text: async () => '',
      blob: async () => new Blob([zipBytes], { type: 'application/zip' }),
    } as unknown as Response);
  };

  beforeEach(() => {
    AuthService.ensureValidToken.mockResolvedValue('mock-token');
  });
  afterEach(() => vi.restoreAllMocks());

  it('requests the builds/{id}/bundle endpoint and returns a ZIP blob on success', async () => {
    mockZipFetch();
    const blob = await apiService.downloadVsumBundle(42, 7);

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/vsums/42/builds/7/bundle'),
      expect.any(Object),
    );
    expect(blob.size).toBeGreaterThan(0);
    const header = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    expect(header[0]).toBe(0x50);
    expect(header[1]).toBe(0x4b);
  });

  it('throws when the response body is JSON instead of a ZIP', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/json' : null,
      },
      text: async () => '{"message":"Bundle failed"}',
      blob: async () => new Blob(['{"message":"Bundle failed"}'], { type: 'application/json' }),
    } as unknown as Response);

    await expect(apiService.downloadVsumBundle(42, 7)).rejects.toThrow('Bundle failed');
  });

  it('throws on non-ok status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Error',
      headers: { get: () => null },
      text: async () => '{"message":"Server error"}',
      blob: async () => new Blob([]),
    } as unknown as Response);

    await expect(apiService.downloadVsumBundle(42, 7)).rejects.toThrow('Server error');
  });
});

// ── deleteVsumPermanently ─────────────────────────────────────────────────────

describe('ApiService – deleteVsumPermanently', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  it('calls DELETE /api/v1/vsums/{id}/permanent', async () => {
    mockFetch({ message: 'Vsum permanently deleted' });
    const fetchSpy = vi.spyOn(global, 'fetch');

    await apiService.deleteVsumPermanently(42);

    const [url, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/v1/vsums/42/permanent');
    expect(options.method).toBe('DELETE');
  });

  it('rejects with the backend error message on failure', async () => {
    mockFetch({ message: 'Vsum id not found' }, 404);
    await expect(apiService.deleteVsumPermanently(99)).rejects.toThrow('Vsum id not found');
  });
});

// ── updateUserName ────────────────────────────────────────────────────────────

describe('ApiService – updateUserName', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  it('calls PUT /api/v1/users/{id} with firstName and lastName in body', async () => {
    mockFetch({ message: 'User updated successfully' });
    const fetchSpy = vi.spyOn(global, 'fetch');

    await apiService.updateUserName('42', 'Max', 'Oesterle');

    const [url, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/v1/users/42');
    expect(options.method).toBe('PUT');
    expect(JSON.parse(options.body as string)).toEqual({ firstName: 'Max', lastName: 'Oesterle' });
  });

  it('returns the server response on success', async () => {
    mockFetch({ message: 'User updated successfully' });
    const result = await apiService.updateUserName('42', 'Max', 'Oesterle');
    expect(result).toMatchObject({ message: expect.any(String) });
  });

  it('throws on non-2xx response', async () => {
    mockFetch({ message: 'Not found' }, 404);
    await expect(apiService.updateUserName('99', 'A', 'B')).rejects.toThrow();
  });
});

describe('ApiService – updateNeoJoinFile', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  it('POSTs the query to update-neojoin', async () => {
    mockFetch({ data: 'ok', message: 'updated' });
    const file = new File(['export Brake to "u"\n'], 'Brake.nj', { type: 'text/plain' });

    const result = await apiService.updateNeoJoinFile(12, file);

    expect(result).toEqual({ data: 'ok', message: 'updated' });
    const [url, options] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/upload/12/update-neojoin');
    expect(options.method).toBe('POST');
    expect(options.body).toBeInstanceOf(FormData);
  });
});

describe('ApiService – getLowCodeReactionsMetadata', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  it('GETs /api/lowcode-metadata', async () => {
    const payload = {
      data: {
        reactionMetadataMap: {
          create_corresponding_root_on_insert_root: {
            name: 'Create Corresponding Root',
            hide: false,
            fields: [],
          },
        },
      },
      message: 'ok',
    };
    mockFetch(payload);

    const result = await apiService.getLowCodeReactionsMetadata();
    expect(result).toEqual(payload);
    const [url, options] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/lowcode-metadata');
    expect(options.method ?? 'GET').toBe('GET');
  });
});

describe('ApiService – change scenarios', () => {
  const { AuthService } = (authModule as unknown) as { AuthService: { ensureValidToken: Mock } };
  beforeEach(() => { AuthService.ensureValidToken.mockResolvedValue('mock-token'); });
  afterEach(() => vi.restoreAllMocks());

  const step = { metamodel: 'http://persons', eClass: 'http://persons#Person', feature: null, kind: 'CREATED' as const };
  const scenario = { id: 3, vsumId: 7, name: 'Register', steps: [step], createdAt: 't', updatedAt: 't' };

  const lastCall = () => {
    const calls = (global.fetch as Mock).mock.calls;
    return calls.at(-1) as [string, RequestInit];
  };

  it('GETs the scenarios of a VSUM, not wrapped in data', async () => {
    mockFetch([scenario]);
    vi.spyOn(global, 'fetch');
    await expect(apiService.getScenarios(7)).resolves.toEqual([scenario]);
    const [url, options] = lastCall();
    expect(url).toContain('/api/v1/vsums/7/scenarios');
    expect(options.method ?? 'GET').toBe('GET');
  });

  it('POSTs a new scenario with name and steps', async () => {
    mockFetch(scenario, 201);
    vi.spyOn(global, 'fetch');
    await expect(apiService.createScenario(7, { name: 'Register', steps: [step] })).resolves.toEqual(scenario);
    const [url, options] = lastCall();
    expect(url).toMatch(/\/api\/v1\/vsums\/7\/scenarios$/);
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body as string)).toEqual({ name: 'Register', steps: [step] });
  });

  it('PUTs the name and all steps of a scenario', async () => {
    mockFetch(scenario);
    vi.spyOn(global, 'fetch');
    await apiService.updateScenario(7, 3, { name: 'Renamed', steps: [] });
    const [url, options] = lastCall();
    expect(url).toContain('/api/v1/vsums/7/scenarios/3');
    expect(options.method).toBe('PUT');
    expect(JSON.parse(options.body as string)).toEqual({ name: 'Renamed', steps: [] });
  });

  it('DELETEs a scenario', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: true, status: 204, text: async () => '' } as unknown as Response);
    await apiService.deleteScenario(7, 3);
    const [url, options] = lastCall();
    expect(url).toContain('/api/v1/vsums/7/scenarios/3');
    expect(options.method).toBe('DELETE');
  });

  it('rejects with the backend message when saving fails', async () => {
    mockFetch({ message: 'name: must not be blank' }, 400);
    await expect(apiService.updateScenario(7, 3, { name: ' ', steps: [] })).rejects.toThrow('name: must not be blank');
  });
});
