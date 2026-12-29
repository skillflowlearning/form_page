import { supabase } from '@/lib/supabase'

export interface QuizScheduleStatus {
  is_active: boolean
  current_ist_time: string
  window_start: string
  window_end: string
  today_window_end: string
}

export const TESTER_TWO_ATTEMPT_EMAIL = 'kshitizsinghgkp@gmail.com'

export function isTwoAttemptTesterEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === TESTER_TWO_ATTEMPT_EMAIL
}

export interface StudentAttemptRow {
  id: string
  quiz_id: string
  score: number | null
  result_revealed: boolean
  attempt_mode?: string
  created_at?: string
}

export interface StartQuizAttemptResult {
  allowed: boolean
  reason?: string
  quiz_id?: string
  attempt_mode?: 'regular' | 'anytime'
  server_now?: string
  effective_end_time?: string
  today_window_end?: string
  remaining_seconds?: number
  window_start?: string
  window_end?: string
  current_ist_time?: string
}

export interface DelayedSubmitResult {
  attempt_id: string
  submitted?: boolean
  already_submitted?: boolean
  result_revealed?: boolean
  reveal_at?: string
  message: string
}

export interface AttemptResultResponse {
  available: boolean
  status: 'revealed' | 'not_yet_available' | 'not_found'
  reveal_at?: string
  message?: string
  attempt_id?: string
  quiz_id?: string
  score?: number
  total_questions?: number
  answers?: Record<string, number>
  review?: Array<{
    id: string
    question_text: string
    options: string[]
    correct_option: number
    selected_option: number | null
  }>
}

export interface WeeklyRankedStudent {
  student_id: string
  name: string
  weekly_score: number
  rank: number
}

export interface AdminWeeklyWinner {
  student_id: string
  name: string
  email: string
  weekly_score: number
  rank: number
  is_previous_week: boolean
}

export type WeeklyParticipantsMode = 'auto' | 'current' | 'last_7_days' | 'previous'

export interface AdminWeeklyParticipant {
  student_id: string
  name: string
  email: string
  quizzes_attempted: number
  quiz_score: number
  bonus_score: number
  weekly_score: number
  rank: number
  is_previous_week: boolean
}

export interface AdminWeeklyParticipantsResult {
  participants: AdminWeeklyParticipant[]
  isPreviousWeek: boolean
  dateRangeLabel: string
}

/**
 * Fetch student's attempts (with attempt_mode fallback if migration 014 is pending).
 */
export async function fetchStudentAttempts(studentId: string): Promise<StudentAttemptRow[]> {
  if (!studentId) return []

  const res = await supabase
    .from('attempts')
    .select('id, quiz_id, score, result_revealed, attempt_mode, created_at')
    .eq('student_id', studentId)
    .order('created_at', { ascending: false })

  if (!res.error) {
    return (res.data || []) as StudentAttemptRow[]
  }

  const msg = String(res.error.message || '').toLowerCase()
  const code = String(res.error.code || '')
  if (code === '42703' || code === 'PGRST204' || msg.includes('attempt_mode')) {
    const fallback = await supabase
      .from('attempts')
      .select('id, quiz_id, score, result_revealed, created_at')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false })
    if (fallback.error) throw fallback.error
    return (fallback.data || []) as StudentAttemptRow[]
  }

  throw res.error
}

/**
 * Admin-only: Update daily quiz window (e.g. '18:00:00', '18:25:00').
 */
export async function updateQuizWindow(startTime: string, endTime: string) {
  const { data, error } = await supabase.rpc('update_quiz_window', {
    p_window_start: startTime,
    p_window_end: endTime,
  })
  if (error) throw error
  return data as { success: boolean; window_start: string; window_end: string }
}

/**
 * Check if current server time (IST) is within quiz_schedule window_start and window_end.
 */
export async function isQuizCurrentlyActive(): Promise<QuizScheduleStatus> {
  const { data, error } = await supabase.rpc('is_quiz_currently_active')
  if (error) throw error
  return data as QuizScheduleStatus
}

/**
 * Server-side start attempt: calculates hard effective_end_time = MIN(now + duration, window_end).
 */
export async function startQuizAttempt(quizId: string): Promise<StartQuizAttemptResult> {
  const { data, error } = await supabase.rpc('start_quiz_attempt', {
    p_quiz_id: quizId,
  })
  if (error) throw error
  return data as StartQuizAttemptResult
}

/**
 * Delayed result submission: calculates & stores score server-side without revealing score before window_end.
 */
export async function submitQuizAttemptDelayed(
  quizId: string,
  answers: Record<string, number>
): Promise<DelayedSubmitResult> {
  const { data, error } = await supabase.rpc('submit_quiz_attempt_delayed', {
    p_quiz_id: quizId,
    p_answers: answers,
  })
  if (error) throw error
  return data as DelayedSubmitResult
}

/**
 * Fetch attempt result only if current IST time >= window_end; otherwise returns not_yet_available.
 */
export async function getAttemptResult(attemptId: string): Promise<AttemptResultResponse> {
  const { data, error } = await supabase.rpc('get_attempt_result', {
    p_attempt_id: attemptId,
  })
  if (error) throw error
  return data as AttemptResultResponse
}

/**
 * Weekly Top 3 Leaderboard (auto-resets every Monday IST via date_trunc('week', ...)).
 */
export async function getWeeklyLeaderboard(): Promise<WeeklyRankedStudent[]> {
  const { data, error } = await supabase.rpc('get_weekly_leaderboard')
  if (error) throw error
  return (data || []).map((row: any) => ({
    student_id: row.student_id,
    name: row.name || 'Student',
    weekly_score: Number(row.weekly_score ?? 0),
    rank: Number(row.rank ?? 1),
  }))
}

