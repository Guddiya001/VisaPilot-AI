import { NextResponse } from 'next/server';
import { VisaSearchQuerySchema } from '@visapilot/shared';
import { searchVisaAndIndiaRemoteJobs } from '@/lib/jobs/visaJobFinder';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const parsed = VisaSearchQuerySchema.safeParse({
      query: searchParams.get('query') ?? '',
      country: searchParams.get('country') ?? '',
      eligibility: searchParams.get('eligibility') ?? 'all_eligible',
      includeUnspecified: searchParams.get('includeUnspecified') ?? false,
      limit: searchParams.get('limit') ?? 40,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid search query parameters', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const result = await searchVisaAndIndiaRemoteJobs(parsed.data);
    return NextResponse.json({
      success: true,
      data: result.jobs,
      counts: result.counts,
      queriesExecuted: result.queriesExecuted,
      meta: {
        total: result.jobs.length,
        sources: result.sourcesQueried,
        country: parsed.data.country || 'All',
        eligibility: parsed.data.eligibility,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Visa job search failed' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = VisaSearchQuerySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid search request body', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const result = await searchVisaAndIndiaRemoteJobs(parsed.data);
    return NextResponse.json({
      success: true,
      data: result.jobs,
      counts: result.counts,
      queriesExecuted: result.queriesExecuted,
      meta: {
        total: result.jobs.length,
        sources: result.sourcesQueried,
        country: parsed.data.country || 'All',
        eligibility: parsed.data.eligibility,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Visa job search failed' },
      { status: 500 },
    );
  }
}
