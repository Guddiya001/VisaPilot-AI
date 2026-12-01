import type { Metadata } from 'next';
// Bundled local Inter weights for offline, Docker, and exact PDF/ATS metrics
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './globals.css';
import { Sidebar } from '@/components/Sidebar';
import { Header } from '@/components/Header';

const inter = { className: 'font-sans' };

export const metadata: Metadata = {
  title: 'VisaPilot AI - International Job Search Platform',
  description:
    'AI-powered platform to find international jobs with visa sponsorship, optimize your resume, and accelerate your career.',
  keywords: [
    'jobs abroad',
    'visa sponsorship',
    'international jobs',
    'AI resume',
    'job search',
    'relocation jobs',
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <div className="flex h-screen bg-gray-50">
          <Sidebar />
          <div className="flex-1 flex flex-col overflow-hidden">
            <Header />
            <main className="flex-1 overflow-y-auto p-6">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}