/**
 * Get current student's weekly rank and score (even if outside Top 3).
 */
export async function getMyWeeklyRank(studentId: string): Promise<WeeklyRankedStudent | null> {
  if (!studentId) return null
  const { data, error } = await supabase.rpc('get_my_weekly_rank', {
    p_student_id: studentId,
  })
  if (error) throw error
  if (!Array.isArray(data) || data.length === 0) return null
  const row = data[0]
  return {
    student_id: row.student_id,
    name: row.name || 'Student',
    weekly_score: Number(row.weekly_score ?? 0),
    rank: Number(row.rank ?? 1),
  }
}

function getISTWeekBounds(now = new Date()): { currStartMs: number; prevStartMs: number } {
  const istOffsetMs = 330 * 60 * 1000
  const istDate = new Date(now.getTime() + istOffsetMs)
  const daysSinceMonday = (istDate.getUTCDay() + 6) % 7
  const currStartIstMs = Date.UTC(
    istDate.getUTCFullYear(),
    istDate.getUTCMonth(),
    istDate.getUTCDate() - daysSinceMonday,
    0,
    0,
    0,
    0
  )
  const currStartMs = currStartIstMs - istOffsetMs
  const prevStartMs = currStartMs - 7 * 24 * 60 * 60 * 1000
  return { currStartMs, prevStartMs }
}

/**
 * Admin-only: Fetch Top 3 Week Winners (name, email/ID, score, rank).
 * Shows current week once any student attempt/bonus exists this week;
 * otherwise carries over previous week's Top 3 for up to 1 week until a new game starts.
 */
export async function getAdminWeeklyWinners(): Promise<AdminWeeklyWinner[]> {
  const { data, error } = await supabase.rpc('get_admin_weekly_winners')

  if (!error && Array.isArray(data)) {
    return data.map((row: any) => ({
      student_id: row.student_id,
      name: row.name || 'Student',
      email: row.email || '',
      weekly_score: Number(row.weekly_score ?? 0),
      rank: Number(row.rank ?? 1),
      is_previous_week: Boolean(row.is_previous_week),
    }))
  }

  if (error) {
    console.warn('get_admin_weekly_winners RPC fallback:', error.message)
  }

  // Fallback via admin RLS read policies if migration 016 is pending or needs re-run
  const { currStartMs, prevStartMs } = getISTWeekBounds()
  const prevStartIso = new Date(prevStartMs).toISOString()

  const [profRes, attRes, bonusRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, name, email, created_at')
      .eq('role', 'student'),
    supabase
      .from('attempts')
      .select('student_id, score, created_at')
      .gte('created_at', prevStartIso),
    supabase
      .from('bonus_points')
      .select('student_id, points, created_at')
      .gte('created_at', prevStartIso),
  ])

  if (profRes.error) throw profRes.error
  if (attRes.error) throw attRes.error

  const students = new Map<string, { name: string; email: string; createdAtMs: number }>()
  for (const p of profRes.data || []) {
    students.set(p.id, {
      name: p.name?.trim() || (p.email ? String(p.email).split('@')[0] : 'Student'),
      email: p.email || '',
      createdAtMs: p.created_at ? new Date(p.created_at).getTime() : 0,
    })
  }

  const attempts = (attRes.data || []).filter(a => students.has(a.student_id))
  const bonuses = (bonusRes.data || []).filter(b => students.has(b.student_id))

  const hasCurrentWeekActivity =
    attempts.some(a => new Date(a.created_at).getTime() >= currStartMs) ||
    bonuses.some(b => new Date(b.created_at).getTime() >= currStartMs && Number(b.points ?? 0) > 0)

  const winStartMs = hasCurrentWeekActivity ? currStartMs : prevStartMs
  const winEndMs = hasCurrentWeekActivity ? Number.POSITIVE_INFINITY : currStartMs

  const scoreMap = new Map<string, { score: number; participated: boolean }>()

  for (const a of attempts) {
    const t = new Date(a.created_at).getTime()
    if (t >= winStartMs && t < winEndMs) {
      const prev = scoreMap.get(a.student_id) || { score: 0, participated: false }
      scoreMap.set(a.student_id, {
        score: prev.score + Number(a.score ?? 0),
        participated: true,
      })
    }
  }

  for (const b of bonuses) {
    const t = new Date(b.created_at).getTime()
    const pts = Number(b.points ?? 0)
    if (t >= winStartMs && t < winEndMs && pts > 0) {
      const prev = scoreMap.get(b.student_id) || { score: 0, participated: false }
      scoreMap.set(b.student_id, {
        score: prev.score + pts,
        participated: true,
      })
    }
  }

  const entries = Array.from(scoreMap.entries())
    .filter(([, val]) => val.participated)
    .map(([studentId, val]) => {
      const info = students.get(studentId)!
      return {
        student_id: studentId,
        name: info.name,
        email: info.email,
        weekly_score: val.score,
        createdAtMs: info.createdAtMs,
      }
    })
    .sort((a, b) => b.weekly_score - a.weekly_score || a.createdAtMs - b.createdAtMs)

  const ranked: AdminWeeklyWinner[] = []
  let prevScore: number | null = null
  let currentRank = 0

  entries.forEach((item, idx) => {
    if (prevScore === null || item.weekly_score !== prevScore) {
      currentRank = idx + 1
      prevScore = item.weekly_score
    }
    ranked.push({
      student_id: item.student_id,
      name: item.name,
      email: item.email,
      weekly_score: item.weekly_score,
      rank: currentRank,
      is_previous_week: !hasCurrentWeekActivity,
    })
  })

  return ranked.slice(0, 3)
}

