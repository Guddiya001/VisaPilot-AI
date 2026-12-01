'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  TrendingUp,
  Globe,
  Shield,
  ArrowRight,
  CheckCircle,
  Loader2,
  ExternalLink,
  FileText,
} from 'lucide-react';
import { loadLiveTelemetry, type LiveTelemetryData } from '@/lib/dashboardMetrics';

export default function DashboardPage() {
  const [telemetry, setTelemetry] = useState<LiveTelemetryData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    loadLiveTelemetry()
      .then((data) => {
        if (active) setTelemetry(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const ov = telemetry?.overview;

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
          <p className="text-gray-500 mt-1">
            Live overview of indexed jobs, visa sponsors, ATS readiness, and tracked applications
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/resume-builder"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary-600 text-white hover:bg-primary-700"
          >
            <FileText className="w-3.5 h-3.5" /> Resume Builder
          </Link>
          <Link
            href="/applications"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
          >
            Tracker <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500 py-8">
          <Loader2 className="w-4 h-4 animate-spin text-primary-600" />
          Loading live metrics...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              {
                label: 'Active Jobs Indexed',
                value: String(ov?.jobsFound ?? 0),
                icon: Briefcase,
                badge: 'Live DB',
                color: 'bg-blue-50 text-blue-600',
              },
              {
                label: 'Visa Sponsor Roles',
                value: String(ov?.visaSponsors ?? 0),
                icon: Globe,
                badge:
                  ov && ov.jobsFound > 0
                    ? `${Math.round((ov.visaSponsors / ov.jobsFound) * 100)}%`
                    : '—',
                color: 'bg-emerald-50 text-emerald-600',
              },
              {
                label: 'Avg ATS Score',
                value: ov && ov.avgAtsScore > 0 ? `${ov.avgAtsScore}%` : '—',
                icon: Shield,
                badge: ov && ov.avgAtsScore > 0 ? 'Validated' : 'No Resumes',
                color: 'bg-purple-50 text-purple-600',
              },
              {
                label: 'Tracked Applications',
                value: String(ov?.totalApplications ?? 0),
                icon: TrendingUp,
                badge: `${ov?.activeApplications ?? 0} Active`,
                color: 'bg-amber-50 text-amber-600',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-white rounded-xl p-5 border border-gray-100 hover:shadow-md transition-shadow"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className={`p-2 ${stat.color} rounded-lg`}>
                    <stat.icon className="w-5 h-5" />
                  </div>
                  <span className="text-xs text-gray-500 font-medium">{stat.badge}</span>
                </div>
                <div className="text-2xl font-bold text-gray-900">{stat.value}</div>
                <div className="text-sm text-gray-500 mt-1">{stat.label}</div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-xl border border-gray-100 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Recent Tracked Activity</h2>
              <Link href="/applications" className="text-xs font-semibold text-primary-600 hover:underline">
                View All →
              </Link>
            </div>
            {telemetry && telemetry.recentActivity.length > 0 ? (
              <div className="space-y-3">
                {telemetry.recentActivity.map((activity) => (
                  <div key={activity.id} className="flex items-center gap-3 text-sm py-1.5 border-b border-gray-50 last:border-0">
                    <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                    <span className="text-gray-700 flex-1">{activity.action}</span>
                    {activity.sharePath && (
                      <Link
                        href={activity.sharePath}
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                      >
                        Share View <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                    <span className="text-xs text-gray-400 whitespace-nowrap">{activity.timestamp}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-500">
                No tracked applications yet. Search for a job or tailor a resume from a JD to track it here.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
