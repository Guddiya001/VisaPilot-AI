import { NextResponse } from 'next/server';
import { handleTailorResumeRequest } from '@/lib/resume/tailorRouteHandler';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const result = await handleTailorResumeRequest(body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Tailor resume request failed',
      },
      { status: 500 },
    );
  }
}