function getWeeklyParticipantsDateRangeLabel(
  weekMode: WeeklyParticipantsMode,
  isPreviousWeek: boolean,
  now = new Date()
): string {
  const { currStartMs, prevStartMs } = getISTWeekBounds(now)
  if (weekMode === 'last_7_days') {
    const startMs = now.getTime() - 7 * 24 * 60 * 60 * 1000
    return `${formatISTShortDate(startMs)} – ${formatISTShortDate(now.getTime())}`
  }
  const startMs = weekMode === 'previous' || isPreviousWeek ? prevStartMs : currStartMs
  const endMs = startMs + 7 * 24 * 60 * 60 * 1000 - 1000
  return `${formatISTShortDate(startMs)} – ${formatISTShortDate(endMs)}`
}

/**
 * Admin-only: Fetch ALL students who took at least 1 quiz in the selected 1-week window,
 * along with their quiz count, quiz points, bonus points, total weekly points, and rank.
 */
export async function getAdminWeeklyParticipants(
  weekMode: WeeklyParticipantsMode = 'auto'
): Promise<AdminWeeklyParticipantsResult> {
  const now = new Date()
  const { data, error } = await supabase.rpc('get_admin_weekly_participants', {
    p_week_mode: weekMode,
  })

  if (!error && Array.isArray(data)) {
    const participants: AdminWeeklyParticipant[] = data.map((row: any) => ({
      student_id: row.student_id,
      name: row.name || 'Student',
      email: row.email || '',
      quizzes_attempted: Number(row.quizzes_attempted ?? 0),
      quiz_score: Number(row.quiz_score ?? 0),
      bonus_score: Number(row.bonus_score ?? 0),
      weekly_score: Number(row.weekly_score ?? 0),
      rank: Number(row.rank ?? 1),
      is_previous_week: Boolean(row.is_previous_week),
    }))
    const isPreviousWeek =
      weekMode === 'previous' ||
      (weekMode === 'auto' && participants.some(p => p.is_previous_week))
    return {
      participants,
      isPreviousWeek,
      dateRangeLabel: getWeeklyParticipantsDateRangeLabel(weekMode, isPreviousWeek, now),
    }
  }

  if (error) {
    console.warn('get_admin_weekly_participants RPC fallback:', error.message)
  }

  const { currStartMs, prevStartMs } = getISTWeekBounds(now)
  const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000
  const fetchStartMs = Math.min(prevStartMs, sevenDaysAgoMs)
  const fetchStartIso = new Date(fetchStartMs).toISOString()

  const [profRes, attRes, bonusRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, name, email, created_at')
      .eq('role', 'student'),
    supabase
      .from('attempts')
      .select('student_id, score, created_at')
      .gte('created_at', fetchStartIso),
    supabase
      .from('bonus_points')
      .select('student_id, points, created_at')
      .gte('created_at', fetchStartIso),
  ])

  if (profRes.error) throw profRes.error
  if (attRes.error) throw attRes.error

  const students = new Map<string, { name: string; email: string; createdAtMs: number }>()
  for (const p of profRes.data || []) {
    students.set(p.id, {
      name: p.name?.trim() || (p.email ? String(p.email).split('@')[0] : 'Student'),
      email: p.email || '',
      createdAtMs: p.created_at ? new Date(p.created_at).getTime() : 0,
    })
  }

  const attempts = (attRes.data || []).filter(a => students.has(a.student_id))
  const bonuses = (bonusRes.data || []).filter(b => students.has(b.student_id))

  const hasCurrentWeekAttempts = attempts.some(
    a => new Date(a.created_at).getTime() >= currStartMs
  )

  let winStartMs: number
  let winEndMs: number
  let isPreviousWeek = false

  if (weekMode === 'last_7_days') {
    winStartMs = sevenDaysAgoMs
    winEndMs = Number.POSITIVE_INFINITY
  } else if (weekMode === 'current') {
    winStartMs = currStartMs
    winEndMs = Number.POSITIVE_INFINITY
  } else if (weekMode === 'previous') {
    winStartMs = prevStartMs
    winEndMs = currStartMs
    isPreviousWeek = true
  } else {
    winStartMs = hasCurrentWeekAttempts ? currStartMs : prevStartMs
    winEndMs = hasCurrentWeekAttempts ? Number.POSITIVE_INFINITY : currStartMs
    isPreviousWeek = !hasCurrentWeekAttempts
  }

  const attemptMap = new Map<string, { count: number; score: number }>()
  for (const a of attempts) {
    const t = new Date(a.created_at).getTime()
    if (t >= winStartMs && t < winEndMs) {
      const prev = attemptMap.get(a.student_id) || { count: 0, score: 0 }
      attemptMap.set(a.student_id, {
        count: prev.count + 1,
        score: prev.score + Number(a.score ?? 0),
      })
    }
  }

  const bonusMap = new Map<string, number>()
  for (const b of bonuses) {
    const t = new Date(b.created_at).getTime()
    if (t >= winStartMs && t < winEndMs) {
      bonusMap.set(b.student_id, (bonusMap.get(b.student_id) || 0) + Number(b.points ?? 0))
    }
  }

  const entries = Array.from(attemptMap.entries())
    .filter(([, att]) => att.count > 0)
    .map(([studentId, att]) => {
      const info = students.get(studentId)!
      const bonusScore = bonusMap.get(studentId) || 0
      const weeklyScore = att.score + bonusScore
      return {
        student_id: studentId,
        name: info.name,
        email: info.email,
        quizzes_attempted: att.count,
        quiz_score: att.score,
        bonus_score: bonusScore,
        weekly_score: weeklyScore,
        createdAtMs: info.createdAtMs,
      }
    })
    .sort(
      (a, b) =>
        b.weekly_score - a.weekly_score ||
        b.quizzes_attempted - a.quizzes_attempted ||
        a.createdAtMs - b.createdAtMs
    )

  const participants: AdminWeeklyParticipant[] = []
  let prevScore: number | null = null
  let currentRank = 0

  entries.forEach((item, idx) => {
    if (prevScore === null || item.weekly_score !== prevScore) {
      currentRank = idx + 1
      prevScore = item.weekly_score
    }
    participants.push({
      student_id: item.student_id,
      name: item.name,
      email: item.email,
      quizzes_attempted: item.quizzes_attempted,
      quiz_score: item.quiz_score,
      bonus_score: item.bonus_score,
      weekly_score: item.weekly_score,
      rank: currentRank,
      is_previous_week: isPreviousWeek,
    })
  })

  return {
    participants,
    isPreviousWeek,
    dateRangeLabel: getWeeklyParticipantsDateRangeLabel(weekMode, isPreviousWeek, now),
  }
}

