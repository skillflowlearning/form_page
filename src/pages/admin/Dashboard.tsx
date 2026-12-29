import { useEffect, useState, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { getLeaderboard, type RankedStudent } from '@/lib/leaderboard'
import {
  awardBonusPoints,
  buildWeeklyNewUsersReport,
  createScheduledQuiz,
  fetchAdminQuizzes,
  fetchStudentAdminDetails,
  formatISTDateLabel,
  formatWeeklyNewUsersCsv,
  formatWeeklyNewUsersText,
  formatWeeklyParticipantsCsv,
  getAdminLatestQuizParticipants,
  getAllStudentsWithScores,
  getISTDateOffset,
  getNext3DaySlots,
  deleteStudentAccount,
  type AdminQuizSummary,
  type AdminWeeklyParticipant,
  type StudentAdminDetail,
  type StudentWithScores,
  type WeeklyNewUsersBucket,
} from '@/lib/quiz-backend'
import { 
  Home, Zap, MessageSquare, Settings, Users, 
  UserPlus, LogOut, Loader2, CheckCircle2, AlertCircle,
  Plus, Trash2, Clock, Trophy, Crown, ChevronDown, ChevronUp, ChevronRight,
  Sparkles, ClipboardPaste, Check, RotateCcw, Search, X, GraduationCap,
  Link2, Eye, Calendar, Phone, Mail, User, Copy,
  BarChart3, Download, TrendingUp, TrendingDown
} from 'lucide-react'
import { parsePastedQuestions, type ParsedQuestion } from '@/lib/question-parser'
import { AdminQuizManager } from '@/components/AdminQuizManager'
import { CommunityMessageCard } from '@/components/CommunityMessageCard'
import { QuizEndPopup } from '@/components/QuizEndPopup'
import {
  fetchCommunityReactions,
  toggleCommunityReaction,
  applyOptimisticReaction,
  type ReactionsByMessage,
} from '@/lib/community'
import {
  fetchTodayQuizEndPopup,
  saveTodayQuizEndPopup,
  clearTodayQuizEndPopup,
  getISTDateString,
  POPUP_SYNC_PREFIX,
  isPopupSyncMessage,
} from '@/lib/quiz-end-popup'
import BottomNavBar, { type NavItem } from '@/components/ui/bottom-nav-bar'

type AdminTab = 'overview' | 'quizzes' | 'broadcast' | 'users' | 'settings'

interface QuestionDraft {
  question_text: string
  options: [string, string, string, string]
  correct_option: number | null
}

const MAX_QUESTIONS_PER_QUIZ = 30

const createEmptyQuestion = (): QuestionDraft => ({
  question_text: '',
  options: ['', '', '', ''],
  correct_option: null,
})

const SAMPLE_PASTE_TEXT = `1. Which hook is used for side effects in React?
A) useState
B) useEffect
C) useMemo
D) useRef

2. What does HTTP stand for?
A) HyperText Transfer Protocol   B) High Text Transfer Protocol
C) Hyperlink Text Process        D) Hyper Tool Transfer Path`

const applyAdminDenseRank = (list: RankedStudent[]): RankedStudent[] => {
  let rank = 0
  let prevScore: number | null = null
  return list.map(item => {
    if (prevScore === null || item.total_score !== prevScore) {
      rank += 1
      prevScore = item.total_score
    }
    return { ...item, rank }
  })
}

export default function AdminDashboard() {
  const navigate = useNavigate()
  const [activeTabIdx, setActiveTabIdx] = useState(0)
  const [profile, setProfile] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  // Stats
  const [stats, setStats] = useState({ students: 0, quizzes: 0 })
  const [leaderboard, setLeaderboard] = useState<RankedStudent[]>([])
  const [weeklyParticipants, setWeeklyParticipants] = useState<AdminWeeklyParticipant[]>([])
  const [latestQuizTitles, setLatestQuizTitles] = useState<string[]>([])
  const [latestQuizResetWaiting, setLatestQuizResetWaiting] = useState(false)
  const [activeLiveQuizTitle, setActiveLiveQuizTitle] = useState('')
  const [loadingWeeklyParticipants, setLoadingWeeklyParticipants] = useState(false)
  const [weeklyParticipantSearch, setWeeklyParticipantSearch] = useState('')
  const [weeklyParticipantsTopOnly, setWeeklyParticipantsTopOnly] = useState(false)
  const [allRanked, setAllRanked] = useState<RankedStudent[]>([])
  const [showAllLeaderboard, setShowAllLeaderboard] = useState(false)

  // Quiz Creator Form
  const [qTitle, setQTitle] = useState('')
  const [durationMinutes, setDurationMinutes] = useState<number>(8)
  const [scheduledDate, setScheduledDate] = useState<string>(() => getISTDateOffset(0))
  const [publishLive, setPublishLive] = useState<boolean>(true)
  const [questionList, setQuestionList] = useState<QuestionDraft[]>([createEmptyQuestion()])
  const [creatingQuiz, setCreatingQuiz] = useState(false)

  // Smart Bulk Paste & Auto-Align
  const [rawPasteText, setRawPasteText] = useState('')
  const [parsedPreview, setParsedPreview] = useState<ParsedQuestion[]>([])

  // Existing Quizzes & 3-Day Schedule Manager
  const [existingQuizzes, setExistingQuizzes] = useState<AdminQuizSummary[]>([])
  const [loadingExistingQuizzes, setLoadingExistingQuizzes] = useState(false)
  const [missingScheduleColumn, setMissingScheduleColumn] = useState(false)
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null)

  // Community Broadcast
  const [broadcastMsg, setBroadcastMsg] = useState('')
  const [broadcasting, setBroadcasting] = useState(false)
  const [recentMsgs, setRecentMsgs] = useState<any[]>([])
  const [broadcastReactions, setBroadcastReactions] = useState<ReactionsByMessage>({})
  const [reactionsFallback, setReactionsFallback] = useState(false)
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null)

  // Daily Post-Quiz End Popup
  const [popupTitle, setPopupTitle] = useState('Reminder')
  const [popupMessage, setPopupMessage] = useState('')
  const [popupLinkUrl, setPopupLinkUrl] = useState('')
  const [savingPopup, setSavingPopup] = useState(false)
  const [popupFallback, setPopupFallback] = useState(false)
  const [showPopupPreview, setShowPopupPreview] = useState(false)

  // User Management Quick Actions & All Students Bonus Points
  const [targetEmail, setTargetEmail] = useState('')
  const [userActionLoading, setUserActionLoading] = useState(false)
  const [allStudents, setAllStudents] = useState<StudentWithScores[]>([])
  const [loadingStudents, setLoadingStudents] = useState(false)
  const [awardingId, setAwardingId] = useState<string | null>(null)
  const [rankedSearch, setRankedSearch] = useState('')
  const [studentSearch, setStudentSearch] = useState('')
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<string | null>(null)
  const [deletingStudentId, setDeletingStudentId] = useState<string | null>(null)
  const [customBonusMap, setCustomBonusMap] = useState<Record<string, { points: string; reason: string }>>({})
  const [selectedStudentDetail, setSelectedStudentDetail] = useState<StudentAdminDetail | null>(null)
  const [selectedStudentRank, setSelectedStudentRank] = useState<number | null>(null)
  const [loadingStudentDetail, setLoadingStudentDetail] = useState(false)
  const [copiedDetailField, setCopiedDetailField] = useState<string | null>(null)
  const [selectedReportWeekOffset, setSelectedReportWeekOffset] = useState(0)
  const [showAllReportUsers, setShowAllReportUsers] = useState(false)
  const [copiedWeeklyReport, setCopiedWeeklyReport] = useState(false)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const navItems: (NavItem & { tabId: AdminTab })[] = [
    { label: 'Overview', icon: Home, tabId: 'overview' },
    { label: 'Quizzes', icon: Zap, tabId: 'quizzes' },
    { label: 'Broadcast', icon: MessageSquare, tabId: 'broadcast' },
    { label: 'Users', icon: Users, tabId: 'users' },
    { label: 'Settings', icon: Settings, tabId: 'settings' },
  ]

  const currentTab = navItems[activeTabIdx]?.tabId || 'overview'

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text })
    setTimeout(() => setToast(null), 3500)
  }

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        navigate('/admin/login')
        return
      }

      let { data: prof } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle()

      if (user.email === 'support@skillflowlearn.com' && !prof) {
        await supabase.from('profiles').upsert(
          {
            id: user.id,
            email: user.email,
            role: 'admin',
            name: user.user_metadata?.full_name || user.user_metadata?.name || 'Admin',
          },
          { onConflict: 'id' }
        )
        prof = { id: user.id, email: user.email, name: 'Admin', role: 'admin' }
      }

      setProfile(prof || { id: user.id, email: user.email, name: 'Admin', role: 'admin' })

      // Fetch Stats & Leaderboard + Latest 3 Quizzes Participants + Daily Post-Quiz Popup
      const [{ count: studentCount }, { count: quizCount }, lbData, latestRes, { data: msgs }, popupRes] = await Promise.all([
        supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'student'),
        supabase.from('quizzes').select('*', { count: 'exact', head: true }),
        getLeaderboard(),
        getAdminLatestQuizParticipants().catch(() => ({
          participants: [] as AdminWeeklyParticipant[],
          quizTitles: [] as string[],
          quizCount: 0,
          isResetWaiting: false,
          activeLiveQuizTitle: '',
        })),
        supabase
          .from('community_messages')
          .select('*')
          .not('message', 'like', `${POPUP_SYNC_PREFIX}%`)
          .order('created_at', { ascending: false })
          .limit(10),
        fetchTodayQuizEndPopup().catch(() => ({ config: null, usingFallback: false })),
      ])

      const denseRanked = applyAdminDenseRank(lbData.allRanked)
      setStats({ students: studentCount || 0, quizzes: quizCount || 0 })
      setLeaderboard(denseRanked.slice(0, 10))
      setWeeklyParticipants(latestRes.participants)
      setLatestQuizTitles(latestRes.quizTitles)
      setLatestQuizResetWaiting(latestRes.isResetWaiting)
      setActiveLiveQuizTitle(latestRes.activeLiveQuizTitle)
      setAllRanked(denseRanked)
      const msgsList = (msgs || []).filter((m: any) => !isPopupSyncMessage(m.message))
      setRecentMsgs(msgsList)
      if (popupRes?.config) {
        setPopupTitle(popupRes.config.title || 'Reminder')
        setPopupMessage(popupRes.config.message || '')
        setPopupLinkUrl(popupRes.config.link_url || '')
      }
      setPopupFallback(Boolean(popupRes?.usingFallback))
      if (msgsList.length > 0) {
        const reactRes = await fetchCommunityReactions(
          msgsList.map((m: any) => m.id),
          user.id,
          prof?.name || 'Admin'
        )
        setBroadcastReactions(reactRes.map)
        setReactionsFallback(reactRes.usingFallback)
      }

      setLoading(false)
    }

    init()
  }, [navigate])

  const refreshWeeklyParticipants = useCallback(async () => {
    setLoadingWeeklyParticipants(true)
    try {
      const res = await getAdminLatestQuizParticipants()
      setWeeklyParticipants(res.participants)
      setLatestQuizTitles(res.quizTitles)
      setLatestQuizResetWaiting(res.isResetWaiting)
      setActiveLiveQuizTitle(res.activeLiveQuizTitle)
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load latest quiz participants.')
    } finally {
      setLoadingWeeklyParticipants(false)
    }
  }, [])

  const refreshAdminLeaderboard = useCallback(async () => {
    const [{ count: studentCount }, lbData, latestRes] = await Promise.all([
      supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'student'),
      getLeaderboard(),
      getAdminLatestQuizParticipants().catch(() => ({
        participants: [] as AdminWeeklyParticipant[],
        quizTitles: [] as string[],
        quizCount: 0,
        isResetWaiting: false,
        activeLiveQuizTitle: '',
      })),
    ])
    const denseRanked = applyAdminDenseRank(lbData.allRanked)
    setStats(prev => ({ ...prev, students: studentCount ?? prev.students }))
    setLeaderboard(denseRanked.slice(0, 10))
    setWeeklyParticipants(latestRes.participants)
    setLatestQuizTitles(latestRes.quizTitles)
    setLatestQuizResetWaiting(latestRes.isResetWaiting)
    setActiveLiveQuizTitle(latestRes.activeLiveQuizTitle)
    setAllRanked(denseRanked)
  }, [])

  const loadAllStudents = useCallback(async () => {
    setLoadingStudents(true)
    try {
      const list = await getAllStudentsWithScores()
      setAllStudents(list)
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load students list.')
    } finally {
      setLoadingStudents(false)
    }
  }, [])

  const handleAwardBonus = async (student: StudentWithScores, pts: number, reasonText: string) => {
    if (!pts || pts <= 0) return showToast('error', 'Points must be greater than 0.')
    const cleanReason = reasonText.trim() || 'Bonus Points'
    setAwardingId(student.id)
    try {
      const res = await awardBonusPoints(student.id, pts, cleanReason)
      showToast('success', `Awarded +${pts} pts to ${student.name} (${cleanReason}). New score: ${res.new_total_score}`)
      setCustomBonusMap(prev => ({ ...prev, [student.id]: { points: '', reason: '' } }))
      await Promise.all([loadAllStudents(), refreshAdminLeaderboard()])
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to award bonus points.')
    } finally {
      setAwardingId(null)
    }
  }

  const refreshBroadcastReactions = useCallback(async (msgIds: string[], userId?: string, userName?: string) => {
    if (msgIds.length === 0) return
    const reactRes = await fetchCommunityReactions(msgIds, userId, userName)
    setBroadcastReactions(reactRes.map)
    setReactionsFallback(reactRes.usingFallback)
  }, [])

  const loadExistingQuizzes = useCallback(async () => {
    setLoadingExistingQuizzes(true)
    try {
      const [res, { count: quizCount }] = await Promise.all([
        fetchAdminQuizzes(50),
        supabase.from('quizzes').select('*', { count: 'exact', head: true }),
      ])
      setExistingQuizzes(res.quizzes)
      setMissingScheduleColumn(res.missingScheduleColumn)
      if (typeof quizCount === 'number') {
        setStats(prev => ({ ...prev, quizzes: quizCount }))
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load existing quizzes.')
    } finally {
      setLoadingExistingQuizzes(false)
    }
  }, [])

  const handleAdminToggleReaction = async (
    messageId: string,
    emoji: string,
    currentlyReacted: boolean
  ) => {
    const userId = profile?.id
    if (!userId) return
    const adminName = profile?.name || 'Admin'
    setBroadcastReactions(prev =>
      applyOptimisticReaction(prev, messageId, emoji, currentlyReacted, userId, adminName)
    )
    await toggleCommunityReaction(messageId, userId, emoji, currentlyReacted, adminName)
  }

  useEffect(() => {
    if (currentTab === 'overview' && !loading) {
      refreshAdminLeaderboard()
    } else if (currentTab === 'quizzes' && !loading) {
      loadExistingQuizzes()
      refreshWeeklyParticipants()
    } else if ((currentTab === 'settings' || currentTab === 'users') && !loading) {
      loadAllStudents()
      if (currentTab === 'users') {
        refreshAdminLeaderboard()
      }
    } else if (currentTab === 'broadcast' && !loading) {
      if (recentMsgs.length > 0) {
        refreshBroadcastReactions(recentMsgs.map(m => m.id), profile?.id, profile?.name || 'Admin')
      }
      fetchTodayQuizEndPopup()
        .then(popupRes => {
          setPopupFallback(Boolean(popupRes?.usingFallback))
          if (popupRes?.config && !popupRes.usingFallback) {
            setPopupTitle(popupRes.config.title || 'Reminder')
            setPopupMessage(popupRes.config.message || '')
            setPopupLinkUrl(popupRes.config.link_url || '')
          }
        })
        .catch(() => {})
    }
  }, [currentTab, loading, refreshAdminLeaderboard, loadExistingQuizzes, refreshWeeklyParticipants, loadAllStudents, refreshBroadcastReactions, profile?.id, profile?.name])

  useEffect(() => {
    const channel = supabase
      .channel('admin-leaderboard-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          refreshAdminLeaderboard()
          if (currentTab === 'users' || currentTab === 'settings') {
            loadAllStudents()
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attempts' },
        () => {
          refreshAdminLeaderboard()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quizzes' },
        () => {
          refreshAdminLeaderboard()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bonus_points' },
        () => {
          refreshAdminLeaderboard()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'community_reactions' },
        () => {
          if (recentMsgs.length > 0) {
            refreshBroadcastReactions(recentMsgs.map(m => m.id), profile?.id)
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [refreshAdminLeaderboard, loadAllStudents, currentTab, refreshBroadcastReactions, recentMsgs, profile?.id])

  // Question Draft Helpers (1 to 30 questions)
  const handleAddQuestion = () => {
    if (questionList.length >= MAX_QUESTIONS_PER_QUIZ) {
      return showToast('error', `Maximum ${MAX_QUESTIONS_PER_QUIZ} questions allowed per quiz.`)
    }
    setQuestionList(prev => [...prev, createEmptyQuestion()])
  }

  const handleRemoveQuestion = (index: number) => {
    if (index === 0 || questionList.length <= 1) return
    setQuestionList(prev => prev.filter((_, i) => i !== index))
  }

  const handleQuestionTextChange = (index: number, value: string) => {
    setQuestionList(prev => prev.map((q, i) => (i === index ? { ...q, question_text: value } : q)))
  }

  const handleOptionChange = (qIndex: number, optIndex: number, value: string) => {
    setQuestionList(prev =>
      prev.map((q, i) => {
        if (i !== qIndex) return q
        const updatedOpts = [...q.options] as [string, string, string, string]
        updatedOpts[optIndex] = value
        return { ...q, options: updatedOpts }
      })
    )
  }

  const handleCorrectOptChange = (qIndex: number, optIndex: number) => {
    setQuestionList(prev => prev.map((q, i) => (i === qIndex ? { ...q, correct_option: optIndex } : q)))
  }

  // Smart Bulk Paste Handlers
  const handlePasteTextChange = (value: string) => {
    setRawPasteText(value)
    setParsedPreview(parsePastedQuestions(value))
  }

  const handlePreviewCorrectToggle = (qIndex: number, optIndex: number) => {
    setParsedPreview(prev =>
      prev.map((q, i) =>
        i === qIndex
          ? { ...q, correct_option: optIndex, answerDetected: true }
          : q
      )
    )
  }

  const handleApplyAlignedQuestions = (mode: 'append' | 'replace') => {
    if (parsedPreview.length === 0) return

    const hasExistingContent = questionList.some(
      q => q.question_text.trim() !== '' || q.options.some(o => o.trim() !== '')
    )

    const shouldReplace = mode === 'replace' || !hasExistingContent
    const existingCount = shouldReplace ? 0 : questionList.length
    const availableSlots = MAX_QUESTIONS_PER_QUIZ - existingCount

    if (availableSlots <= 0) {
      return showToast('error', `Maximum ${MAX_QUESTIONS_PER_QUIZ} questions reached. Remove some or use Replace All.`)
    }

    const itemsToAdd = parsedPreview.slice(0, availableSlots).map<QuestionDraft>(p => ({
      question_text: p.question_text,
      options: [...p.options] as [string, string, string, string],
      correct_option: p.correct_option,
    }))

    if (shouldReplace) {
      setQuestionList(itemsToAdd)
    } else {
      setQuestionList(prev => [...prev, ...itemsToAdd])
    }

    const untickedCount = itemsToAdd.filter(q => q.correct_option === null).length
    if (parsedPreview.length > availableSlots) {
      showToast(
        'success',
        `Aligned ${itemsToAdd.length} of ${parsedPreview.length} questions (${MAX_QUESTIONS_PER_QUIZ} max limit).`
      )
    } else if (untickedCount > 0) {
      showToast(
        'success',
        `Aligned ${itemsToAdd.length} question${itemsToAdd.length > 1 ? 's' : ''}! Tick the correct answer${untickedCount > 1 ? 's' : ''} below.`
      )
    } else {
      showToast(
        'success',
        `Aligned ${itemsToAdd.length} question${itemsToAdd.length > 1 ? 's' : ''} with answers ready!`
      )
    }

    setRawPasteText('')
    setParsedPreview([])
  }

  // Create / Schedule Quiz (Batch insert quiz + all questions)
  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!qTitle.trim()) return showToast('error', 'Quiz Title is required.')
    const parsedDuration = Number(durationMinutes)
    if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 180) {
      return showToast('error', 'Timer duration must be between 1 and 180 minutes.')
    }

    for (let i = 0; i < questionList.length; i++) {
      const q = questionList[i]
      if (!q.question_text.trim()) {
        return showToast('error', `Question ${i + 1}: Question text is required.`)
      }
      if (q.options.some(o => !o.trim())) {
        return showToast('error', `Question ${i + 1}: All 4 options must be filled.`)
      }
      if (q.correct_option === null || q.correct_option < 0 || q.correct_option > 3) {
        return showToast('error', `Question ${i + 1}: Please tick the correct option.`)
      }
    }

    const todayIST = getISTDateOffset(0)
    setCreatingQuiz(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const res = await createScheduledQuiz({
        title: qTitle,
        duration_minutes: parsedDuration,
        scheduled_date: scheduledDate,
        is_active: publishLive,
        user_id: user?.id,
        questions: questionList.map(q => ({
          question_text: q.question_text,
          options: q.options,
          correct_option: q.correct_option as number,
        })),
      })

      if (res.missingScheduleColumn) {
        setMissingScheduleColumn(true)
      }

      const qCountLabel = `${questionList.length} question${questionList.length > 1 ? 's' : ''}`
      if (!publishLive) {
        showToast('success', `Saved as Draft for ${formatISTDateLabel(scheduledDate)} (${qCountLabel})!`)
      } else if (scheduledDate > todayIST) {
        showToast('success', `Scheduled Auto-Live for ${formatISTDateLabel(scheduledDate)} (${qCountLabel})!`)
      } else {
        showToast('success', `Quiz is LIVE today with ${qCountLabel}!`)
      }

      setQTitle('')
      setDurationMinutes(8)
      setScheduledDate(todayIST)
      setPublishLive(true)
      setQuestionList([createEmptyQuestion()])
      setStats(prev => ({ ...prev, quizzes: prev.quizzes + 1 }))
      await Promise.all([loadExistingQuizzes(), refreshAdminLeaderboard()])
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to publish quiz.')
    } finally {
      setCreatingQuiz(false)
    }
  }

  // Broadcast Message
  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!broadcastMsg.trim()) return

    setBroadcasting(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { data: inserted, error } = await supabase.from('community_messages').insert({
        sender_id: user?.id,
        message: broadcastMsg.trim(),
      }).select('*').single()

      if (error) throw error

      showToast('success', 'Announcement broadcast to all students.')
      setBroadcastMsg('')
      if (inserted) setRecentMsgs(prev => [inserted, ...prev])
    } catch (err: any) {
      showToast('error', err?.message || 'Broadcast failed.')
    } finally {
      setBroadcasting(false)
    }
  }

  // Delete Broadcast Message
  const handleDeleteBroadcast = async (msgId: string) => {
    setDeletingMsgId(msgId)
    try {
      const { data: deletedRows, error } = await supabase
        .from('community_messages')
        .delete()
        .eq('id', msgId)
        .select('id')

      if (error) throw error
      if (!deletedRows || deletedRows.length === 0) {
        throw new Error('Delete blocked by database policy. Run 008_admin_delete_policies.sql in Supabase.')
      }

      setRecentMsgs(prev => prev.filter(m => m.id !== msgId))
      showToast('success', 'Broadcast message deleted.')
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to delete broadcast.')
    } finally {
      setDeletingMsgId(null)
    }
  }

  // Save Daily Post-Quiz End Popup
  const handleSaveQuizEndPopup = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingPopup(true)
    try {
      const authUserId =
        profile?.id || (await supabase.auth.getUser()).data.user?.id || undefined
      const res = await saveTodayQuizEndPopup({
        title: popupTitle,
        message: popupMessage,
        link_url: popupLinkUrl,
        userId: authUserId,
      })
      setPopupLinkUrl(res.config?.link_url || '')
      setPopupFallback(res.usingFallback)
      if (res.usingFallback) {
        showToast(
          'error',
          'Database sync failed — saved locally only. Please run 011_quiz_end_popup.sql in Supabase so all students see it.'
        )
      } else {
        showToast(
          'success',
          res.config
            ? "Today's post-quiz popup saved! Students will see it once when their exam ends."
            : 'No message set for today — no popup will show after exam.'
        )
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to save post-quiz popup.')
    } finally {
      setSavingPopup(false)
    }
  }

  const handleClearQuizEndPopup = async () => {
    setSavingPopup(true)
    try {
      const authUserId =
        profile?.id || (await supabase.auth.getUser()).data.user?.id || undefined
      const res = await clearTodayQuizEndPopup(authUserId)
      setPopupTitle('Reminder')
      setPopupMessage('')
      setPopupLinkUrl('')
      setPopupFallback(res.usingFallback)
      showToast('success', "Today's post-quiz popup cleared. No popup will show after exam.")
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to clear popup.')
    } finally {
      setSavingPopup(false)
    }
  }

  // Delete Student User
  const handleDeleteStudent = async (student: StudentWithScores) => {
    setDeletingStudentId(student.id)
    try {
      await deleteStudentAccount(student.id)
      setAllStudents(prev => prev.filter(s => s.id !== student.id))
      setConfirmDeleteStudentId(null)
      showToast('success', `Deleted user ${student.name}.`)
      await refreshAdminLeaderboard()
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to delete user.')
    } finally {
      setDeletingStudentId(null)
    }
  }

  // Make Admin
  const handleMakeAdmin = async () => {
    if (!targetEmail.trim()) return
    setUserActionLoading(true)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ role: 'admin' })
        .eq('email', targetEmail.trim().toLowerCase())

      if (error) throw error
      showToast('success', `${targetEmail} promoted to Admin.`)
      setTargetEmail('')
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update role.')
    } finally {
      setUserActionLoading(false)
    }
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    navigate('/admin/login')
  }

  const handleOpenStudentDetail = async (seed: {
    id: string
    name?: string
    email?: string
    phone?: string
    age?: number | null
    college?: string
    created_at?: string | null
    total_score?: number
    bonus_total?: number
    rank?: number
  }) => {
    const cached = allStudents.find(s => s.id === seed.id)
    const rankedMatch = allRanked.find(r => r.id === seed.id)
    setSelectedStudentRank(seed.rank ?? rankedMatch?.rank ?? null)
    setSelectedStudentDetail({
      id: seed.id,
      name: seed.name || cached?.name || 'Student',
      email: seed.email || cached?.email || '',
      phone: seed.phone ?? cached?.phone ?? '',
      age: seed.age ?? cached?.age ?? null,
      college: seed.college ?? cached?.college ?? '',
      total_score: seed.total_score ?? cached?.total_score ?? 0,
      created_at: seed.created_at ?? cached?.created_at ?? null,
      bonus_total: seed.bonus_total ?? cached?.bonus_total ?? 0,
      bonuses: [],
      attempts: [],
    })
    setLoadingStudentDetail(true)
    try {
      const full = await fetchStudentAdminDetails(seed.id)
      setSelectedStudentDetail(full)
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load full student details.')
    } finally {
      setLoadingStudentDetail(false)
    }
  }

  const handleCopyDetailValue = async (field: string, value: string) => {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopiedDetailField(field)
      setTimeout(() => setCopiedDetailField(null), 1800)
    } catch {
      showToast('error', 'Unable to copy to clipboard.')
    }
  }

  const weeklyNewUsersReport = useMemo(
    () => buildWeeklyNewUsersReport(allStudents, 8),
    [allStudents]
  )

  const handleCopyWeeklyReport = async (bucket: WeeklyNewUsersBucket) => {
    try {
      const text = formatWeeklyNewUsersText(bucket)
      await navigator.clipboard.writeText(text)
      setCopiedWeeklyReport(true)
      setTimeout(() => setCopiedWeeklyReport(false), 2000)
      showToast('success', `${bucket.label} report copied to clipboard.`)
    } catch {
      showToast('error', 'Unable to copy weekly report.')
    }
  }

  const handleDownloadWeeklyReportCsv = (bucket: WeeklyNewUsersBucket) => {
    const csv = formatWeeklyNewUsersCsv(bucket, {
      totalStudents: weeklyNewUsersReport.totalStudents,
      todayCount: weeklyNewUsersReport.todayCount,
    })
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `skillflow-new-users-${bucket.startDateStr}-to-${bucket.endDateStr}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    showToast('success', `Downloaded ${bucket.label} CSV report.`)
  }

  const renderWeeklyNewUsersCard = () => {
    const selectedBucket =
      weeklyNewUsersReport.weeks.find(w => w.weekOffset === selectedReportWeekOffset) ||
      weeklyNewUsersReport.weeks[0]

    if (!selectedBucket) return null

    const maxDayCount = Math.max(1, ...selectedBucket.dailyCounts.map(d => d.count))
    const visibleUsers = showAllReportUsers
      ? selectedBucket.users
      : selectedBucket.users.slice(0, 5)
    const wowDelta = weeklyNewUsersReport.weekOverWeekDelta

    return (
      <div className="rounded-xl bg-[#439775]/15 border border-[#439775]/20 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out p-6 flex flex-col gap-4">
        {/* Card Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <span className="-rotate-1 w-fit px-4 py-1.5 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold inline-flex items-center gap-2">
              <BarChart3 className="w-3.5 h-3.5 text-[#36D399]" />
              Weekly New Users Report
            </span>
            <p className="text-xs text-[#222222]/70 font-medium mt-1">
              Track new user logins &amp; registrations week by week (IST Mon–Sun)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleCopyWeeklyReport(selectedBucket)}
              className="px-3 py-1.5 rounded-full bg-white/90 hover:bg-white text-[#0A0A0A] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
            >
              {copiedWeeklyReport ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#439775]" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#454ADE]" /> Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleDownloadWeeklyReportCsv(selectedBucket)}
              className="px-3 py-1.5 rounded-full bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[#FFF07C]" /> Export CSV
            </button>
          </div>
        </div>

        {/* Top KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-white/90 p-3.5 flex flex-col justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#222222]/55">
              This Week
            </span>
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-2xl font-bold text-[#0A0A0A]">
                {weeklyNewUsersReport.thisWeekCount}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  wowDelta > 0
                    ? 'bg-[#439775]/15 text-[#2c6e53]'
                    : wowDelta < 0
                    ? 'bg-[#FF0F67]/15 text-[#FF0F67]'
                    : 'bg-[#f0f0f0] text-[#222222]/65'
                }`}
              >
                {wowDelta > 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : wowDelta < 0 ? (
                  <TrendingDown className="w-3 h-3" />
                ) : null}
                {wowDelta >= 0 ? `+${wowDelta}` : wowDelta}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-white/90 p-3.5 flex flex-col justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#222222]/55">
              Today (IST)
            </span>
            <span className="text-2xl font-bold text-[#454ADE]">
              {weeklyNewUsersReport.todayCount}
            </span>
          </div>

          <div className="rounded-xl bg-white/90 p-3.5 flex flex-col justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#222222]/55">
              Last Week
            </span>
            <span className="text-2xl font-bold text-[#0A0A0A]">
              {weeklyNewUsersReport.lastWeekCount}
            </span>
          </div>

          <div className="rounded-xl bg-white/90 p-3.5 flex flex-col justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#222222]/55">
              All Time
            </span>
            <span className="text-2xl font-bold text-[#0A0A0A]">
              {weeklyNewUsersReport.totalStudents}
            </span>
          </div>
        </div>

        {/* Week Selector Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {weeklyNewUsersReport.weeks.map(week => {
            const isSelected = week.weekOffset === selectedBucket.weekOffset
            return (
              <button
                key={week.weekOffset}
                type="button"
                onClick={() => {
                  setSelectedReportWeekOffset(week.weekOffset)
                  setShowAllReportUsers(false)
                }}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#0A0A0A] text-white shadow-xs'
                    : 'bg-white/80 hover:bg-white text-[#0A0A0A] border border-[#0A0A0A]/10'
                }`}
              >
                <span>{week.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    isSelected
                      ? 'bg-[#36D399] text-[#0A0A0A]'
                      : 'bg-[#439775]/15 text-[#2c6e53]'
                  }`}
                >
                  {week.count}
                </span>
              </button>
            )
          })}
        </div>

        {/* Selected Week Daily Breakdown (Mon - Sun) */}
        <div className="rounded-xl bg-white/85 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-[#439775]" />
              <span className="text-xs font-bold text-[#0A0A0A]">
                {selectedBucket.label} ({selectedBucket.dateRangeLabel})
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[#222222]/70">
              {selectedBucket.count} new user{selectedBucket.count === 1 ? '' : 's'}
              {' • '}
              <span
                className={
                  selectedBucket.deltaFromPrev > 0
                    ? 'text-[#2c6e53] font-bold'
                    : selectedBucket.deltaFromPrev < 0
                    ? 'text-[#FF0F67] font-bold'
                    : 'text-[#222222]/60 font-bold'
                }
              >
                {selectedBucket.deltaFromPrev >= 0
                  ? `+${selectedBucket.deltaFromPrev}`
                  : selectedBucket.deltaFromPrev}{' '}
                vs prev week ({selectedBucket.prevWeekCount})
              </span>
            </span>
          </div>

          <div className="grid grid-cols-7 gap-1.5 pt-1">
            {selectedBucket.dailyCounts.map(day => {
              const barPct = day.count > 0 ? Math.max(18, Math.round((day.count / maxDayCount) * 100)) : 8
              return (
                <div
                  key={day.dateStr}
                  className={`rounded-lg p-2 flex flex-col items-center justify-between gap-1.5 ${
                    day.isToday
                      ? 'bg-[#454ADE]/10 ring-1 ring-[#454ADE]/40'
                      : 'bg-[#f6f6f6]'
                  }`}
                >
                  <span
                    className={`text-xs font-bold ${
                      day.count > 0 ? 'text-[#0A0A0A]' : 'text-[#222222]/35'
                    }`}
                  >
                    {day.count}
                  </span>
                  <div className="w-full h-12 flex items-end justify-center">
                    <div
                      style={{ height: `${barPct}%` }}
                      className={`w-3.5 sm:w-4 rounded-t-md transition-all duration-300 ${
                        day.count === 0
                          ? 'bg-[#0A0A0A]/10'
                          : day.isToday
                          ? 'bg-[#454ADE]'
                          : 'bg-[#439775]'
                      }`}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <div className="text-[10px] font-bold text-[#0A0A0A]">{day.dayShort}</div>
                    <div className="text-[9px] font-medium text-[#222222]/55">
                      {day.dateLabel}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* New Users List for Selected Week */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#222222]/65">
              New Users in {selectedBucket.label} ({selectedBucket.users.length})
            </h4>
            {selectedBucket.users.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllReportUsers(prev => !prev)}
                className="text-[11px] font-semibold text-[#454ADE] hover:underline cursor-pointer"
              >
                {showAllReportUsers
                  ? 'Show less'
                  : `View all (${selectedBucket.users.length})`}
              </button>
            )}
          </div>

          {loadingStudents && allStudents.length === 0 ? (
            <div className="py-5 flex items-center justify-center gap-2 text-xs text-[#222222]/60 bg-white/70 rounded-xl">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading weekly user report...
            </div>
          ) : selectedBucket.users.length === 0 ? (
            <p className="text-xs text-[#222222]/60 text-center py-4 bg-white/75 rounded-xl">
              No new users logged in during {selectedBucket.label.toLowerCase()}.
            </p>
          ) : (
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
              {visibleUsers.map(student => (
                <button
                  key={student.id}
                  type="button"
                  onClick={() => handleOpenStudentDetail(student)}
                  className="w-full text-left p-3 rounded-xl bg-white/85 hover:bg-white transition-all flex items-center justify-between gap-3 cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#439775]/15 text-[#2c6e53] flex items-center justify-center text-xs font-bold shrink-0">
                      {(student.name || 'S')[0].toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#0A0A0A] truncate">
                        {student.name || 'Student'}
                      </p>
                      <p className="text-[11px] text-[#222222]/60 truncate">
                        {student.email}
                        {student.college ? ` • ${student.college}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {student.created_at && (
                      <span className="text-[10px] font-semibold text-[#222222]/70 bg-[#f0f0f0] px-2.5 py-1 rounded-full">
                        {new Date(student.created_at).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 text-[#222222]/40 group-hover:text-[#0A0A0A] transition-colors" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  const handleDownloadWeeklyParticipantsCsv = () => {
    const csv = formatWeeklyParticipantsCsv(weeklyParticipants, latestQuizTitles)
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'skillflow-latest-3-quizzes-winners.csv'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    showToast('success', 'Downloaded latest 3 quizzes CSV.')
  }

  const renderWeeklyQuizParticipantsCard = () => {
    const query = weeklyParticipantSearch.trim().toLowerCase()
    const baseParticipants = weeklyParticipantsTopOnly
      ? weeklyParticipants.slice(0, 10)
      : weeklyParticipants
    const filteredParticipants = baseParticipants.filter(
      p =>
        !query ||
        p.name.toLowerCase().includes(query) ||
        p.email.toLowerCase().includes(query) ||
        p.student_id.toLowerCase().includes(query)
    )

    return (
      <div className="rounded-xl bg-[#FFF07C]/25 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="-rotate-2 px-4 py-1.5 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold inline-flex items-center gap-2">
              <Crown className="w-3.5 h-3.5 text-[#FFF07C]" />
              {weeklyParticipantsTopOnly ? 'Top 10 Quiz Winners' : 'Latest 3 Quizzes Participants'}
            </span>
            <span className="px-3 py-1 rounded-full bg-white text-[#0A0A0A] text-[11px] font-bold">
              {weeklyParticipants.length} {weeklyParticipants.length === 1 ? 'Student' : 'Students'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-3 py-1 rounded-full bg-white/85 text-[#0A0A0A] text-[11px] font-semibold">
              {latestQuizResetWaiting
                ? 'New Quiz Live • Winners Reset'
                : `Latest ${latestQuizTitles.length || 3} ${latestQuizTitles.length === 1 ? 'Quiz' : 'Quizzes'}`}
            </span>
            {weeklyParticipants.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadWeeklyParticipantsCsv}
                className="px-3 py-1 rounded-full bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Download className="w-3 h-3 text-[#FFF07C]" /> CSV
              </button>
            )}
          </div>
        </div>

        {latestQuizTitles.length > 0 && !latestQuizResetWaiting && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#222222]/75 font-medium">
            <span className="font-bold text-[#0A0A0A]">Included:</span>
            {latestQuizTitles.map((title, idx) => (
              <span
                key={`${title}-${idx}`}
                className="px-2.5 py-0.5 rounded-full bg-white/80 text-[#0A0A0A] font-semibold"
              >
                {title}
              </span>
            ))}
          </div>
        )}

        {/* All / Top 10 Winners Toggle + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setWeeklyParticipantsTopOnly(false)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                !weeklyParticipantsTopOnly
                  ? 'bg-[#439775] text-white shadow-xs'
                  : 'bg-white/85 hover:bg-white text-[#0A0A0A] border border-[#0A0A0A]/10'
              }`}
            >
              All ({weeklyParticipants.length})
            </button>
            <button
              type="button"
              onClick={() => setWeeklyParticipantsTopOnly(true)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                weeklyParticipantsTopOnly
                  ? 'bg-[#454ADE] text-white shadow-xs'
                  : 'bg-white/85 hover:bg-white text-[#0A0A0A] border border-[#0A0A0A]/10'
              }`}
            >
              Top 10 Winners
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#222222]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search name or email..."
              value={weeklyParticipantSearch}
              onChange={e => setWeeklyParticipantSearch(e.target.value)}
              className="w-full bg-white/90 rounded-full pl-8 pr-8 py-1.5 text-xs text-[#0A0A0A] placeholder-[#222222]/45 outline-none focus:ring-2 focus:ring-[#0A0A0A]/30"
            />
            {weeklyParticipantSearch && (
              <button
                type="button"
                onClick={() => setWeeklyParticipantSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#222222]/50 hover:text-[#0A0A0A] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* All Participants List (Dense Rank: 1, 1, 1 -> 2 -> 3) */}
        {loadingWeeklyParticipants ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#222222]/60 bg-white/70 rounded-xl">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading latest quiz participants...
          </div>
        ) : latestQuizResetWaiting ? (
          <div className="py-6 px-4 text-center bg-white/80 rounded-xl flex flex-col items-center gap-1.5">
            <span className="text-xs font-bold text-[#0A0A0A]">
              New quiz &ldquo;{activeLiveQuizTitle}&rdquo; is LIVE!
            </span>
            <span className="text-xs text-[#222222]/65">
              Winners reset — new rankings will appear as soon as students submit this quiz.
            </span>
          </div>
        ) : filteredParticipants.length === 0 ? (
          <p className="text-xs text-[#222222]/60 py-4 text-center bg-white/70 rounded-xl">
            {query
              ? `No participant matched "${weeklyParticipantSearch.trim()}".`
              : 'No students attempted the latest quizzes yet.'}
          </p>
        ) : (
          <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
            {filteredParticipants.map(participant => (
              <button
                key={participant.student_id}
                type="button"
                onClick={() =>
                  handleOpenStudentDetail({
                    id: participant.student_id,
                    name: participant.name,
                    email: participant.email,
                    rank: participant.rank,
                  })
                }
                className="w-full text-left p-3.5 rounded-xl bg-white/85 hover:bg-white transition-all flex items-center justify-between gap-3 cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      participant.rank === 1
                        ? 'bg-[#0A0A0A] text-[#FFF07C]'
                        : participant.rank === 2
                        ? 'bg-[#0A0A0A]/85 text-white'
                        : participant.rank === 3
                        ? 'bg-[#439775] text-white'
                        : participant.rank <= 10
                        ? 'bg-[#454ADE] text-white'
                        : 'bg-[#f0f0f0] text-[#0A0A0A]'
                    }`}
                  >
                    #{participant.rank}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-[#0A0A0A] truncate">
                        {participant.name || 'Student'}
                      </p>
                      <span className="px-2 py-0.5 rounded-full bg-[#454ADE]/12 text-[#454ADE] text-[10px] font-bold shrink-0">
                        {participant.quizzes_attempted}{' '}
                        {participant.quizzes_attempted === 1 ? 'quiz' : 'quizzes'}
                      </span>
                    </div>
                    <p className="text-xs text-[#222222]/65 font-medium truncate">
                      {participant.email ? `${participant.email} • ` : ''}
                      <span className="font-mono">
                        ID: {participant.student_id.slice(0, 8).toUpperCase()}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span className="text-sm font-bold text-[#439775] block">
                      {participant.weekly_score} pts
                    </span>
                    {participant.bonus_score > 0 && (
                      <span className="text-[10px] font-semibold text-[#222222]/55 block">
                        {participant.quiz_score} quiz + {participant.bonus_score} bonus
                      </span>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#222222]/40 group-hover:text-[#0A0A0A] transition-colors" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#03060f] text-white flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-amber-500 animate-spin" />
        <p className="text-xs text-neutral-400 font-mono">Loading Administrator Panel...</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-white text-[#0A0A0A] flex flex-col font-sans select-none overflow-x-hidden">
      {/* Toast Notification */}
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-full flex items-center gap-2.5 text-xs font-semibold shadow-xl ${
            toast.type === 'success'
              ? 'bg-[#0A0A0A] text-white'
              : 'bg-[#FF0F67] text-white'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-[#36D399]" /> : <AlertCircle className="w-4 h-4 text-white" />}
          <span>{toast.text}</span>
        </motion.div>
      )}

      {/* Top Header */}
      <header className="w-full border-b border-[#0A0A0A]/10 bg-white/90 backdrop-blur-xl sticky top-0 z-40 px-4 md:px-8 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#0A0A0A] flex items-center justify-center font-bold text-white shadow-sm">
            A
          </div>
          <div>
            <span className="text-[10px] md:text-[11px] font-bold tracking-widest uppercase text-[#454ADE] block">
              SkillFlow Authority
            </span>
            <h1 className="text-base md:text-lg font-bold font-['Space_Grotesk'] text-[#0A0A0A] leading-tight">
              Admin Portal
            </h1>
          </div>
        </div>

        {/* Laptop Dynamic Slide Pill Navbar */}
        <div className="hidden md:flex items-center">
          <BottomNavBar
            items={navItems}
            activeIndex={activeTabIdx}
            onChange={setActiveTabIdx}
          />
        </div>

        <button
          onClick={handleLogout}
          className="hidden md:inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#FF0F67]/15 hover:bg-[#FF0F67]/25 text-[#FF0F67] text-xs font-semibold transition-all cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" /> Logout
        </button>
      </header>

      {/* Main Responsive Body */}
      <main className="flex-1 w-full max-w-lg md:max-w-5xl lg:max-w-6xl mx-auto px-3 sm:px-4 md:px-8 py-4 sm:py-6 pb-24 md:pb-12">
        <AnimatePresence mode="wait">

          {/* TAB 1: OVERVIEW */}
          {currentTab === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex flex-col gap-6"
            >
              {/* Intro Banner */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-2">
                <div>
                  <span className="-rotate-2 inline-block px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-[11px] font-semibold uppercase tracking-wider mb-3">
                    Admin Console
                  </span>
                  <h2 className="text-3xl sm:text-4xl font-semibold text-[#0A0A0A] leading-tight">
                    System Overview
                  </h2>
                </div>
                <p className="text-xs md:text-sm font-medium text-[#222222]/60 max-w-sm">
                  Managing live skill contests, student scores, rankings, and community broadcasts.
                </p>
              </div>

              {/* Pastel Bento Stats Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="rounded-xl p-5 bg-[#439775]/20 hover:scale-105 hover:rotate-2 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out flex flex-col justify-between gap-3 min-h-[140px]">
                  <span className="-rotate-2 w-fit px-3 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-[11px] font-semibold">
                    Total Students
                  </span>
                  <div className="text-3xl sm:text-4xl font-bold text-[#0A0A0A]">{stats.students}</div>
                </div>

                <div className="rounded-xl p-5 bg-[#454ADE]/20 hover:scale-105 hover:-rotate-2 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out flex flex-col justify-between gap-3 min-h-[140px]">
                  <span className="rotate-2 w-fit px-3 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-[11px] font-semibold">
                    Live Quizzes
                  </span>
                  <div className="text-3xl sm:text-4xl font-bold text-[#0A0A0A]">{stats.quizzes}</div>
                </div>

                <div className="rounded-xl p-5 bg-[#FFF07C]/25 hover:scale-105 hover:rotate-3 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out flex flex-col justify-between gap-3 min-h-[140px]">
                  <span className="-rotate-3 w-fit px-3 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-[11px] font-semibold">
                    System Status
                  </span>
                  <div className="text-xl font-bold text-[#439775]">Active</div>
                </div>

                <div className="rounded-xl p-5 bg-[#FF0F67]/20 hover:scale-105 hover:-rotate-3 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out flex flex-col justify-between gap-3 min-h-[140px]">
                  <span className="rotate-3 w-fit px-3 py-1 rounded-full bg-white/85 text-[#0A0A0A] text-[11px] font-semibold">
                    Admin Account
                  </span>
                  <div className="text-xs font-mono font-semibold text-[#0A0A0A] truncate">{profile?.email}</div>
                </div>
              </div>

              {/* All Weekly Quiz Participants & Points */}
              {renderWeeklyQuizParticipantsCard()}

              {/* Leaderboard */}
              <div className="rounded-xl bg-[#454ADE]/15 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out p-6 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="-rotate-2 px-4 py-1.5 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold inline-flex items-center gap-2">
                      <Trophy className="w-3.5 h-3.5 text-[#FFF07C]" />
                      Top 10 Performing Students
                    </span>
                  </div>

                  {allRanked.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setShowAllLeaderboard(prev => !prev)}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/85 hover:bg-white text-xs font-semibold text-[#0A0A0A] cursor-pointer transition-colors shadow-sm"
                    >
                      {showAllLeaderboard ? (
                        <>Hide All <ChevronUp className="w-3.5 h-3.5" /></>
                      ) : (
                        <>View All ({allRanked.length}) <ChevronDown className="w-3.5 h-3.5" /></>
                      )}
                    </button>
                  )}
                </div>

                <div className="flex flex-col gap-2.5">
                  {leaderboard.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleOpenStudentDetail(item)}
                      className="w-full text-left p-3.5 rounded-xl bg-white/80 hover:bg-white transition-all flex items-center justify-between cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#0A0A0A]/90 text-white flex items-center justify-center text-xs font-bold shrink-0">
                          #{item.rank}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0A0A0A] truncate">{item.name || 'Student'}</p>
                          <p className="text-xs text-[#222222]/60 font-medium">Rank #{item.rank} • Tap for details</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-[#454ADE]">{item.total_score} pts</span>
                        <ChevronRight className="w-4 h-4 text-[#222222]/40 group-hover:text-[#0A0A0A] transition-colors" />
                      </div>
                    </button>
                  ))}
                  {leaderboard.length === 0 && <p className="text-xs text-[#222222]/60 py-3 text-center">No scores yet.</p>}
                </div>

                {/* Expandable Full Ranked Student List */}
                <AnimatePresence>
                  {showAllLeaderboard && allRanked.length > 0 && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden border-t border-[#0A0A0A]/10 pt-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#222222]/60">
                          All Ranked Students ({allRanked.length})
                        </h4>
                        <div className="relative w-full sm:w-64">
                          <Search className="w-3.5 h-3.5 text-[#222222]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            placeholder="Search student..."
                            value={rankedSearch}
                            onChange={e => setRankedSearch(e.target.value)}
                            className="w-full bg-white/85 rounded-full pl-8 pr-8 py-1.5 text-xs text-[#0A0A0A] placeholder-[#222222]/45 outline-none focus:ring-2 focus:ring-[#454ADE]"
                          />
                          {rankedSearch && (
                            <button
                              type="button"
                              onClick={() => setRankedSearch('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#222222]/50 hover:text-[#0A0A0A] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 max-h-80 overflow-y-auto pr-1">
                        {allRanked
                          .filter(s =>
                            !rankedSearch.trim() ||
                            s.name.toLowerCase().includes(rankedSearch.trim().toLowerCase())
                          )
                          .map(student => (
                            <button
                              key={student.id}
                              type="button"
                              onClick={() => handleOpenStudentDetail(student)}
                              className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white/75 hover:bg-white transition-all flex items-center justify-between text-sm cursor-pointer group"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="w-8 text-xs font-mono font-bold text-[#454ADE] shrink-0">#{student.rank}</span>
                                <span className="text-[#0A0A0A] font-semibold truncate">{student.name}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-bold text-[#439775]">{student.total_score} pts</span>
                                <ChevronRight className="w-4 h-4 text-[#222222]/40 group-hover:text-[#0A0A0A] transition-colors" />
                              </div>
                            </button>
                          ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}

          {/* TAB 2: QUIZZES */}
          {currentTab === 'quizzes' && (
            <motion.div
              key="quizzes"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex flex-col gap-6 max-w-2xl mx-auto pb-8"
            >
              {/* Create / Schedule New Quiz Section */}
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-semibold text-[#0A0A0A]">Create / Schedule Quiz</h2>
                    <p className="text-xs text-[#222222]/60 mt-1">
                      Add 1 to {MAX_QUESTIONS_PER_QUIZ} questions for Today or Next 3 Days (opens 6:00 PM IST)
                    </p>
                  </div>
                  <span className="-rotate-2 px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-bold shrink-0">
                    {questionList.length} / {MAX_QUESTIONS_PER_QUIZ} Qs
                  </span>
                </div>

                  <form onSubmit={handleCreateQuiz} className="flex flex-col gap-4">
                    {/* Quiz Metadata Card: Title + Timer Duration + 3-Day Schedule + Live Mode */}
                    <div className="rounded-xl p-5 bg-[#439775]/20 flex flex-col gap-4">
                      <div>
                        <label className="text-xs font-bold uppercase text-[#0A0A0A] block mb-2">Quiz Title</label>
                        <input
                          className="w-full bg-white/85 rounded-xl px-4 py-3 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#439775]"
                          placeholder="e.g. Next.js & React Core Concepts"
                          value={qTitle}
                          onChange={e => setQTitle(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold uppercase text-[#0A0A0A] flex items-center gap-1.5 mb-2">
                          <Calendar className="w-3.5 h-3.5 text-[#439775]" />
                          Schedule Date (Today + Next 3 Days IST)
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {getNext3DaySlots().map(slot => {
                            const isSelected = scheduledDate === slot.dateStr
                            return (
                              <button
                                key={slot.dateStr}
                                type="button"
                                onClick={() => setScheduledDate(slot.dateStr)}
                                className={`px-3 py-2 rounded-xl text-left transition-all cursor-pointer border ${
                                  isSelected
                                    ? 'bg-[#0A0A0A] text-white border-[#0A0A0A] shadow-xs'
                                    : 'bg-white/85 hover:bg-white text-[#0A0A0A] border-[#0A0A0A]/10'
                                }`}
                              >
                                <div className="text-[11px] font-bold leading-tight">{slot.shortLabel}</div>
                                <div className={`text-[10px] mt-0.5 ${isSelected ? 'text-white/75' : 'text-[#222222]/60'}`}>
                                  {slot.displayDate}
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                        <div>
                          <label className="text-xs font-bold uppercase text-[#0A0A0A] flex items-center gap-1.5 mb-2">
                            <Clock className="w-3.5 h-3.5 text-[#439775]" />
                            Timer Duration (Minutes)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={180}
                            className="w-full bg-white/85 rounded-xl px-4 py-2.5 text-sm text-[#0A0A0A] outline-none focus:ring-2 focus:ring-[#439775]"
                            value={durationMinutes}
                            onChange={e => setDurationMinutes(Math.max(1, parseInt(e.target.value || '8', 10)))}
                          />
                          <p className="text-[11px] text-[#222222]/65 mt-1 font-medium">Default: 8 min. Auto-submits on timeout.</p>
                        </div>

                        <div>
                          <label className="text-xs font-bold uppercase text-[#0A0A0A] block mb-2">
                            Publish Mode
                          </label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setPublishLive(true)}
                              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold cursor-pointer transition-all border ${
                                publishLive
                                  ? 'bg-[#439775] text-white border-[#439775]'
                                  : 'bg-white/85 text-[#0A0A0A] border-[#0A0A0A]/10'
                              }`}
                            >
                              {scheduledDate > getISTDateOffset(0) ? 'Auto-Live at 6 PM' : 'Live Now'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPublishLive(false)}
                              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold cursor-pointer transition-all border ${
                                !publishLive
                                  ? 'bg-[#FFF07C] text-[#0A0A0A] border-[#0A0A0A]/25'
                                  : 'bg-white/85 text-[#0A0A0A] border-[#0A0A0A]/10'
                              }`}
                            >
                              Save as Draft
                            </button>
                          </div>
                          <p className="text-[11px] text-[#222222]/65 mt-1 font-medium">
                            {publishLive
                              ? scheduledDate > getISTDateOffset(0)
                                ? `Hidden today; goes live automatically on ${formatISTDateLabel(scheduledDate)}.`
                                : 'Students can see it immediately during today’s window.'
                              : 'Hidden from students until you click Go Live.'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Smart Paste & Auto-Align Section */}
                    <div className="rounded-xl p-5 bg-[#454ADE]/12 border border-[#454ADE]/20 flex flex-col gap-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="-rotate-1 px-3 py-1 rounded-full bg-[#454ADE] text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-sm">
                            <Sparkles className="w-3 h-3" />
                            Quick Paste &amp; Auto-Align
                          </span>
                          <span className="text-[11px] font-semibold text-[#222222]/65">
                            1 or multiple questions
                          </span>
                        </div>

                        {!rawPasteText.trim() ? (
                          <button
                            type="button"
                            onClick={() => handlePasteTextChange(SAMPLE_PASTE_TEXT)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/85 hover:bg-white text-[#454ADE] text-[11px] font-bold cursor-pointer transition-colors shadow-xs"
                          >
                            <ClipboardPaste className="w-3 h-3" />
                            Try Sample
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handlePasteTextChange('')}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/85 hover:bg-white text-[#FF0F67] text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Clear
                          </button>
                        )}
                      </div>

                      <p className="text-xs text-[#222222]/75 leading-relaxed">
                        Paste your full question(s) with options (A/B/C/D, 1/2/3/4, or plain lines) together below. It will auto-align every question &amp; option so you only have to tick the right answer!
                      </p>

                      <textarea
                        rows={5}
                        className="w-full bg-white rounded-xl px-4 py-3 text-xs sm:text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#454ADE] resize-y font-normal select-text"
                        placeholder={`Paste here... e.g.\nWhat is React?\nA) A database\nB) A UI library\nC) An OS\nD) A browser`}
                        value={rawPasteText}
                        onChange={e => handlePasteTextChange(e.target.value)}
                      />

                      {/* Live Aligned Preview with Instant Answer Tick */}
                      {parsedPreview.length > 0 && (
                        <div className="flex flex-col gap-3 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#0A0A0A] flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-[#439775]" />
                              Aligned {parsedPreview.length} {parsedPreview.length === 1 ? 'Question' : 'Questions'} — Tick correct option{parsedPreview.length > 1 ? 's' : ''}:
                            </span>
                            <span className="text-[11px] font-semibold text-[#222222]/60">
                              {parsedPreview.filter(p => p.correct_option !== null).length}/{parsedPreview.length} ticked
                            </span>
                          </div>

                          <div className="flex flex-col gap-2.5 max-h-96 overflow-y-auto pr-1">
                            {parsedPreview.map((item, pIdx) => (
                              <div
                                key={pIdx}
                                className="rounded-xl bg-white p-3.5 border border-[#0A0A0A]/10 flex flex-col gap-2.5 shadow-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="text-xs sm:text-sm font-semibold text-[#0A0A0A] whitespace-pre-line">
                                    <span className="inline-block mr-1.5 px-2 py-0.5 rounded-full bg-[#0A0A0A] text-white text-[10px] font-bold align-middle">
                                      Q{pIdx + 1}
                                    </span>
                                    {item.question_text || <span className="text-[#FF0F67] italic">Missing question text</span>}
                                  </div>
                                  {item.correct_option !== null ? (
                                    <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-[#439775]/15 text-[#439775] text-[10px] font-bold">
                                      ✓ {String.fromCharCode(65 + item.correct_option)}
                                    </span>
                                  ) : (
                                    <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-[#FFF07C]/70 text-[#0A0A0A] text-[10px] font-bold">
                                      Tick ans
                                    </span>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {item.options.map((opt, oIdx) => {
                                    const isTicked = item.correct_option === oIdx
                                    return (
                                      <button
                                        key={oIdx}
                                        type="button"
                                        onClick={() => handlePreviewCorrectToggle(pIdx, oIdx)}
                                        className={`flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs transition-all cursor-pointer border ${
                                          isTicked
                                            ? 'bg-[#439775]/15 border-[#439775] text-[#0A0A0A] font-semibold'
                                            : 'bg-[#f7f7f7] hover:bg-[#efefef] border-transparent text-[#222222]'
                                        }`}
                                      >
                                        <span
                                          className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 transition-colors ${
                                            isTicked
                                              ? 'bg-[#439775] text-white'
                                              : 'bg-white border border-[#0A0A0A]/20 text-[#0A0A0A]'
                                          }`}
                                        >
                                          {isTicked ? <Check className="w-3 h-3" /> : String.fromCharCode(65 + oIdx)}
                                        </span>
                                        <span className="truncate flex-1">
                                          {opt || <span className="text-[#222222]/40 italic">Empty option {String.fromCharCode(65 + oIdx)}</span>}
                                        </span>
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>

                          {(() => {
                            const hasExistingContent = questionList.some(
                              q => q.question_text.trim() !== '' || q.options.some(o => o.trim() !== '')
                            )
                            const remainingSlots = MAX_QUESTIONS_PER_QUIZ - (hasExistingContent ? questionList.length : 0)
                            return (
                              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                                {hasExistingContent ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={remainingSlots <= 0}
                                      onClick={() => handleApplyAlignedQuestions('append')}
                                      className="flex-1 py-2.5 px-4 rounded-full font-bold text-xs bg-[#454ADE] hover:opacity-95 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                                    >
                                      Append to Quiz ({remainingSlots} slot{remainingSlots === 1 ? '' : 's'} left)
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleApplyAlignedQuestions('replace')}
                                      className="py-2.5 px-5 rounded-full font-bold text-xs bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white cursor-pointer transition-colors"
                                    >
                                      Replace All
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleApplyAlignedQuestions('replace')}
                                    className="w-full py-2.5 px-4 rounded-full font-bold text-xs bg-[#454ADE] hover:opacity-95 text-white cursor-pointer transition-opacity"
                                  >
                                    Align {parsedPreview.length} {parsedPreview.length === 1 ? 'Question' : 'Questions'} into Quiz
                                  </button>
                                )}
                              </div>
                            )
                          })()}
                        </div>
                      )}
                    </div>

                    {/* Dynamic Question Blocks */}
                    {questionList.map((q, qIdx) => (
                      <div
                        key={qIdx}
                        className="rounded-xl p-5 bg-[#f0f0f0] flex flex-col gap-3 transition-all duration-200 ease-in-out"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="-rotate-1 px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold">
                              Question {qIdx + 1}
                            </span>
                            {q.correct_option !== null ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-[#439775]/20 text-[#2c6e53] text-[11px] font-bold inline-flex items-center gap-1">
                                <Check className="w-3 h-3" />
                                Ans: {String.fromCharCode(65 + q.correct_option)}
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full bg-[#FFF07C] text-[#0A0A0A] text-[11px] font-bold">
                                Tick correct ans
                              </span>
                            )}
                          </div>
                          {qIdx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveQuestion(qIdx)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF0F67]/15 hover:bg-[#FF0F67]/25 text-[#FF0F67] text-xs font-semibold cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remove
                            </button>
                          )}
                        </div>

                        <textarea
                          rows={2}
                          className="w-full bg-white rounded-xl px-4 py-3 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#454ADE] resize-none select-text"
                          placeholder={`Enter question ${qIdx + 1} text...`}
                          value={q.question_text}
                          onChange={e => handleQuestionTextChange(qIdx, e.target.value)}
                        />

                        <label className="text-[11px] font-bold uppercase text-[#222222]/70 mt-1">
                          Options (Tick the correct answer)
                        </label>
                        <div className="flex flex-col gap-2.5">
                          {q.options.map((opt, optIdx) => {
                            const isCorrect = q.correct_option === optIdx
                            return (
                              <div
                                key={optIdx}
                                className={`flex items-center gap-2.5 rounded-xl p-1.5 transition-all ${
                                  isCorrect ? 'bg-[#439775]/15 ring-2 ring-[#439775]' : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleCorrectOptChange(qIdx, optIdx)}
                                  title={`Mark Option ${String.fromCharCode(65 + optIdx)} as correct`}
                                  aria-label={`Mark Option ${String.fromCharCode(65 + optIdx)} as correct`}
                                  className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 cursor-pointer transition-all ${
                                    isCorrect
                                      ? 'bg-[#439775] text-white shadow-sm'
                                      : 'bg-white text-[#0A0A0A]/70 hover:bg-[#439775]/15 hover:text-[#439775] border border-[#0A0A0A]/15'
                                  }`}
                                >
                                  {isCorrect ? <Check className="w-4 h-4" /> : String.fromCharCode(65 + optIdx)}
                                </button>
                                <input
                                  className="flex-1 bg-white rounded-xl px-4 py-2.5 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#454ADE] select-text"
                                  placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                                  value={opt}
                                  onChange={e => handleOptionChange(qIdx, optIdx, e.target.value)}
                                />
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ))}

                    {/* Add Question Button */}
                    <button
                      type="button"
                      onClick={handleAddQuestion}
                      disabled={questionList.length >= MAX_QUESTIONS_PER_QUIZ}
                      className="w-full py-3 rounded-full font-semibold text-sm bg-[#454ADE]/15 hover:bg-[#454ADE]/25 text-[#0A0A0A] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <Plus className="w-4 h-4 text-[#454ADE]" />
                      Add Question ({questionList.length}/{MAX_QUESTIONS_PER_QUIZ})
                    </button>

                    {/* Publish / Schedule Quiz Button */}
                    <button
                      type="submit"
                      disabled={creatingQuiz}
                      className="w-full py-3.5 rounded-full font-bold text-sm bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white cursor-pointer disabled:opacity-40 transition-colors"
                    >
                      {creatingQuiz
                        ? 'Saving Quiz...'
                        : !publishLive
                        ? `Save Draft for ${formatISTDateLabel(scheduledDate)} (${questionList.length} Qs)`
                        : scheduledDate > getISTDateOffset(0)
                        ? `Schedule Auto-Live for ${formatISTDateLabel(scheduledDate)} (${questionList.length} Qs)`
                        : `Publish Live Quiz (${questionList.length} ${questionList.length === 1 ? 'Question' : 'Questions'})`}
                    </button>
                  </form>
                </div>

              <AdminQuizManager
                quizzes={existingQuizzes}
                loadingQuizzes={loadingExistingQuizzes}
                missingScheduleColumn={missingScheduleColumn}
                editingQuizId={editingQuizId}
                onRefresh={loadExistingQuizzes}
                onOpenEditQuiz={setEditingQuizId}
                onLeaderboardRefresh={refreshAdminLeaderboard}
                showToast={showToast}
              />

              {renderWeeklyQuizParticipantsCard()}
            </motion.div>
          )}

          {/* TAB 3: BROADCAST */}
          {currentTab === 'broadcast' && (
            <motion.div
              key="broadcast"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex flex-col gap-5 max-w-5xl mx-auto"
            >
              <div>
                <h2 className="text-2xl sm:text-3xl font-semibold text-[#0A0A0A]">Broadcast &amp; Exam End Popup</h2>
                <p className="text-xs text-[#222222]/60 mt-1">
                  Send community announcements or set today&apos;s post-quiz popup message for students
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Column: Broadcast Announcement + Recent Feed */}
                <div className="lg:col-span-7 flex flex-col gap-5">
                  <form onSubmit={handleBroadcast} className="flex flex-col gap-3 rounded-xl p-5 bg-[#454ADE]/15">
                    <textarea
                      rows={3}
                      className="w-full bg-white rounded-xl p-4 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#454ADE] resize-none"
                      placeholder="Type an announcement to broadcast..."
                      value={broadcastMsg}
                      onChange={e => setBroadcastMsg(e.target.value)}
                    />
                    <button
                      type="submit"
                      disabled={broadcasting || !broadcastMsg.trim()}
                      className="py-3 rounded-full font-semibold text-sm bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white cursor-pointer disabled:opacity-40 transition-colors"
                    >
                      {broadcasting ? 'Posting...' : 'Send Broadcast'}
                    </button>
                  </form>

                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs uppercase font-bold text-[#222222]/60">Recent Broadcasts</h4>
                      {recentMsgs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => refreshBroadcastReactions(recentMsgs.map(m => m.id), profile?.id)}
                          className="text-[11px] font-semibold text-[#454ADE] hover:underline cursor-pointer"
                        >
                          Refresh Reactions
                        </button>
                      )}
                    </div>
                    {reactionsFallback && (
                      <div className="rounded-xl px-4 py-2.5 bg-[#FFF07C]/50 border border-[#0A0A0A]/10 text-[11px] font-semibold text-[#0A0A0A]">
                        Shared reactions sync karne ke liye Supabase SQL Editor mein <code className="font-mono">007_community_reactions.sql</code> run karo — abhi sirf local device reactions dikh rahe hain.
                      </div>
                    )}
                    {recentMsgs.map((m, idx) => (
                      <CommunityMessageCard
                        key={m.id}
                        id={m.id}
                        message={m.message}
                        createdAt={m.created_at}
                        bgClass={idx % 2 === 0 ? 'bg-[#FFF07C]/25' : 'bg-[#f0f0f0]'}
                        reactions={broadcastReactions[m.id] || []}
                        canReact={Boolean(profile?.id)}
                        onToggleReaction={handleAdminToggleReaction}
                        onDelete={handleDeleteBroadcast}
                        deleting={deletingMsgId === m.id}
                      />
                    ))}
                    {recentMsgs.length === 0 && (
                      <p className="text-xs text-[#222222]/55 text-center py-6 bg-[#f0f0f0] rounded-xl">
                        No broadcasts yet.
                      </p>
                    )}
                  </div>
                </div>

                {/* Right Side Card: Post-Quiz End Popup Configuration */}
                <div className="lg:col-span-5 rounded-2xl p-5 bg-[#439775]/15 border border-[#439775]/20 flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="-rotate-1 px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#FFF07C]" />
                      Exam End Popup
                    </span>

                    <span
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        popupMessage.trim()
                          ? 'bg-[#439775] text-white'
                          : 'bg-white/80 text-[#222222]/60 border border-[#0A0A0A]/10'
                      }`}
                    >
                      {popupMessage.trim() ? 'Set for Today' : 'No Popup Today'}
                    </span>
                  </div>

                  <p className="text-xs text-[#222222]/75 leading-relaxed font-medium">
                    Opens <strong>once</strong> right after today&apos;s exam ends ({getISTDateString()}). Leave empty if no popup should appear today.
                  </p>

                  {popupFallback && (
                    <div className="rounded-xl px-3.5 py-2.5 bg-[#FFF07C]/60 border border-[#0A0A0A]/10 text-[11px] font-semibold text-[#0A0A0A]">
                      All students tak sync karne ke liye Supabase SQL Editor mein <code className="font-mono">011_quiz_end_popup.sql</code> run karo — abhi local preview saved hai.
                    </div>
                  )}

                  <form onSubmit={handleSaveQuizEndPopup} className="flex flex-col gap-3">
                    <div>
                      <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 block mb-1">
                        Title
                      </label>
                      <input
                        type="text"
                        className="w-full bg-white rounded-xl px-3.5 py-2.5 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#439775]"
                        placeholder="Reminder"
                        value={popupTitle}
                        onChange={e => setPopupTitle(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 block mb-1">
                        Message to Display After Exam
                      </label>
                      <textarea
                        rows={4}
                        className="w-full bg-white rounded-xl p-3.5 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#439775] resize-none"
                        placeholder="Leave empty for no popup today, or enter today's message..."
                        value={popupMessage}
                        onChange={e => setPopupMessage(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 flex items-center gap-1.5 mb-1">
                        <Link2 className="w-3.5 h-3.5 text-[#439775]" />
                        Link (Optional)
                      </label>
                      <input
                        type="text"
                        className="w-full bg-white rounded-xl px-3.5 py-2.5 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#439775]"
                        placeholder="https://example.com (shows Go to Link + Back to Dashboard)"
                        value={popupLinkUrl}
                        onChange={e => setPopupLinkUrl(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={savingPopup}
                        className="flex-1 py-2.5 px-4 rounded-full font-semibold text-xs sm:text-sm bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white cursor-pointer disabled:opacity-40 transition-colors"
                      >
                        {savingPopup ? 'Saving...' : 'Save Message'}
                      </button>

                      {(popupMessage.trim() || popupLinkUrl.trim()) && (
                        <button
                          type="button"
                          disabled={savingPopup}
                          onClick={handleClearQuizEndPopup}
                          className="py-2.5 px-3.5 rounded-full font-semibold text-xs bg-[#FF0F67]/15 hover:bg-[#FF0F67]/25 text-[#FF0F67] cursor-pointer transition-colors"
                        >
                          Clear
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowPopupPreview(true)}
                        className="py-2.5 px-4 rounded-full font-semibold text-xs sm:text-sm bg-white hover:bg-white/90 text-[#0A0A0A] border border-[#0A0A0A]/15 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#454ADE]" />
                        Preview
                      </button>
                    </div>
                  </form>
                </div>
              </div>

              <QuizEndPopup
                isOpen={showPopupPreview}
                title={popupTitle || 'Reminder'}
                message={
                  popupMessage.trim() ||
                  '"Stop Dreaming and Start Doing"'
                }
                linkUrl={popupLinkUrl}
                onClose={() => setShowPopupPreview(false)}
              />
            </motion.div>
          )}

          {/* TAB 4: USERS */}
          {currentTab === 'users' && (
            <motion.div
              key="users"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex flex-col gap-5 max-w-2xl mx-auto"
            >
              <div>
                <h2 className="text-2xl sm:text-3xl font-semibold text-[#0A0A0A]">User Role Management</h2>
                <p className="text-xs text-[#222222]/60 mt-1">Weekly new-user report, winners &amp; student management</p>
              </div>

              {renderWeeklyNewUsersCard()}

              {renderWeeklyQuizParticipantsCard()}

              <div className="rounded-xl p-6 bg-[#FFF07C]/25 hover:scale-[1.01] hover:rotate-1 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out flex flex-col gap-3">
                <span className="-rotate-2 w-fit px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold inline-flex items-center gap-2">
                  <UserPlus className="w-3.5 h-3.5 text-[#FFF07C]" /> Promote User to Admin
                </span>
                <div className="flex flex-col sm:flex-row gap-2 mt-2">
                  <input
                    className="flex-1 bg-white rounded-xl px-4 py-2.5 text-sm text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#0A0A0A]"
                    placeholder="user@skillflowlearn.com"
                    value={targetEmail}
                    onChange={e => setTargetEmail(e.target.value)}
                  />
                  <button
                    onClick={handleMakeAdmin}
                    disabled={userActionLoading || !targetEmail.trim()}
                    className="px-6 py-2.5 rounded-full font-bold text-xs bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white cursor-pointer disabled:opacity-40 transition-colors"
                  >
                    Promote
                  </button>
                </div>
              </div>

              {/* All Students Directory with Search & Delete */}
              <div className="rounded-xl p-6 bg-[#454ADE]/12 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="-rotate-1 inline-block px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold mb-1.5">
                      All Students ({allStudents.length})
                    </span>
                    <p className="text-xs text-[#222222]/70 font-medium">
                      Search students or delete a user account
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={loadAllStudents}
                    disabled={loadingStudents}
                    className="px-3.5 py-1.5 rounded-full bg-white/85 hover:bg-white text-[#0A0A0A] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {loadingStudents ? 'Refreshing...' : 'Refresh'}
                  </button>
                </div>

                {/* Search Input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-[#222222]/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search student by name, email, phone, or college..."
                    value={studentSearch}
                    onChange={e => setStudentSearch(e.target.value)}
                    className="w-full bg-white rounded-xl pl-10 pr-9 py-2.5 text-xs sm:text-sm text-[#0A0A0A] placeholder-[#222222]/45 outline-none focus:ring-2 focus:ring-[#454ADE]"
                  />
                  {studentSearch && (
                    <button
                      type="button"
                      onClick={() => setStudentSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#222222]/50 hover:text-[#0A0A0A] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {loadingStudents && allStudents.length === 0 ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#222222]/60">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading students...
                  </div>
                ) : (() => {
                  const query = studentSearch.trim().toLowerCase()
                  const filtered = allStudents.filter(
                    s =>
                      !query ||
                      s.name.toLowerCase().includes(query) ||
                      s.email.toLowerCase().includes(query) ||
                      (s.phone || '').toLowerCase().includes(query) ||
                      (s.college || '').toLowerCase().includes(query)
                  )
                  if (filtered.length === 0) {
                    return (
                      <p className="text-xs text-[#222222]/60 text-center py-6">
                        {query ? `No student matched "${studentSearch.trim()}".` : 'No students found.'}
                      </p>
                    )
                  }
                  return (
                    <div className="flex flex-col gap-2.5 max-h-[460px] overflow-y-auto pr-1">
                      {filtered.map(student => {
                        const isConfirming = confirmDeleteStudentId === student.id
                        const isDeleting = deletingStudentId === student.id
                        return (
                          <div
                            key={student.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenStudentDetail(student)}
                            onKeyDown={e => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                handleOpenStudentDetail(student)
                              }
                            }}
                            className="rounded-xl p-3.5 bg-white/85 hover:bg-white transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[#0A0A0A] truncate">{student.name}</div>
                              <div className="text-xs text-[#222222]/60 truncate">{student.email}</div>
                              {(student.college || student.age || student.phone) && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  {student.college && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#454ADE]/12 text-[#454ADE] text-[10px] font-semibold">
                                      <GraduationCap className="w-3 h-3" />
                                      {student.college}
                                    </span>
                                  )}
                                  {Boolean(student.age) && (
                                    <span className="px-2 py-0.5 rounded-full bg-[#f0f0f0] text-[#222222]/75 text-[10px] font-semibold">
                                      Age: {student.age}
                                    </span>
                                  )}
                                  {student.phone && (
                                    <span className="px-2 py-0.5 rounded-full bg-[#439775]/12 text-[#2c6e53] text-[10px] font-semibold">
                                      {student.phone}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0" onClick={e => e.stopPropagation()}>
                              <span className="px-3 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-bold">
                                {student.total_score} pts
                              </span>
                              {isConfirming ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => handleDeleteStudent(student)}
                                    className="px-3 py-1.5 rounded-full bg-[#FF0F67] hover:opacity-90 text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                                  >
                                    {isDeleting ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Confirm Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteStudentId(null)}
                                    className="px-3 py-1.5 rounded-full bg-[#f0f0f0] hover:bg-[#e5e5e5] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteStudentId(student.id)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FF0F67]/15 hover:bg-[#FF0F67]/25 text-[#FF0F67] text-xs font-bold cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )
                })()}
              </div>
            </motion.div>
          )}

          {/* TAB 5: SETTINGS */}
          {currentTab === 'settings' && (
            <motion.div
              key="settings"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex flex-col gap-5 max-w-3xl mx-auto pb-8"
            >
              <div>
                <h2 className="text-2xl sm:text-3xl font-semibold text-[#0A0A0A]">Admin Session</h2>
                <p className="text-xs text-[#222222]/60 mt-1">Administrator details &amp; student bonus points</p>
              </div>

              <div className="rounded-xl p-6 bg-[#f0f0f0] hover:scale-[1.01] hover:rotate-1 hover:shadow-[-6px_6px_32px_8px_rgba(192,192,192,0.25)] transition-all duration-200 ease-in-out flex flex-col gap-3">
                <div className="text-base text-[#0A0A0A] font-bold">{profile?.name || 'Administrator'}</div>
                <div className="text-xs text-[#222222]/70 font-medium">{profile?.email}</div>
                <span className="-rotate-2 w-fit text-[10px] font-bold uppercase tracking-wider text-white bg-[#0A0A0A]/90 px-3 py-1 rounded-full mt-1">
                  System Admin
                </span>
              </div>

              {/* All Students Bonus Points Section */}
              <div className="rounded-xl p-6 bg-[#439775]/15 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="-rotate-1 inline-block px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold mb-1.5">
                      All Students
                    </span>
                    <p className="text-xs text-[#222222]/70 font-medium">
                      Award bonus points manually (e.g. LinkedIn Share verification)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={loadAllStudents}
                    disabled={loadingStudents}
                    className="px-3.5 py-1.5 rounded-full bg-white/85 hover:bg-white text-[#0A0A0A] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {loadingStudents ? 'Refreshing...' : 'Refresh'}
                  </button>
                </div>

                {/* Search Input in All Students */}
                <div className="relative">
                  <Search className="w-4 h-4 text-[#222222]/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search student by name, email, phone, or college..."
                    value={studentSearch}
                    onChange={e => setStudentSearch(e.target.value)}
                    className="w-full bg-white/90 rounded-xl pl-10 pr-9 py-2.5 text-xs sm:text-sm text-[#0A0A0A] placeholder-[#222222]/45 outline-none focus:ring-2 focus:ring-[#439775]"
                  />
                  {studentSearch && (
                    <button
                      type="button"
                      onClick={() => setStudentSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#222222]/50 hover:text-[#0A0A0A] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {loadingStudents && allStudents.length === 0 ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#222222]/60">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading students...
                  </div>
                ) : (() => {
                  const query = studentSearch.trim().toLowerCase()
                  const filteredStudents = allStudents.filter(
                    s =>
                      !query ||
                      s.name.toLowerCase().includes(query) ||
                      s.email.toLowerCase().includes(query) ||
                      (s.phone || '').toLowerCase().includes(query) ||
                      (s.college || '').toLowerCase().includes(query)
                  )
                  if (filteredStudents.length === 0) {
                    return (
                      <p className="text-xs text-[#222222]/60 text-center py-6">
                        {query ? `No student matched "${studentSearch.trim()}".` : 'No students found.'}
                      </p>
                    )
                  }
                  return (
                  <div className="flex flex-col gap-3">
                    {filteredStudents.map(student => {
                      const custom = customBonusMap[student.id] || { points: '', reason: '' }
                      const linkedInClaimed = student.claimed_reasons.some(
                        r => r.toLowerCase() === 'linkedin share'
                      )
                      const isBusy = awardingId === student.id
                      const isConfirmDel = confirmDeleteStudentId === student.id
                      const isDeleting = deletingStudentId === student.id

                      return (
                        <div
                          key={student.id}
                          className="rounded-xl p-4 bg-white/85 flex flex-col gap-3 transition-all duration-200 hover:shadow-sm"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => handleOpenStudentDetail(student)}
                              onKeyDown={e => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  handleOpenStudentDetail(student)
                                }
                              }}
                              className="min-w-0 cursor-pointer flex-1"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-[#0A0A0A] truncate">{student.name}</span>
                                {student.bonus_total > 0 && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#454ADE]/15 text-[#454ADE] text-[10px] font-bold">
                                    +{student.bonus_total} Bonus
                                  </span>
                                )}
                                {linkedInClaimed && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#3ABFF8]/20 text-[#0A0A0A] text-[10px] font-bold">
                                    LinkedIn Claimed
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#222222]/60 truncate">{student.email}</p>
                              {(student.college || student.age || student.phone) && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  {student.college && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#454ADE]/12 text-[#454ADE] text-[10px] font-semibold">
                                      <GraduationCap className="w-3 h-3" />
                                      {student.college}
                                    </span>
                                  )}
                                  {Boolean(student.age) && (
                                    <span className="px-2 py-0.5 rounded-full bg-[#f0f0f0] text-[#222222]/75 text-[10px] font-semibold">
                                      Age: {student.age}
                                    </span>
                                  )}
                                  {student.phone && (
                                    <span className="px-2 py-0.5 rounded-full bg-[#439775]/12 text-[#2c6e53] text-[10px] font-semibold">
                                      {student.phone}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0 mt-1 sm:mt-0">
                              <span className="px-3 py-1.5 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-bold">
                                {student.total_score} pts
                              </span>
                              <button
                                type="button"
                                disabled={isBusy || linkedInClaimed}
                                onClick={() => handleAwardBonus(student, 10, 'LinkedIn Share')}
                                className="px-4 py-2 rounded-full bg-[#439775] hover:opacity-90 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                              >
                                {isBusy ? 'Saving...' : linkedInClaimed ? 'LinkedIn +10 Given' : '+10 Points'}
                              </button>
                              {isConfirmDel ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => handleDeleteStudent(student)}
                                    className="px-3 py-2 rounded-full bg-[#FF0F67] hover:opacity-90 text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                                  >
                                    {isDeleting ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteStudentId(null)}
                                    className="px-2.5 py-2 rounded-full bg-[#f0f0f0] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteStudentId(student.id)}
                                  title="Delete user"
                                  aria-label={`Delete ${student.name}`}
                                  className="w-8 h-8 rounded-full bg-[#FF0F67]/15 hover:bg-[#FF0F67]/25 text-[#FF0F67] flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Custom Points & Reason Row */}
                          <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#0A0A0A]/10">
                            <input
                              type="number"
                              min={1}
                              placeholder="Points"
                              value={custom.points}
                              onChange={e =>
                                setCustomBonusMap(prev => ({
                                  ...prev,
                                  [student.id]: { ...custom, points: e.target.value },
                                }))
                              }
                              className="w-full sm:w-24 bg-[#f0f0f0] rounded-xl px-3 py-2 text-xs text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#439775]"
                            />
                            <input
                              type="text"
                              placeholder="Reason (e.g. LinkedIn Share)"
                              value={custom.reason}
                              onChange={e =>
                                setCustomBonusMap(prev => ({
                                  ...prev,
                                  [student.id]: { ...custom, reason: e.target.value },
                                }))
                              }
                              className="flex-1 bg-[#f0f0f0] rounded-xl px-3 py-2 text-xs text-[#0A0A0A] placeholder-[#222222]/40 outline-none focus:ring-2 focus:ring-[#439775]"
                            />
                            <button
                              type="button"
                              disabled={isBusy || !custom.points || Number(custom.points) <= 0}
                              onClick={() =>
                                handleAwardBonus(
                                  student,
                                  parseInt(custom.points, 10),
                                  custom.reason || 'Manual Bonus'
                                )
                              }
                              className="px-4 py-2 rounded-full bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white text-xs font-semibold cursor-pointer disabled:opacity-40 transition-colors"
                            >
                              Award
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  )
                })()}
              </div>

              <button
                onClick={handleLogout}
                className="w-full py-3.5 rounded-full font-semibold text-sm bg-[#FF0F67]/15 hover:bg-[#FF0F67]/25 text-[#0A0A0A] cursor-pointer transition-colors"
              >
                Logout from Admin Console
              </button>
            </motion.div>
          )}

        </AnimatePresence>
      </main>

      {/* Student Full Details Modal (when admin taps any student) */}
      <AnimatePresence>
        {selectedStudentDetail && (
          <div
            onClick={() => setSelectedStudentDetail(null)}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ duration: 0.2 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-3xl bg-white text-[#0A0A0A] shadow-2xl border border-[#0A0A0A]/10 p-6 flex flex-col gap-5"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-[#0A0A0A] text-white flex items-center justify-center font-bold text-lg shrink-0">
                    {(selectedStudentDetail.name || 'S')[0].toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg sm:text-xl font-bold text-[#0A0A0A] truncate">
                      {selectedStudentDetail.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#454ADE]/15 text-[#454ADE] text-[11px] font-bold">
                        {selectedStudentDetail.total_score} pts
                      </span>
                      {selectedStudentRank && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FFF07C]/60 text-[#0A0A0A] text-[11px] font-bold">
                          Rank #{selectedStudentRank}
                        </span>
                      )}
                      {selectedStudentDetail.bonus_total > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#439775]/15 text-[#2c6e53] text-[11px] font-bold">
                          +{selectedStudentDetail.bonus_total} Bonus
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStudentDetail(null)}
                  aria-label="Close student details"
                  className="w-8 h-8 rounded-full bg-[#f0f0f0] hover:bg-[#e5e5e5] flex items-center justify-center text-[#0A0A0A] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Profile Details Card */}
              <div className="rounded-2xl bg-[#454ADE]/10 p-4 flex flex-col gap-3 text-xs sm:text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Mail className="w-4 h-4 text-[#454ADE] shrink-0" />
                    <span className="font-medium text-[#0A0A0A] truncate">
                      {selectedStudentDetail.email || 'No email'}
                    </span>
                  </div>
                  {selectedStudentDetail.email && (
                    <button
                      type="button"
                      onClick={() => handleCopyDetailValue('email', selectedStudentDetail.email)}
                      className="px-2.5 py-1 rounded-full bg-white hover:bg-white/80 text-[11px] font-semibold text-[#0A0A0A] inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedDetailField === 'email' ? (
                        <><Check className="w-3 h-3 text-[#439775]" /> Copied</>
                      ) : (
                        <><Copy className="w-3 h-3" /> Copy</>
                      )}
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Phone className="w-4 h-4 text-[#439775] shrink-0" />
                    <span className="font-semibold text-[#0A0A0A] truncate">
                      {selectedStudentDetail.phone || 'Not submitted yet'}
                    </span>
                  </div>
                  {selectedStudentDetail.phone && (
                    <button
                      type="button"
                      onClick={() => handleCopyDetailValue('phone', selectedStudentDetail.phone)}
                      className="px-2.5 py-1 rounded-full bg-white hover:bg-white/80 text-[11px] font-semibold text-[#0A0A0A] inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedDetailField === 'phone' ? (
                        <><Check className="w-3 h-3 text-[#439775]" /> Copied</>
                      ) : (
                        <><Copy className="w-3 h-3" /> Copy</>
                      )}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <GraduationCap className="w-4 h-4 text-[#454ADE] shrink-0" />
                  <span className="font-medium text-[#0A0A0A]">
                    College: {selectedStudentDetail.college || 'Not provided'}
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <User className="w-4 h-4 text-[#439775] shrink-0" />
                  <span className="font-medium text-[#0A0A0A]">
                    Age: {selectedStudentDetail.age ? `${selectedStudentDetail.age} years` : 'Not provided'}
                  </span>
                </div>

                {selectedStudentDetail.created_at && (
                  <div className="flex items-center gap-2.5">
                    <Calendar className="w-4 h-4 text-[#222222]/60 shrink-0" />
                    <span className="font-medium text-[#222222]/80">
                      Registered:{' '}
                      {new Date(selectedStudentDetail.created_at).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                )}
              </div>

              {/* Quiz Attempts & Bonus History */}
              {loadingStudentDetail ? (
                <div className="py-4 flex items-center justify-center gap-2 text-xs text-[#222222]/60">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading quiz &amp; bonus history...
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#222222]/60">
                      Quiz Attempts ({selectedStudentDetail.attempts.length})
                    </h4>
                    {selectedStudentDetail.attempts.length === 0 ? (
                      <p className="text-xs text-[#222222]/55 bg-[#f5f5f5] rounded-xl px-3.5 py-3">
                        No quiz attempts yet.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto pr-1">
                        {selectedStudentDetail.attempts.map(att => (
                          <div
                            key={att.id}
                            className="rounded-xl bg-[#f5f5f5] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-[#0A0A0A] truncate">{att.quiz_title}</p>
                              <p className="text-[11px] text-[#222222]/55">
                                {new Date(att.created_at).toLocaleDateString('en-IN', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </p>
                            </div>
                            <span className="px-2.5 py-1 rounded-full bg-white text-[#454ADE] font-bold shrink-0">
                              {att.score !== null ? `${att.score} pts` : 'Pending'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {selectedStudentDetail.bonuses.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#222222]/60">
                        Bonus Points ({selectedStudentDetail.bonuses.length})
                      </h4>
                      <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto pr-1">
                        {selectedStudentDetail.bonuses.map(b => (
                          <div
                            key={b.id}
                            className="rounded-xl bg-[#439775]/12 px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-medium text-[#0A0A0A] truncate">{b.reason}</span>
                            <span className="font-bold text-[#2c6e53] shrink-0">+{b.points} pts</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => setSelectedStudentDetail(null)}
                className="w-full py-3 rounded-full font-semibold text-sm bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white cursor-pointer transition-colors"
              >
                Close
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Floating Pill Bottom Navigation (Phone) */}
      <div className="md:hidden">
        <BottomNavBar
          items={navItems}
          activeIndex={activeTabIdx}
          onChange={setActiveTabIdx}
          stickyBottom={true}
        />
      </div>
    </div>
  )
}
