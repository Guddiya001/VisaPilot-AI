'use client';

import { useEffect, useState } from 'react';
import { TrendingUp, BarChart3, PieChart, LineChart, Loader2 } from 'lucide-react';
import { loadLiveTelemetry, type LiveTelemetryData } from '@/lib/dashboardMetrics';

export default function AnalyticsPage() {
  const [data, setData] = useState<LiveTelemetryData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    loadLiveTelemetry()
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const ov = data?.overview;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Analytics</h1>
          <p className="text-gray-500 mt-1">
            Live metrics calculated from your tracked applications, resumes, and pipeline outcomes
          </p>
        </div>
        {data && (
          <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
            Source: {data.source === 'database' ? 'PostgreSQL Telemetry' : data.source === 'merged' ? 'DB + Local Tracker' : 'Local Tracker'}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500 py-8">
          <Loader2 className="w-4 h-4 animate-spin text-primary-600" />
          Computing pipeline analytics...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: 'Total Applications',
                value: String(ov?.totalApplications ?? 0),
                icon: BarChart3,
                color: 'bg-blue-500',
              },
              {
                label: 'Interview Rate',
                value: `${ov?.interviewRate ?? 0}%`,
                icon: PieChart,
                color: 'bg-purple-500',
              },
              {
                label: 'Response Rate',
                value: `${ov?.responseRate ?? 0}%`,
                icon: LineChart,
                color: 'bg-amber-500',
              },
              {
                label: 'Offer Rate',
                value: `${ov?.offerRate ?? 0}%`,
                icon: TrendingUp,
                color: 'bg-emerald-500',
              },
            ].map((item) => (
              <div key={item.label} className="bg-white rounded-xl p-5 border border-gray-100">
                <div className={`w-10 h-10 ${item.color} rounded-lg flex items-center justify-center mb-3`}>
                  <item.icon className="w-5 h-5 text-white" />
                </div>
                <div className="text-2xl font-bold text-gray-900">{item.value}</div>
                <div className="text-sm text-gray-500">{item.label}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-gray-100 p-6">
              <h3 className="font-semibold text-gray-900 mb-4">Application Pipeline Status</h3>
              {data && data.statusBreakdown.length > 0 && (ov?.totalApplications || 0) > 0 ? (
                <div className="space-y-3">
                  {data.statusBreakdown.map((item) => (
                    <div key={item.label}>
                      <div className="flex justify-between text-sm mb-1">
                        <span className="text-gray-700">{item.label}</span>
                        <span className="text-gray-500">
                          {item.count} ({item.pct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div className={`h-full ${item.color} rounded-full`} style={{ width: `${item.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-400">Track applications to view live pipeline stage breakdown.</p>
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-100 p-6">
              <h3 className="font-semibold text-gray-900 mb-4">Top Target Locations</h3>
              {data && data.topLocations.length > 0 ? (
                <div className="space-y-3">
                  {data.topLocations.map((loc) => (
                    <div key={loc.location} className="flex items-center justify-between">
                      <span className="text-sm text-gray-700">{loc.location}</span>
                      <span className="text-sm font-semibold text-gray-900">{loc.count}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-400">Location distribution populates automatically as applications are tracked.</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