export interface StudentWithScores {
  id: string
  name: string
  email: string
  college?: string
  age?: number | null
  phone?: string
  created_at?: string | null
  total_score: number
  bonus_total: number
  claimed_reasons: string[]
}

export interface StudentAttemptDetail {
  id: string
  quiz_id: string
  quiz_title: string
  scheduled_date?: string | null
  score: number | null
  result_revealed?: boolean
  created_at: string
}

export interface StudentBonusDetail {
  id: string
  points: number
  reason: string
  created_at: string
}

export interface StudentAdminDetail {
  id: string
  name: string
  email: string
  phone: string
  age: number | null
  college: string
  total_score: number
  created_at: string | null
  bonus_total: number
  bonuses: StudentBonusDetail[]
  attempts: StudentAttemptDetail[]
}

/**
 * Admin-only: Award manual bonus points to a student (trigger updates profiles.total_score).
 */
export async function awardBonusPoints(
  studentId: string,
  points: number,
  reason: string
): Promise<{ success: boolean; student_id: string; points_awarded: number; new_total_score: number }> {
  const { data, error } = await supabase.rpc('award_bonus_points', {
    p_student_id: studentId,
    p_points: points,
    p_reason: reason,
  })
  if (error) throw error
  return data as { success: boolean; student_id: string; points_awarded: number; new_total_score: number }
}

/**
 * Admin-only: Get all students with their total_score, total bonus_points, and claimed reasons.
 */
export async function getAllStudentsWithScores(): Promise<StudentWithScores[]> {
  const [{ data, error }, { data: profileExtras }] = await Promise.all([
    supabase.rpc('get_all_students_with_scores'),
    supabase.from('profiles').select('id, college, age, phone, created_at').eq('role', 'student'),
  ])
  if (error) throw error

  const extrasMap = new Map<string, { college?: string; age?: number | null; phone?: string; created_at?: string | null }>()
  for (const p of profileExtras || []) {
    extrasMap.set(p.id, {
      college: p.college || '',
      age: p.age ?? null,
      phone: p.phone || '',
      created_at: p.created_at ?? null,
    })
  }

  return (data || []).map((row: any) => {
    const extra = extrasMap.get(row.id)
    return {
      id: row.id,
      name: row.name || 'Student',
      email: row.email || '',
      college: extra?.college || '',
      age: extra?.age ?? null,
      phone: extra?.phone || '',
      created_at: extra?.created_at ?? null,
      total_score: Number(row.total_score ?? 0),
      bonus_total: Number(row.bonus_total ?? 0),
      claimed_reasons: Array.isArray(row.claimed_reasons) ? row.claimed_reasons : [],
    }
  })
}

/**
 * Admin-only: Fetch full profile, bonus history, and quiz attempts for a single student.
 */
export async function fetchStudentAdminDetails(studentId: string): Promise<StudentAdminDetail> {
  const [profileRes, bonusRes, attemptsRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, name, email, phone, age, college, total_score, created_at')
      .eq('id', studentId)
      .maybeSingle(),
    supabase
      .from('bonus_points')
      .select('id, points, reason, created_at')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false }),
    supabase
      .from('attempts')
      .select('id, quiz_id, score, result_revealed, created_at')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false }),
  ])

  if (profileRes.error) throw profileRes.error

  const prof = profileRes.data
  const rawAttempts = attemptsRes.data || []
  const quizIds = Array.from(new Set(rawAttempts.map((a: any) => a.quiz_id).filter(Boolean)))

  const quizTitleMap = new Map<string, { title: string; scheduled_date?: string | null }>()
  if (quizIds.length > 0) {
    const { data: quizzesData } = await supabase
      .from('quizzes')
      .select('id, title, scheduled_date')
      .in('id', quizIds)
    for (const q of quizzesData || []) {
      quizTitleMap.set(q.id, { title: q.title || 'Quiz', scheduled_date: q.scheduled_date ?? null })
    }
  }

  const bonuses: StudentBonusDetail[] = (bonusRes.data || []).map((b: any) => ({
    id: b.id,
    points: Number(b.points ?? 0),
    reason: b.reason || 'Bonus Points',
    created_at: b.created_at,
  }))

  const attempts: StudentAttemptDetail[] = rawAttempts.map((a: any) => {
    const qInfo = quizTitleMap.get(a.quiz_id)
    return {
      id: a.id,
      quiz_id: a.quiz_id,
      quiz_title: qInfo?.title || 'Quiz',
      scheduled_date: qInfo?.scheduled_date ?? null,
      score: a.score ?? null,
      result_revealed: Boolean(a.result_revealed),
      created_at: a.created_at,
    }
  })

  const bonusTotal = bonuses.reduce((sum, b) => sum + b.points, 0)

  return {
    id: prof?.id || studentId,
    name: prof?.name?.trim() || prof?.email?.split('@')[0] || 'Student',
    email: prof?.email || '',
    phone: prof?.phone || '',
    age: prof?.age ?? null,
    college: prof?.college || '',
    total_score: Number(prof?.total_score ?? 0),
    created_at: prof?.created_at ?? null,
    bonus_total: bonusTotal,
    bonuses,
    attempts,
  }
}

