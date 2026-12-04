import { NextResponse } from 'next/server';
import { handleDirectCrawlRequest } from '@/lib/jobs/directCareerCrawler';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { status, body: payload } = await handleDirectCrawlRequest(body);
    return NextResponse.json(payload, { status });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Direct career crawl failed.',
      },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const orgsRaw = searchParams.get('orgs') || '';
    const countriesRaw = searchParams.get('countries') || '';
    const parsedInput = {
      mode: (searchParams.get('mode') || 'orgs') as 'orgs' | 'country',
      orgs: orgsRaw
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      country: searchParams.get('country') || '',
      countries: countriesRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      keywords: searchParams.get('keywords') || '',
      remoteOnly: searchParams.get('remoteOnly') === 'true',
      limit: searchParams.get('limit') || '60',
    };

    const { status, body: payload } = await handleDirectCrawlRequest(parsedInput);
    return NextResponse.json(payload, { status });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Direct career crawl failed.',
      },
      { status: 500 },
    );
  }
}
