'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Star, Trophy, Zap, ArrowRight, CheckCircle, Play, Upload, Lock, BookOpen, Loader2 } from 'lucide-react';
import Sidebar from '@/components/layout/Sidebar';
import RequireRole from '@/components/auth/RequireRole';
import { useAuth } from '@/lib/auth/AuthProvider';
import { STUDENT_DASHBOARD, BADGES } from '@/lib/data';
import { getClass } from '@/lib/classes';
import { ALL_LESSONS } from '@/lib/curricula';
import { isChristmasSeason } from '@/lib/christmas/games';
import type { LessonDetail } from '@/types';

/** Lessons the coach assigned to this student's class. */
function AssignedLessons({ classId }: { classId: string }) {
  const [lessons, setLessons] = useState<LessonDetail[] | null>(null);

  useEffect(() => {
    let on = true;
    getClass(classId)
      .then(cls => { if (on) setLessons((cls?.lessonIds ?? []).map(id => ALL_LESSONS[id]).filter(Boolean)); })
      .catch(() => { if (on) setLessons([]); });
    return () => { on = false; };
  }, [classId]);

  if (lessons === null) {
    return (
      <div className="bg-white rounded-3xl p-6 shadow-sm border-2 border-orange-100 flex justify-center">
        <Loader2 className="animate-spin text-orange-500" size={22} />
      </div>
    );
  }
  if (lessons.length === 0) return null;

  return (
    <div className="bg-white rounded-3xl p-6 shadow-sm border-2 border-orange-100">
      <h2 className="font-black text-gray-900 text-lg mb-4 flex items-center gap-2">
        <BookOpen className="text-orange-500" size={20} /> My Class Missions 🎒
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {lessons.map(l => (
          <Link key={l.id} href={`/lessons/${l.id}`}
            className="border-2 border-gray-100 rounded-2xl p-4 card-hover hover:border-orange-200 transition-all">
            <div className="text-xs font-bold mb-1" style={{ color: l.programColor }}>{l.programTitle}</div>
            <div className="font-bold text-gray-900 text-sm mb-2">{l.title}</div>
            <span className="inline-flex items-center gap-1 text-orange-600 text-xs font-bold">
              Start mission <Play size={11} fill="currentColor" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function MissionPoints({ points }: { points: number }) {
  return (
    <div className="flex items-center gap-2 px-4 py-2 rounded-full text-white font-bold text-sm shadow-lg"
      style={{ background: 'linear-gradient(135deg, #F97316, #DC2626)' }}>
      <Zap size={16} fill="currentColor" />
      {points.toLocaleString()} Mission Points
    </div>
  );
}

function ProgressRing({ percent }: { percent: number }) {
  const r = 45;
  const circ = 2 * Math.PI * r;
  const offset = circ - (percent / 100) * circ;
  return (
    <svg width="120" height="120" className="-rotate-90">
      <circle cx="60" cy="60" r={r} fill="none" stroke="#E5E7EB" strokeWidth="10" />
      <circle
        cx="60" cy="60" r={r} fill="none"
        stroke="#F97316" strokeWidth="10"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        strokeLinecap="round"
        className="transition-all duration-700"
      />
    </svg>
  );
}

export default function StudentDashboardPage() {
  return (
    <RequireRole allow={['student', 'admin']}>
      <StudentDashboard />
    </RequireRole>
  );
}

function StudentDashboard() {
  const { profile } = useAuth();
  const data = { ...STUDENT_DASHBOARD, studentName: profile?.full_name || STUDENT_DASHBOARD.studentName };

  return (
    <div className="flex min-h-screen" style={{ background: '#FFF7ED' }}>
      <Sidebar role="student" userName={data.studentName} userEmoji="⭐" />

      <main className="flex-1 ml-64">
        {/* Fun colorful header */}
        <header className="px-8 py-6" style={{ background: 'linear-gradient(135deg, #7C3AED 0%, #F97316 100%)' }}>
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-black text-white mb-1">
                Hey {data.studentName}! 👋
              </h1>
              <p className="text-white/75 font-medium">
                Ready for your next mission? Let&apos;s code something amazing! 🚀
              </p>
            </div>
            <MissionPoints points={data.missionPoints} />
          </div>
        </header>

        <div className="p-8 space-y-8 max-w-6xl">

          {/* Lessons assigned by the coach */}
          {profile?.classId && <AssignedLessons classId={profile.classId} />}

          {/* The Christmas games, only in the season: 1 December to 10 January */}
          {isChristmasSeason(new Date()) && (
            <Link href="/christmas"
              className="flex items-center gap-4 rounded-3xl p-5 shadow-sm border-2 border-red-100 bg-white card-hover hover:border-red-300 transition-all">
              <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shrink-0"
                style={{ background: 'linear-gradient(135deg, #15603A, #B91F3C)' }}>🎄</div>
              <div className="flex-1 min-w-0">
                <div className="font-black text-gray-900 text-lg">Christmas games</div>
                <div className="text-sm text-gray-500">Code the reindeer, catch the presents, play Jingle Bells: and many more games for the holidays.</div>
              </div>
              <span className="inline-flex items-center gap-1 text-red-700 text-sm font-bold shrink-0">
                Play <ArrowRight size={14} />
              </span>
            </Link>
          )}

          {/* The Arduino Lab: build a circuit, write the code, watch it run */}
          <Link href="/lab/arduino"
            className="flex items-center gap-4 rounded-3xl p-5 shadow-sm border-2 border-cyan-100 bg-white card-hover hover:border-cyan-300 transition-all">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shrink-0"
              style={{ background: 'linear-gradient(135deg, #00878F, #2563EB)' }}>🔌</div>
            <div className="flex-1 min-w-0">
              <div className="font-black text-gray-900 text-lg">Arduino Lab</div>
              <div className="text-sm text-gray-500">Wire up LEDs, sensors and motors on a virtual Arduino, write the code, and watch it run — then send it to a real board.</div>
            </div>
            <span className="inline-flex items-center gap-1 text-cyan-700 text-sm font-bold shrink-0">
              Open the lab <ArrowRight size={14} />
            </span>
          </Link>

          {/* Progress + Next Lesson */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Progress card */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border-2 border-purple-100 flex flex-col items-center justify-center text-center">
              <div className="relative">
                <ProgressRing percent={data.progress} />
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <div className="text-2xl font-black text-gray-900">{data.progress}%</div>
                  <div className="text-xs text-gray-400 font-medium">Done!</div>
                </div>
              </div>
              <div className="mt-3">
                <div className="font-bold text-gray-900 text-sm">{data.currentProgram}</div>
                <div className="text-xs text-gray-400">Current program</div>
              </div>
            </div>

            {/* Next mission */}
            <div className="lg:col-span-2 bg-white rounded-3xl p-6 shadow-sm border-2 border-orange-100">
              <div className="flex items-center gap-2 text-orange-600 font-bold text-sm mb-4">
                <Zap size={16} fill="currentColor" /> YOUR NEXT MISSION
              </div>
              <h2 className="text-2xl font-black text-gray-900 mb-2">{data.nextLesson.title} 🚀</h2>
              <p className="text-gray-500 text-sm mb-6">
                Duration: {data.nextLesson.duration} — You&apos;ve got this!
              </p>
              <div className="flex gap-3">
                <Link
                  href={`/lessons/${data.nextLesson.id}`}
                  className="flex items-center gap-2 px-6 py-3 rounded-2xl font-bold text-white text-sm transition-all hover:scale-105 shadow-md"
                  style={{ background: 'linear-gradient(135deg, #F97316, #DC2626)' }}
                >
                  <Play size={16} fill="currentColor" /> Start Mission!
                </Link>
                <Link
                  href="/student/my-path"
                  className="flex items-center gap-2 px-5 py-3 rounded-2xl font-semibold text-gray-600 border-2 border-gray-200 text-sm hover:border-gray-400 transition-all"
                >
                  My Learning Path <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>

          {/* Badges section */}
          <div className="bg-white rounded-3xl p-6 shadow-sm border-2 border-yellow-100">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-black text-gray-900 text-xl flex items-center gap-2">
                <Trophy className="text-yellow-500" size={22} /> My Badges
              </h2>
              <Link href="/student/badges" className="text-sm text-orange-600 font-semibold hover:underline flex items-center gap-1">
                See all <ArrowRight size={14} />
              </Link>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-4">
              {/* Earned badges */}
              {data.badges.map(badge => (
                <div key={badge.id} className="flex flex-col items-center gap-1 text-center">
                  <div
                    className="w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shadow-sm border-2"
                    style={{ backgroundColor: badge.color + '20', borderColor: badge.color + '40' }}
                    title={badge.name}
                  >
                    {badge.icon}
                  </div>
                  <span className="text-xs font-semibold text-gray-600 leading-tight">{badge.name}</span>
                  <span className="text-xs text-gray-300">{badge.earnedDate}</span>
                </div>
              ))}

              {/* Locked badges */}
              {BADGES.slice(data.badges.length, data.badges.length + 3).map(badge => (
                <div key={badge.id} className="flex flex-col items-center gap-1 text-center opacity-40">
                  <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-gray-100 border-2 border-gray-200 relative">
                    <Lock size={20} className="text-gray-400" />
                  </div>
                  <span className="text-xs font-semibold text-gray-400 leading-tight">{badge.name}</span>
                  <span className="text-xs text-gray-300">Locked</span>
                </div>
              ))}
            </div>
          </div>

          {/* Recent activity */}
          <div className="bg-white rounded-3xl p-6 shadow-sm border-2 border-green-100">
            <h2 className="font-black text-gray-900 text-xl flex items-center gap-2 mb-5">
              <CheckCircle className="text-green-500" size={22} /> What I&apos;ve Done 🎉
            </h2>
            <div className="space-y-3">
              {data.recentActivity.map((item, i) => (
                <div key={i} className="flex items-center justify-between p-4 rounded-2xl bg-green-50 border border-green-100">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-green-500 flex items-center justify-center text-white">
                      <CheckCircle size={14} />
                    </div>
                    <div>
                      <div className="font-semibold text-gray-900 text-sm">{item.lessonTitle}</div>
                      <div className="text-xs text-gray-400">{item.date}</div>
                    </div>
                  </div>
                  {item.score !== undefined && (
                    <div className="flex items-center gap-1">
                      <Star size={14} className="text-yellow-500" fill="currentColor" />
                      <span className="font-bold text-gray-900 text-sm">{item.score}%</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Submit project card */}
          <div className="rounded-3xl p-6 text-white text-center"
            style={{ background: 'linear-gradient(135deg, #7C3AED, #2563EB)' }}>
            <div className="text-4xl mb-3">📤</div>
            <h2 className="font-black text-2xl mb-2">Submit Your Project!</h2>
            <p className="text-white/70 text-sm mb-5">
              Finished something awesome? Share it with your coach! Upload a photo or video.
            </p>
            <Link
              href="/student/submit"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-white font-bold text-purple-700 text-sm hover:scale-105 transition-all shadow-lg"
            >
              <Upload size={16} /> Submit Project
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