/**
 * Admin-only: Delete a student user (uses admin_delete_student RPC, with profiles DELETE fallback).
 */
export async function deleteStudentAccount(studentId: string): Promise<void> {
  const { error: rpcError } = await supabase.rpc('admin_delete_student', {
    p_student_id: studentId,
  })

  if (!rpcError) return

  const isMissingRpc =
    rpcError.code === 'PGRST202' ||
    rpcError.code === '42883' ||
    rpcError.message?.toLowerCase().includes('admin_delete_student')

  if (!isMissingRpc) {
    throw rpcError
  }

  const { data: deletedRows, error: delError } = await supabase
    .from('profiles')
    .delete()
    .eq('id', studentId)
    .select('id')

  if (delError) throw delError
  if (!deletedRows || deletedRows.length === 0) {
    throw new Error('Delete blocked by database policy. Run migration 008_admin_delete_policies.sql in Supabase.')
  }
}

/**
 * Admin-only: Recalculate attempts.score and profiles.total_score for a quiz after fixing answer keys.
 */
export async function regradeQuizAttempts(quizId: string): Promise<{
  success: boolean
  quiz_id: string
  attempts_regraded: number
  students_updated: number
}> {
  const { data, error } = await supabase.rpc('admin_regrade_quiz', {
    p_quiz_id: quizId,
  })
  if (error) throw error
  return data as {
    success: boolean
    quiz_id: string
    attempts_regraded: number
    students_updated: number
  }
}

export interface ISTDateSlot {
  offset: number
  dateStr: string
  shortLabel: string
  displayDate: string
  isToday: boolean
}

export interface AdminQuizSummary {
  id: string
  title: string
  duration_minutes: number
  is_active: boolean
  scheduled_date: string
  created_at: string
  question_count: number
}

export interface StudentQuizRow {
  id: string
  title: string
  duration_minutes: number
  created_at: string
  scheduled_date: string
}

export interface EditableQuestionInput {
  id?: string
  question_text: string
  options: [string, string, string, string]
  correct_option: number
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (IST) shifted by offsetDays.
 */
export function getISTDateOffset(offsetDays = 0, baseDate = new Date()): string {
  const istMs = baseDate.getTime() + 330 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000
  return new Date(istMs).toISOString().slice(0, 10)
}

/**
 * Formats a YYYY-MM-DD IST calendar date into e.g. "Tue, 08 Dec".
 */
export function formatISTDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  return utcNoon.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  })
}

/**
 * Returns slots for Today + Next 3 Days (4 slots total) in IST.
 */
export function getNext3DaySlots(): ISTDateSlot[] {
  const labels = ['Today', 'Tomorrow (+1d)', 'Day +2', 'Day +3']
  return labels.map((shortLabel, offset) => {
    const dateStr = getISTDateOffset(offset)
    return {
      offset,
      dateStr,
      shortLabel,
      displayDate: formatISTDateLabel(dateStr),
      isToday: offset === 0,
    }
  })
}

export function isMissingScheduledDateError(error: any): boolean {
  if (!error) return false
  const code = String(error.code || '')
  const msg = String(error.message || '').toLowerCase()
  const details = String(error.details || '').toLowerCase()
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('scheduled_date') ||
    details.includes('scheduled_date')
  )
}

/**
 * Admin-only: Fetch quizzes with scheduled_date & question counts (falls back cleanly if migration 012 is pending).
 */
