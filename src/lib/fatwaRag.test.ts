import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  askFatwaRag,
  FatwaError,
  fatwaQuery,
  groundedFatwaAnswer,
  sourceMeta,
} from './fatwaRag';
import type { FatwaSource } from './fatwaRag';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const GOOD_PAYLOAD = {
  answer: 'المعنى: بلغوا عني ولو آية واحدة.',
  sources: [
    {
      id: 'vol27_q01',
      question_number: 'س ١',
      question: 'ما مفهوم قول النبي ﷺ: «بلغوا عني ولو آية»؟',
      answer: 'المعنى: بلغوا عني ولو آية واحدة.',
      metadata: { section: 'أهمية الدعوة', book_pages: [12, 13] },
      source: {
        book_title: 'مجموع فتاوى العثيمين',
        volume: 27,
        volume_title: 'الدعوة',
      },
    },
    { junk: true },
    { question: '', answer: '' },
  ],
  searchMode: 'atlas_vector_search',
};

describe('fatwaRag client', () => {
  it('normalises the question and posts it to /api/ask', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(GOOD_PAYLOAD), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_FATWA_API_URL', 'https://fatwa.example/');

    const result = await askFatwaRag('  ما   حكم الدعوة؟  ');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://fatwa.example/api/ask');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      question: 'ما حكم الدعوة؟',
      limit: 6,
      scholar: 'general',
    });
    expect(result.query).toBe('ما حكم الدعوة؟');
    expect(result.answer).toBe('المعنى: بلغوا عني ولو آية واحدة.');
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].source?.volume).toBe(27);
    expect(result.sources[0].metadata?.book_pages).toEqual([12, 13]);
    expect(result.fetchedAt).toBeGreaterThan(0);
  });

  it('keeps questions within the server limit', () => {
    expect(fatwaQuery('أ'.repeat(1200))).toHaveLength(1000);
    expect(fatwaQuery('  سؤال  ')).toBe('سؤال');
  });

  it('forwards the chosen scholar to the service', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ answer: '…', sources: [] }), {
        status: 200,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_FATWA_API_URL', 'https://fatwa.example');

    await askFatwaRag('ما حكم التوسل؟', { scholar: 'ibn-taymiyyah' });

    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body)).scholar).toBe('ibn-taymiyyah');
  });

  it('refuses an empty question without calling the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(askFatwaRag('   ')).rejects.toMatchObject({
      code: 'query-too-short',
    } satisfies Partial<FatwaError>);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the local Vite proxy when no URL is configured', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ answer: '…', sources: [] }), {
        status: 200,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_FATWA_API_URL', '');

    await askFatwaRag('سؤال صحيح');
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe('/fatwa-api/api/ask');
  });

  it('maps server and network failures to typed codes', async () => {
    vi.stubEnv('VITE_FATWA_API_URL', 'https://fatwa.example');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('boom', { status: 500 })),
    );
    await expect(askFatwaRag('سؤال')).rejects.toMatchObject({
      code: 'server',
    } satisfies Partial<FatwaError>);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 404 })),
    );
    await expect(askFatwaRag('سؤال')).rejects.toMatchObject({
      code: 'bad-response',
    } satisfies Partial<FatwaError>);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    await expect(askFatwaRag('سؤال')).rejects.toMatchObject({
      code: 'bad-response',
    } satisfies Partial<FatwaError>);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('failed to fetch');
      }),
    );
    await expect(askFatwaRag('سؤال')).rejects.toMatchObject({
      code: 'network',
    } satisfies Partial<FatwaError>);
  });

  it('replaces any answer not copied verbatim from a source with لا أدري', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          answer: 'حكم مستنبط من عندي وليس في المرجع',
          sources: [GOOD_PAYLOAD.sources[0]],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_FATWA_API_URL', 'https://fatwa.example');

    const result = await askFatwaRag('ما حكم الدعوة؟');
    expect(result.answer).toBe('لا أدري');
    expect(result.sources).toEqual([]);
  });

  it('forces لا أدري with no sources when the server sends none', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ answer: 'إجابة بلا مصادر', sources: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_FATWA_API_URL', 'https://fatwa.example');

    const result = await askFatwaRag('ما حكم الدعوة؟');
    expect(result.answer).toBe('لا أدري');
    expect(result.sources).toEqual([]);
  });

  it('lets an abort pass through untouched', async () => {
    vi.stubEnv('VITE_FATWA_API_URL', 'https://fatwa.example');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      }),
    );
    await expect(askFatwaRag('سؤال')).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('fatwaRag display lines', () => {
  const source: FatwaSource = {
    id: 'vol27_q34',
    question_number: 'س ٣٤',
    question: 'عن الآداب التي ينبغي أن يكون عليها الدعاة.',
    answer: '…',
    metadata: { section: 'آداب الدعاة إلى الله عز وجل', book_pages: [88] },
    source: {
      book_title: 'مجموع فتاوى العثيمين',
      volume: 27,
      volume_title: 'الدعوة والأمر بالمعروف والنهي عن المنكر',
    },
  };

  it('describes a source with volume, section and pages', () => {
    expect(sourceMeta(source)).toBe(
      'المجلد ٢٧ · الدعوة والأمر بالمعروف والنهي عن المنكر · آداب الدعاة إلى الله عز وجل · ص ٨٨ · رقم السؤال س ٣٤',
    );
    expect(sourceMeta({ id: 'x', question: 'q', answer: 'a' })).toBe('');
  });

  it('accepts a verbatim excerpt and rejects a paraphrase', () => {
    const ref: FatwaSource = {
      id: 's1',
      question: 'السؤال',
      answer: 'بَابُ الرِّبَا يَحْرُمُ رِبَا الفَضْلِ فِي مَكِيلٍ.',
    };
    expect(groundedFatwaAnswer('يحرم ربا الفضل', [ref])).toEqual({
      answer: 'يحرم ربا الفضل',
      sources: [ref],
    });
    expect(groundedFatwaAnswer('يحرم ربا الفضل في المكيل والموزون', [ref])).toEqual({
      answer: 'لا أدري',
      sources: [],
    });
  });
});