export async function fetchAdminQuizzes(limit = 30): Promise<{
  quizzes: AdminQuizSummary[]
  missingScheduleColumn: boolean
}> {
  const res = await supabase
    .from('quizzes')
    .select('id, title, duration_minutes, is_active, scheduled_date, created_at, questions(count)')
    .order('scheduled_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)

  if (!res.error) {
    const list: AdminQuizSummary[] = (res.data || []).map((row: any) => ({
      id: row.id,
      title: row.title,
      duration_minutes: Number(row.duration_minutes ?? 8),
      is_active: Boolean(row.is_active),
      scheduled_date: row.scheduled_date || getISTDateOffset(0, new Date(row.created_at)),
      created_at: row.created_at,
      question_count: Number(row.questions?.[0]?.count ?? 0),
    }))
    return { quizzes: list, missingScheduleColumn: false }
  }

  if (!isMissingScheduledDateError(res.error)) {
    throw res.error
  }

  const fallback = await supabase
    .from('quizzes')
    .select('id, title, duration_minutes, is_active, created_at, questions(count)')
    .order('created_at', { ascending: false })
    .limit(limit)

  if (fallback.error) throw fallback.error

  const list: AdminQuizSummary[] = (fallback.data || []).map((row: any) => ({
    id: row.id,
    title: row.title,
    duration_minutes: Number(row.duration_minutes ?? 8),
    is_active: Boolean(row.is_active),
    scheduled_date: getISTDateOffset(0, new Date(row.created_at)),
    created_at: row.created_at,
    question_count: Number(row.questions?.[0]?.count ?? 0),
  }))

  return { quizzes: list, missingScheduleColumn: true }
}

/**
 * Student: Fetch active quizzes visible up to today IST (with fallback if migration 012 is pending).
 */
export async function fetchActiveStudentQuizzes(): Promise<{
  quizzes: StudentQuizRow[]
  missingScheduleColumn: boolean
}> {
  const res = await supabase
    .from('quizzes')
    .select('id, title, duration_minutes, created_at, scheduled_date')
    .eq('is_active', true)
    .order('scheduled_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (!res.error) {
    return {
      quizzes: (res.data || []).map((row: any) => ({
        id: row.id,
        title: row.title,
        duration_minutes: Number(row.duration_minutes ?? 8),
        created_at: row.created_at,
        scheduled_date: row.scheduled_date || getISTDateOffset(0, new Date(row.created_at)),
      })),
      missingScheduleColumn: false,
    }
  }

  if (!isMissingScheduledDateError(res.error)) {
    throw res.error
  }

  const fallback = await supabase
    .from('quizzes')
    .select('id, title, duration_minutes, created_at')
    .eq('is_active', true)
    .order('created_at', { ascending: false })

  if (fallback.error) throw fallback.error

  return {
    quizzes: (fallback.data || []).map((row: any) => ({
      id: row.id,
      title: row.title,
      duration_minutes: Number(row.duration_minutes ?? 8),
      created_at: row.created_at,
      scheduled_date: getISTDateOffset(0, new Date(row.created_at)),
    })),
    missingScheduleColumn: true,
  }
}

/**
 * Admin-only: Create a quiz for Today or a future scheduled date (Today + Next 3 Days).
 */
export async function createScheduledQuiz(params: {
  title: string
  duration_minutes: number
  scheduled_date: string
  is_active: boolean
  user_id?: string
  questions: Array<{
    question_text: string
    options: [string, string, string, string]
    correct_option: number
  }>
}): Promise<{ id: string; missingScheduleColumn: boolean }> {
  const todayIST = getISTDateOffset(0)
  let missingScheduleColumn = false

  let insertRes = await supabase
    .from('quizzes')
    .insert({
      title: params.title.trim(),
      duration_minutes: Math.round(params.duration_minutes),
      is_active: params.is_active,
      scheduled_date: params.scheduled_date,
      created_by: params.user_id,
    })
    .select('id')
    .single()

  if (insertRes.error && isMissingScheduledDateError(insertRes.error)) {
    if (params.scheduled_date !== todayIST) {
      throw new Error(
        'Future date scheduling ke liye Supabase SQL Editor mein 012_scheduled_quizzes_3days.sql run karo.'
      )
    }
    missingScheduleColumn = true
    insertRes = await supabase
      .from('quizzes')
      .insert({
        title: params.title.trim(),
        duration_minutes: Math.round(params.duration_minutes),
        is_active: params.is_active,
        created_by: params.user_id,
      })
      .select('id')
      .single()
  }

  if (insertRes.error) throw insertRes.error
  const quizId = insertRes.data.id

  const questionsPayload = params.questions.map(q => ({
    quiz_id: quizId,
    question_text: q.question_text.trim(),
    options: q.options.map(o => o.trim()),
    correct_option: q.correct_option,
  }))

  const { error: questErr } = await supabase.from('questions').insert(questionsPayload)
  if (questErr) {
    await supabase.from('quizzes').delete().eq('id', quizId)
    throw questErr
  }

  return { id: quizId, missingScheduleColumn }
}

/**
 * Admin-only: Toggle a quiz's Live / Draft (is_active) flag.
 */
export async function toggleQuizLiveStatus(quizId: string, isActive: boolean): Promise<void> {
  const { error } = await supabase
    .from('quizzes')
    .update({ is_active: isActive })
    .eq('id', quizId)
  if (error) throw error
}

/**
 * Admin-only: Save quiz metadata, full Q&A edits (updates/inserts/deletes), and regrade attempts.
 */
export async function updateQuizWithQuestionsAndRegrade(params: {
  quizId: string
  title: string
  duration_minutes: number
  scheduled_date: string
  is_active: boolean
  questions: EditableQuestionInput[]
  deletedQuestionIds: string[]
}): Promise<{
  attempts_regraded: number
  students_updated: number
  regradeSkippedWarning?: string
  missingScheduleColumn: boolean
}> {
  const todayIST = getISTDateOffset(0)
  let missingScheduleColumn = false

  let quizUpd = await supabase
    .from('quizzes')
    .update({
      title: params.title.trim(),
      duration_minutes: Math.round(params.duration_minutes),
      scheduled_date: params.scheduled_date,
      is_active: params.is_active,
    })
    .eq('id', params.quizId)

  if (quizUpd.error && isMissingScheduledDateError(quizUpd.error)) {
    if (params.scheduled_date > todayIST) {
      throw new Error(
        'Future date scheduling ke liye Supabase SQL Editor mein 012_scheduled_quizzes_3days.sql run karo.'
      )
    }
    missingScheduleColumn = true
    quizUpd = await supabase
      .from('quizzes')
      .update({
        title: params.title.trim(),
        duration_minutes: Math.round(params.duration_minutes),
        is_active: params.is_active,
      })
      .eq('id', params.quizId)
  }

  if (quizUpd.error) throw quizUpd.error

  if (params.deletedQuestionIds.length > 0) {
    const { error: delErr } = await supabase
      .from('questions')
      .delete()
      .in('id', params.deletedQuestionIds)
    if (delErr) throw delErr
  }

  const existingQuestions = params.questions.filter(q => Boolean(q.id))
  for (const q of existingQuestions) {
    const { error: updQErr } = await supabase
      .from('questions')
      .update({
        question_text: q.question_text.trim(),
        options: q.options.map(o => o.trim()),
        correct_option: q.correct_option,
      })
      .eq('id', q.id as string)
    if (updQErr) throw updQErr
  }

  const newQuestions = params.questions.filter(q => !q.id)
  if (newQuestions.length > 0) {
    const { error: insErr } = await supabase.from('questions').insert(
      newQuestions.map(q => ({
        quiz_id: params.quizId,
        question_text: q.question_text.trim(),
        options: q.options.map(o => o.trim()),
        correct_option: q.correct_option,
      }))
    )
    if (insErr) throw insErr
  }

  try {
    const regradeRes = await regradeQuizAttempts(params.quizId)
    return {
      attempts_regraded: regradeRes.attempts_regraded,
      students_updated: regradeRes.students_updated,
      missingScheduleColumn,
    }
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase()
    const isMissingRegradeRpc =
      err?.code === 'PGRST202' ||
      err?.code === '42883' ||
      msg.includes('admin_regrade_quiz')
    if (isMissingRegradeRpc) {
      return {
        attempts_regraded: 0,
        students_updated: 0,
        regradeSkippedWarning: 'Q&A saved (run 009_admin_quiz_regrade.sql for score regrading).',
        missingScheduleColumn,
      }
    }
    throw err
  }
}

/**
 * Admin-only: Delete one or more quizzes (+ questions & attempts) reliably from Supabase.
 * Uses admin_delete_quizzes RPC first, with verified direct DELETE fallback.
 */
export async function deleteQuizzesByIds(quizIds: string[]): Promise<number> {
  if (quizIds.length === 0) return 0

  const { data: rpcData, error: rpcError } = await supabase.rpc('admin_delete_quizzes', {
    p_quiz_ids: quizIds,
  })

  if (!rpcError) {
    return Number((rpcData as { deleted_count?: number } | null)?.deleted_count ?? quizIds.length)
  }

  const msg = String(rpcError.message || '').toLowerCase()
  const isMissingRpc =
    rpcError.code === 'PGRST202' ||
    rpcError.code === '42883' ||
    msg.includes('admin_delete_quizzes')

  if (!isMissingRpc) {
    throw rpcError
  }

  // Fallback: direct delete with .select('id') to verify rows were actually removed in DB
  await supabase.from('attempts').delete().in('quiz_id', quizIds)
  await supabase.from('questions').delete().in('quiz_id', quizIds)

  const { data: deletedRows, error: delErr } = await supabase
    .from('quizzes')
    .delete()
    .in('id', quizIds)
    .select('id')

  if (delErr) throw delErr
  if (!deletedRows || deletedRows.length === 0) {
    throw new Error(
      'Delete blocked by database policy. Run 013_fix_old_quizzes_and_delete_rpc.sql in Supabase SQL Editor.'
    )
  }

  return deletedRows.length
}

/**
 * Admin-only: Delete a single quiz (+ questions & attempts) from Supabase.
 */
export async function deleteQuizById(quizId: string): Promise<void> {
  await deleteQuizzesByIds([quizId])
}

export interface WeeklyNewUsersDayStat {
  dateStr: string
  dayShort: string
  dateLabel: string
  count: number
  isToday: boolean
  isFuture: boolean
}

export interface WeeklyNewUsersBucket {
  weekOffset: number
  label: string
  dateRangeLabel: string
  startDateStr: string
  endDateStr: string
  startMs: number
  endMs: number
  count: number
  prevWeekCount: number
  deltaFromPrev: number
  dailyCounts: WeeklyNewUsersDayStat[]
  users: StudentWithScores[]
}

export interface WeeklyNewUsersReport {
  todayCount: number
  thisWeekCount: number
  lastWeekCount: number
  weekOverWeekDelta: number
  totalStudents: number
  weeks: WeeklyNewUsersBucket[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_MS = 7 * DAY_MS

function formatISTShortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  })
}

function formatISTDateTime(iso?: string | null): string {
  if (!iso) return 'N/A'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return 'N/A'
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Build an IST (Monday–Sunday) weekly report of new student signups/first logins.
 */
export function buildWeeklyNewUsersReport(
  students: StudentWithScores[],
  weeksCount = 8,
  now = new Date()
): WeeklyNewUsersReport {
  const { currStartMs } = getISTWeekBounds(now)
  const todayStr = getISTDateOffset(0, now)
  const istOffsetMs = 330 * 60 * 1000
  const istNow = new Date(now.getTime() + istOffsetMs)
  const todayStartMs =
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0) -
    istOffsetMs
  const todayEndMs = todayStartMs + DAY_MS

  const datedStudents = students
    .map(student => {
      const createdMs = student.created_at ? new Date(student.created_at).getTime() : NaN
      return { student, createdMs }
    })
    .filter(item => Number.isFinite(item.createdMs))

  const todayCount = datedStudents.filter(
    item => item.createdMs >= todayStartMs && item.createdMs < todayEndMs
  ).length

  const countInRange = (startMs: number, endMs: number): number =>
    datedStudents.filter(item => item.createdMs >= startMs && item.createdMs < endMs).length

  const weeks: WeeklyNewUsersBucket[] = []

  for (let offset = 0; offset < weeksCount; offset++) {
    const startMs = currStartMs - offset * WEEK_MS
    const endMs = startMs + WEEK_MS
    const sundayMs = endMs - 1000

    const startDateStr = getISTDateOffset(0, new Date(startMs))
    const endDateStr = getISTDateOffset(0, new Date(sundayMs))
    const dateRangeLabel = `${formatISTShortDate(startMs)} – ${formatISTShortDate(sundayMs)}`

    const label =
      offset === 0 ? 'This Week' : offset === 1 ? 'Last Week' : `${offset} Weeks Ago`

    const weekUsers = datedStudents
      .filter(item => item.createdMs >= startMs && item.createdMs < endMs)
      .sort((a, b) => b.createdMs - a.createdMs)
      .map(item => item.student)

    const prevWeekCount = countInRange(startMs - WEEK_MS, startMs)

    const dailyCounts: WeeklyNewUsersDayStat[] = []
    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
      const dayStartMs = startMs + dayIdx * DAY_MS
      const dayEndMs = dayStartMs + DAY_MS
      const dateStr = getISTDateOffset(0, new Date(dayStartMs))
      const dayShort = new Date(dayStartMs).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
      })
      const dateLabel = formatISTShortDate(dayStartMs)
      dailyCounts.push({
        dateStr,
        dayShort,
        dateLabel,
        count: datedStudents.filter(
          item => item.createdMs >= dayStartMs && item.createdMs < dayEndMs
        ).length,
        isToday: dateStr === todayStr,
        isFuture: dayStartMs > todayStartMs,
      })
    }

    weeks.push({
      weekOffset: offset,
      label,
      dateRangeLabel,
      startDateStr,
      endDateStr,
      startMs,
      endMs,
      count: weekUsers.length,
      prevWeekCount,
      deltaFromPrev: weekUsers.length - prevWeekCount,
      dailyCounts,
      users: weekUsers,
    })
  }

  const thisWeekCount = weeks[0]?.count ?? 0
  const lastWeekCount = weeks[1]?.count ?? countInRange(currStartMs - WEEK_MS, currStartMs)

  return {
    todayCount,
    thisWeekCount,
    lastWeekCount,
    weekOverWeekDelta: thisWeekCount - lastWeekCount,
    totalStudents: students.length,
    weeks,
  }
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '')
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

/**
 * Format a selected week's new-users report as downloadable CSV.
 */
export function formatWeeklyNewUsersCsv(
  bucket: WeeklyNewUsersBucket,
  totals: { totalStudents: number; todayCount: number }
): string {
  const rows: string[][] = [
    ['SkillFlow Weekly New Users Report'],
    ['Week', `${bucket.label} (${bucket.dateRangeLabel})`],
    ['New Users in Week', String(bucket.count)],
    ['Previous Week Users', String(bucket.prevWeekCount)],
    ['Change vs Previous Week', `${bucket.deltaFromPrev >= 0 ? '+' : ''}${bucket.deltaFromPrev}`],
    ['Today New Users (IST)', String(totals.todayCount)],
    ['Total Registered Students', String(totals.totalStudents)],
    [],
    ['Daily Breakdown (IST)'],
    ['Date', 'Day', 'New Users'],
    ...bucket.dailyCounts.map(d => [d.dateStr, d.dayShort, String(d.count)]),
    [],
    ['New Users List'],
    ['#', 'Name', 'Email', 'Phone', 'College', 'Age', 'Joined At (IST)', 'Total Score'],
    ...bucket.users.map((u, idx) => [
      String(idx + 1),
      u.name || 'Student',
      u.email || '',
      u.phone || '',
      u.college || '',
      u.age ? String(u.age) : '',
      formatISTDateTime(u.created_at),
      String(u.total_score ?? 0),
    ]),
  ]

  return rows.map(row => row.map(escapeCsvCell).join(',')).join('\r\n')
}

/**
 * Format a selected week's new-users report as readable summary text for clipboard sharing.
 */
export function formatWeeklyNewUsersText(bucket: WeeklyNewUsersBucket): string {
  const deltaStr = `${bucket.deltaFromPrev >= 0 ? '+' : ''}${bucket.deltaFromPrev}`
  const dayLines = bucket.dailyCounts
    .map(d => `• ${d.dayShort} (${d.dateLabel}): ${d.count}`)
    .join('\n')
  const userLines =
    bucket.users.length > 0
      ? bucket.users
          .map(
            (u, i) =>
              `${i + 1}. ${u.name || 'Student'} (${u.email || 'no email'}) — ${formatISTDateTime(
                u.created_at
              )}`
          )
          .join('\n')
      : 'No new users in this week.'

  return [
    `SkillFlow Weekly New Users Report — ${bucket.label} (${bucket.dateRangeLabel})`,
    `New Users: ${bucket.count} (${deltaStr} vs previous week: ${bucket.prevWeekCount})`,
    '',
    'Daily Breakdown (IST):',
    dayLines,
    '',
    'New Users:',
    userLines,
  ].join('\n')
}

/**
 * Format all weekly quiz participants & their points as downloadable CSV.
 */
export function formatWeeklyParticipantsCsv(
  participants: AdminWeeklyParticipant[],
  periodLabel: string,
  dateRangeLabel: string
): string {
  const rows: string[][] = [
    ['SkillFlow Weekly Quiz Participants & Points'],
    ['Period', `${periodLabel} (${dateRangeLabel})`],
    ['Total Participants', String(participants.length)],
    [],
    ['Rank', 'Name', 'Email', 'Quizzes Attempted', 'Quiz Points', 'Bonus Points', 'Total Weekly Points'],
    ...participants.map(p => [
      String(p.rank),
      p.name || 'Student',
      p.email || '',
      String(p.quizzes_attempted),
      String(p.quiz_score),
      String(p.bonus_score),
      String(p.weekly_score),
    ]),
  ]

  return rows.map(row => row.map(escapeCsvCell).join(',')).join('\r\n')
}
