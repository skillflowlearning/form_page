import { useEffect, useState, useRef } from 'react'
import {
  Check,
  Clock,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import {
  deleteQuizById,
  deleteQuizzesByIds,
  formatISTDateLabel,
  getNext3DaySlots,
  toggleQuizLiveStatus,
  updateQuizWithQuestionsAndRegrade,
  type AdminQuizSummary,
  type EditableQuestionInput,
} from '@/lib/quiz-backend'
import { parsePastedQuestions, type ParsedQuestion } from '@/lib/question-parser'

interface AdminQuizManagerProps {
  quizzes: AdminQuizSummary[]
  loadingQuizzes: boolean
  missingScheduleColumn: boolean
  editingQuizId: string | null
  onRefresh: () => Promise<void>
  onOpenEditQuiz: (quizId: string | null) => void
  onLeaderboardRefresh: () => Promise<void>
  showToast: (type: 'success' | 'error', text: string) => void
}

const MAX_QUESTIONS_PER_QUIZ = 30

const createEmptyEditQuestion = (): EditableQuestionInput => ({
  question_text: '',
  options: ['', '', '', ''],
  correct_option: 0,
})

export function AdminQuizManager({
  quizzes,
  loadingQuizzes,
  missingScheduleColumn,
  editingQuizId,
  onRefresh,
  onOpenEditQuiz,
  onLeaderboardRefresh,
  showToast,
}: AdminQuizManagerProps) {
  const daySlots = getNext3DaySlots()
  const todayIST = daySlots[0].dateStr
  const editorSectionRef = useRef<HTMLDivElement | null>(null)

  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [loadingQuestions, setLoadingQuestions] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [confirmDeleteQuiz, setConfirmDeleteQuiz] = useState(false)
  const [deletingQuiz, setDeletingQuiz] = useState(false)
  const [confirmRowDeleteId, setConfirmRowDeleteId] = useState<string | null>(null)
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null)
  const [confirmClearPast, setConfirmClearPast] = useState(false)
  const [clearingPast, setClearingPast] = useState(false)

  // Editor state
  const [editTitle, setEditTitle] = useState('')
  const [editDuration, setEditDuration] = useState<number>(8)
  const [editScheduledDate, setEditScheduledDate] = useState<string>(todayIST)
  const [editIsActive, setEditIsActive] = useState<boolean>(true)
  const [editQuestions, setEditQuestions] = useState<EditableQuestionInput[]>([])
  const [deletedQuestionIds, setDeletedQuestionIds] = useState<string[]>([])

  // Collapsible Quick Paste inside Editor
  const [showQuickPaste, setShowQuickPaste] = useState(false)
  const [pasteRaw, setPasteRaw] = useState('')
  const [pastePreview, setPastePreview] = useState<ParsedQuestion[]>([])

  // Load selected quiz details & questions whenever editingQuizId changes
  useEffect(() => {
    if (!editingQuizId) {
      setEditQuestions([])
      setDeletedQuestionIds([])
      setConfirmDeleteQuiz(false)
      setShowQuickPaste(false)
      setPasteRaw('')
      setPastePreview([])
      return
    }

    const target = quizzes.find(q => q.id === editingQuizId)
    if (target) {
      setEditTitle(target.title)
      setEditDuration(target.duration_minutes || 8)
      setEditScheduledDate(target.scheduled_date || todayIST)
      setEditIsActive(Boolean(target.is_active))
    }

    setConfirmDeleteQuiz(false)
    setDeletedQuestionIds([])
    setShowQuickPaste(false)
    setPasteRaw('')
    setPastePreview([])

    let cancelled = false
    const loadQuestions = async () => {
      setLoadingQuestions(true)
      try {
        const { data, error } = await supabase
          .from('questions')
          .select('id, question_text, options, correct_option')
          .eq('quiz_id', editingQuizId)
          .order('created_at', { ascending: true })

        if (error) throw error
        if (cancelled) return

        const mapped: EditableQuestionInput[] = (data || []).map((q: any) => {
          const opts = Array.isArray(q.options) ? q.options : []
          return {
            id: q.id,
            question_text: String(q.question_text || ''),
            options: [
              String(opts[0] ?? ''),
              String(opts[1] ?? ''),
              String(opts[2] ?? ''),
              String(opts[3] ?? ''),
            ],
            correct_option: Number(q.correct_option ?? 0),
          }
        })
        setEditQuestions(mapped.length > 0 ? mapped : [createEmptyEditQuestion()])
      } catch (err: any) {
        if (!cancelled) {
          showToast('error', err?.message || 'Failed to load quiz questions.')
        }
      } finally {
        if (!cancelled) setLoadingQuestions(false)
      }
    }

    loadQuestions()
    setTimeout(() => {
      editorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 60)

    return () => {
      cancelled = true
    }
  }, [editingQuizId])

  const handleToggleLive = async (quiz: AdminQuizSummary) => {
    const nextActive = !quiz.is_active
    setTogglingId(quiz.id)
    try {
      await toggleQuizLiveStatus(quiz.id, nextActive)
      if (editingQuizId === quiz.id) {
        setEditIsActive(nextActive)
      }
      await onRefresh()
      const isFuture = quiz.scheduled_date > todayIST
      showToast(
        'success',
        nextActive
          ? isFuture
            ? `"${quiz.title}" set to Auto-Live on ${formatISTDateLabel(quiz.scheduled_date)} (6:00 PM IST).`
            : `"${quiz.title}" is now LIVE for students!`
          : `"${quiz.title}" paused (moved to Draft).`
      )
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update live status.')
    } finally {
      setTogglingId(null)
    }
  }

  const handleEditPasteChange = (val: string) => {
    setPasteRaw(val)
    setPastePreview(parsePastedQuestions(val))
  }

  const handleApplyEditPaste = (mode: 'append' | 'replace') => {
    if (pastePreview.length === 0) return
    const existingIdsToDelete =
      mode === 'replace'
        ? editQuestions.map(q => q.id).filter((id): id is string => Boolean(id))
        : []

    const baseList = mode === 'replace' ? [] : editQuestions
    const availableSlots = MAX_QUESTIONS_PER_QUIZ - baseList.length
    if (availableSlots <= 0) {
      return showToast('error', `Maximum ${MAX_QUESTIONS_PER_QUIZ} questions reached. Remove some or use Replace All.`)
    }

    const itemsToAdd: EditableQuestionInput[] = pastePreview.slice(0, availableSlots).map(p => ({
      question_text: p.question_text,
      options: [...p.options] as [string, string, string, string],
      correct_option: p.correct_option ?? 0,
    }))

    if (existingIdsToDelete.length > 0) {
      setDeletedQuestionIds(prev => [...prev, ...existingIdsToDelete])
    }
    setEditQuestions([...baseList, ...itemsToAdd])
    setPasteRaw('')
    setPastePreview([])
    setShowQuickPaste(false)
    showToast('success', `Added ${itemsToAdd.length} question${itemsToAdd.length > 1 ? 's' : ''} into editor. Click Save to publish!`)
  }

  const handleRemoveEditQuestion = (index: number) => {
    if (editQuestions.length <= 1) {
      return showToast('error', 'At least 1 question is required per quiz.')
    }
    const target = editQuestions[index]
    if (target?.id) {
      setDeletedQuestionIds(prev => [...prev, target.id as string])
    }
    setEditQuestions(prev => prev.filter((_, i) => i !== index))
  }

  const handleSaveEditedQuiz = async () => {
    if (!editingQuizId) return
    if (!editTitle.trim()) return showToast('error', 'Quiz Title is required.')
    const parsedDur = Number(editDuration)
    if (!Number.isFinite(parsedDur) || parsedDur < 1 || parsedDur > 180) {
      return showToast('error', 'Duration must be between 1 and 180 minutes.')
    }

    for (let i = 0; i < editQuestions.length; i++) {
      const q = editQuestions[i]
      if (!q.question_text.trim()) {
        return showToast('error', `Question ${i + 1}: Question text is required.`)
      }
      if (q.options.some(opt => !opt.trim())) {
        return showToast('error', `Question ${i + 1}: All 4 options must be filled.`)
      }
      if (q.correct_option < 0 || q.correct_option > 3) {
        return showToast('error', `Question ${i + 1}: Select correct option (A-D).`)
      }
    }

    setSavingEdit(true)
    try {
      const res = await updateQuizWithQuestionsAndRegrade({
        quizId: editingQuizId,
        title: editTitle,
        duration_minutes: parsedDur,
        scheduled_date: editScheduledDate,
        is_active: editIsActive,
        questions: editQuestions,
        deletedQuestionIds,
      })

      setDeletedQuestionIds([])
      const { data: freshQs } = await supabase
        .from('questions')
        .select('id, question_text, options, correct_option')
        .eq('quiz_id', editingQuizId)
        .order('created_at', { ascending: true })

      if (freshQs && freshQs.length > 0) {
        setEditQuestions(
          freshQs.map((q: any) => ({
            id: q.id,
            question_text: String(q.question_text || ''),
            options: [
              String(q.options?.[0] ?? ''),
              String(q.options?.[1] ?? ''),
              String(q.options?.[2] ?? ''),
              String(q.options?.[3] ?? ''),
            ],
            correct_option: Number(q.correct_option ?? 0),
          }))
        )
      }

      await Promise.all([onRefresh(), onLeaderboardRefresh()])

      if (res.regradeSkippedWarning) {
        showToast('success', res.regradeSkippedWarning)
      } else if (res.attempts_regraded > 0) {
        showToast(
          'success',
          `Saved Q&A & regraded ${res.attempts_regraded} attempt(s) (${res.students_updated} student(s) updated)!`
        )
      } else {
        showToast(
          'success',
          editIsActive
            ? editScheduledDate > todayIST
              ? `Updated & scheduled Auto-Live for ${formatISTDateLabel(editScheduledDate)} (6:00 PM IST)!`
              : `Updated & LIVE for ${formatISTDateLabel(editScheduledDate)}!`
            : `Saved as Draft for ${formatISTDateLabel(editScheduledDate)}.`
        )
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to save quiz updates.')
    } finally {
      setSavingEdit(false)
    }
  }

  const handleDeleteQuiz = async () => {
    if (!editingQuizId) return
    setDeletingQuiz(true)
    try {
      await deleteQuizById(editingQuizId)
      onOpenEditQuiz(null)
      await Promise.all([onRefresh(), onLeaderboardRefresh()])
      showToast('success', 'Quiz deleted from Supabase database.')
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to delete quiz.')
    } finally {
      setDeletingQuiz(false)
    }
  }

  const handleDeleteRowQuiz = async (quiz: AdminQuizSummary) => {
    setDeletingRowId(quiz.id)
    try {
      await deleteQuizById(quiz.id)
      if (editingQuizId === quiz.id) {
        onOpenEditQuiz(null)
      }
      setConfirmRowDeleteId(null)
      await Promise.all([onRefresh(), onLeaderboardRefresh()])
      showToast('success', `Deleted "${quiz.title}" from Supabase database.`)
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to delete quiz.')
    } finally {
      setDeletingRowId(null)
    }
  }

  const pastQuizzes = quizzes.filter(q => q.scheduled_date < todayIST)

  const handleClearPastQuizzes = async () => {
    if (pastQuizzes.length === 0) return
    const ids = pastQuizzes.map(q => q.id)
    setClearingPast(true)
    try {
      const deletedCount = await deleteQuizzesByIds(ids)
      if (editingQuizId && ids.includes(editingQuizId)) {
        onOpenEditQuiz(null)
      }
      setConfirmClearPast(false)
      await Promise.all([onRefresh(), onLeaderboardRefresh()])
      showToast('success', `Deleted ${deletedCount} old quiz${deletedCount > 1 ? 'zes' : ''} from Supabase!`)
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to delete old quizzes.')
    } finally {
      setClearingPast(false)
    }
  }

  const getQuizStatusMeta = (q: AdminQuizSummary) => {
    if (q.scheduled_date < todayIST) {
      return {
        label: 'OLD / DONE',
        badgeClass: 'bg-[#0A0A0A]/12 text-[#0A0A0A]/75',
      }
    }
    if (!q.is_active) {
      return {
        label: 'DRAFT',
        badgeClass: 'bg-[#FFF07C] text-[#0A0A0A]',
      }
    }
    if (q.scheduled_date === todayIST) {
      return {
        label: 'LIVE TODAY',
        badgeClass: 'bg-[#439775] text-white',
      }
    }
    return {
      label: 'AUTO-LIVE',
      badgeClass: 'bg-[#454ADE] text-white',
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {missingScheduleColumn && (
        <div className="rounded-xl px-4 py-3 bg-[#FFF07C]/70 border border-[#0A0A0A]/15 text-xs font-semibold text-[#0A0A0A]">
          Next 3 Days scheduling enable karne ke liye Supabase SQL Editor mein{' '}
          <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded">012_scheduled_quizzes_3days.sql</code>{' '}
          aur{' '}
          <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded">013_fix_old_quizzes_and_delete_rpc.sql</code>{' '}
          run karo.
        </div>
      )}

      {/* FOCUSED FULL Q&A, ANSWER KEY & SCHEDULE EDITOR */}
      {editingQuizId && (
        <div
          ref={editorSectionRef}
          className="rounded-2xl p-5 bg-white border-2 border-[#454ADE]/35 shadow-sm flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0A0A0A]/10 pb-3">
            <div className="flex items-center gap-2">
              <span className="-rotate-1 px-3 py-1 rounded-full bg-[#454ADE] text-white text-xs font-bold inline-flex items-center gap-1.5">
                <Edit3 className="w-3.5 h-3.5" />
                Edit Quiz Q&amp;A &amp; Live Status
              </span>
              <span className="text-xs font-semibold text-[#222222]/60">
                {editQuestions.length} / {MAX_QUESTIONS_PER_QUIZ} Qs
              </span>
            </div>

            <div className="flex items-center gap-2">
              {confirmDeleteQuiz ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={deletingQuiz}
                    onClick={handleDeleteQuiz}
                    className="px-3 py-1.5 rounded-full bg-[#FF0F67] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingQuiz ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    disabled={deletingQuiz}
                    onClick={() => setConfirmDeleteQuiz(false)}
                    className="px-3 py-1.5 rounded-full bg-[#f0f0f0] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteQuiz(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FF0F67]/12 hover:bg-[#FF0F67]/20 text-[#FF0F67] text-xs font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Quiz
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenEditQuiz(null)}
                className="w-8 h-8 rounded-full bg-[#f0f0f0] hover:bg-[#e5e5e5] flex items-center justify-center text-[#0A0A0A] cursor-pointer"
                aria-label="Close editor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {loadingQuestions ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#222222]/60">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading quiz questions...
            </div>
          ) : (
            <>
              {/* Quiz Metadata & Schedule Controls */}
              <div className="rounded-xl p-4 bg-[#f5f7ff] border border-[#454ADE]/15 flex flex-col gap-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 block mb-1">
                      Quiz Title
                    </label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={e => setEditTitle(e.target.value)}
                      className="w-full bg-white rounded-xl px-3.5 py-2.5 text-sm text-[#0A0A0A] outline-none focus:ring-2 focus:ring-[#454ADE] border border-[#0A0A0A]/10"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 flex items-center gap-1 mb-1">
                      <Clock className="w-3 h-3 text-[#454ADE]" />
                      Duration (Min)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={editDuration}
                      onChange={e => setEditDuration(Math.max(1, parseInt(e.target.value || '8', 10)))}
                      className="w-full bg-white rounded-xl px-3.5 py-2.5 text-sm text-[#0A0A0A] outline-none focus:ring-2 focus:ring-[#454ADE] border border-[#0A0A0A]/10"
                    />
                  </div>
                </div>

                {/* Schedule Date Selector (Today + Next 3 Days) */}
                <div>
                  <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 block mb-1.5">
                    Scheduled Day (IST • Opens 6:00 PM)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {daySlots.map(slot => {
                      const selected = editScheduledDate === slot.dateStr
                      return (
                        <button
                          key={slot.dateStr}
                          type="button"
                          onClick={() => setEditScheduledDate(slot.dateStr)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all border ${
                            selected
                              ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                              : 'bg-white text-[#0A0A0A] border-[#0A0A0A]/15 hover:bg-[#efefef]'
                          }`}
                        >
                          {slot.shortLabel} ({slot.displayDate})
                        </button>
                      )
                    })}
                    {!daySlots.some(s => s.dateStr === editScheduledDate) && (
                      <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#FFF07C] text-[#0A0A0A]">
                        Past Date: {formatISTDateLabel(editScheduledDate)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Live / Draft Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditIsActive(true)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        editIsActive
                          ? 'bg-[#439775] text-white'
                          : 'bg-white text-[#222222]/70 border border-[#0A0A0A]/15'
                      }`}
                    >
                      {editScheduledDate > todayIST ? 'Auto-Live at 6 PM' : 'Live for Students'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditIsActive(false)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        !editIsActive
                          ? 'bg-[#FFF07C] text-[#0A0A0A] ring-2 ring-[#0A0A0A]/20'
                          : 'bg-white text-[#222222]/70 border border-[#0A0A0A]/15'
                      }`}
                    >
                      Draft / Paused
                    </button>
                  </div>

                  {(editScheduledDate !== todayIST || !editIsActive) && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditScheduledDate(todayIST)
                        setEditIsActive(true)
                      }}
                      className="text-xs font-bold text-[#439775] hover:underline cursor-pointer"
                    >
                      Switch to Live Today →
                    </button>
                  )}
                </div>
              </div>

              {/* Optional Quick Paste to Replace/Append Q&A in this quiz */}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickPaste(prev => !prev)}
                  className="w-fit inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#454ADE]/12 hover:bg-[#454ADE]/20 text-[#454ADE] text-xs font-bold cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {showQuickPaste ? 'Hide Quick Paste' : 'Quick Paste New Questions / Replace Q&A'}
                </button>

                {showQuickPaste && (
                  <div className="rounded-xl p-4 bg-[#454ADE]/8 border border-[#454ADE]/20 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0A0A0A]">
                        Paste Questions &amp; Options (auto-aligns)
                      </span>
                      {pasteRaw && (
                        <button
                          type="button"
                          onClick={() => handleEditPasteChange('')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#FF0F67] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Clear
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={4}
                      value={pasteRaw}
                      onChange={e => handleEditPasteChange(e.target.value)}
                      placeholder="Paste questions with A/B/C/D options here..."
                      className="w-full bg-white rounded-xl p-3 text-xs sm:text-sm text-[#0A0A0A] outline-none focus:ring-2 focus:ring-[#454ADE] select-text"
                    />
                    {pastePreview.length > 0 && (
                      <div className="flex flex-col gap-2">
                        <div className="text-xs font-bold text-[#439775]">
                          Detected {pastePreview.length} question(s) — tick correct answers:
                        </div>
                        <div className="flex flex-col gap-2 max-h-60 overflow-y-auto pr-1">
                          {pastePreview.map((item, idx) => (
                            <div key={idx} className="rounded-lg bg-white p-2.5 border border-[#0A0A0A]/10 flex flex-col gap-1.5">
                              <div className="text-xs font-semibold text-[#0A0A0A]">
                                Q{idx + 1}. {item.question_text}
                              </div>
                              <div className="grid grid-cols-2 gap-1">
                                {item.options.map((opt, oIdx) => (
                                  <button
                                    key={oIdx}
                                    type="button"
                                    onClick={() =>
                                      setPastePreview(prev =>
                                        prev.map((p, i) => (i === idx ? { ...p, correct_option: oIdx, answerDetected: true } : p))
                                      )
                                    }
                                    className={`px-2 py-1 rounded text-left text-[11px] cursor-pointer border truncate ${
                                      item.correct_option === oIdx
                                        ? 'bg-[#439775]/15 border-[#439775] font-bold text-[#0A0A0A]'
                                        : 'bg-[#f7f7f7] border-transparent text-[#222222]'
                                    }`}
                                  >
                                    {String.fromCharCode(65 + oIdx)}) {opt}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleApplyEditPaste('append')}
                            className="flex-1 py-2 px-4 rounded-full bg-[#454ADE] text-white text-xs font-bold cursor-pointer"
                          >
                            Append to Existing
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyEditPaste('replace')}
                            className="py-2 px-4 rounded-full bg-[#0A0A0A] text-white text-xs font-bold cursor-pointer"
                          >
                            Replace All Q&amp;A
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Editable Questions & Options */}
              <div className="flex flex-col gap-3 max-h-[540px] overflow-y-auto pr-1">
                {editQuestions.map((eq, idx) => (
                  <div key={eq.id || `new-${idx}`} className="rounded-xl bg-[#f4f4f4] p-3.5 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#0A0A0A] text-white text-[10px] font-bold">
                          Q{idx + 1}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#439775]/20 text-[#2c6e53] text-[10px] font-bold">
                          Correct: {String.fromCharCode(65 + eq.correct_option)}
                        </span>
                      </div>
                      {editQuestions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveEditQuestion(idx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FF0F67]/12 hover:bg-[#FF0F67]/20 text-[#FF0F67] text-[11px] font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                      )}
                    </div>

                    <textarea
                      rows={2}
                      value={eq.question_text}
                      onChange={e =>
                        setEditQuestions(prev =>
                          prev.map((item, i) => (i === idx ? { ...item, question_text: e.target.value } : item))
                        )
                      }
                      placeholder={`Question ${idx + 1} text...`}
                      className="w-full bg-white rounded-xl px-3.5 py-2 text-xs sm:text-sm text-[#0A0A0A] outline-none focus:ring-2 focus:ring-[#454ADE] resize-none select-text"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {eq.options.map((optText, oIdx) => {
                        const active = eq.correct_option === oIdx
                        return (
                          <div
                            key={oIdx}
                            className={`flex items-center gap-1.5 rounded-xl p-1 border transition-all ${
                              active ? 'bg-[#439775]/15 border-[#439775]' : 'bg-white border-[#0A0A0A]/10'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setEditQuestions(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, correct_option: oIdx } : item))
                                )
                              }
                              title={`Mark Option ${String.fromCharCode(65 + oIdx)} as correct`}
                              className={`w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-bold shrink-0 cursor-pointer ${
                                active ? 'bg-[#439775] text-white' : 'bg-[#efefef] text-[#0A0A0A]'
                              }`}
                            >
                              {active ? <Check className="w-3 h-3" /> : String.fromCharCode(65 + oIdx)}
                            </button>
                            <input
                              type="text"
                              value={optText}
                              onChange={e =>
                                setEditQuestions(prev =>
                                  prev.map((item, i) => {
                                    if (i !== idx) return item
                                    const updated = [...item.options] as [string, string, string, string]
                                    updated[oIdx] = e.target.value
                                    return { ...item, options: updated }
                                  })
                                )
                              }
                              placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                              className="flex-1 bg-transparent px-1.5 py-1 text-xs text-[#0A0A0A] outline-none select-text"
                            />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={editQuestions.length >= MAX_QUESTIONS_PER_QUIZ}
                  onClick={() => setEditQuestions(prev => [...prev, createEmptyEditQuestion()])}
                  className="py-2.5 px-4 rounded-full font-bold text-xs bg-[#454ADE]/15 hover:bg-[#454ADE]/25 text-[#0A0A0A] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5 text-[#454ADE]" />
                  Add Question ({editQuestions.length}/{MAX_QUESTIONS_PER_QUIZ})
                </button>

                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleSaveEditedQuiz}
                  className="flex-1 py-2.5 px-5 rounded-full font-bold text-xs sm:text-sm bg-[#439775] hover:opacity-95 text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {savingEdit ? 'Saving Q&A & Syncing...' : 'Save Q&A, Live Status & Sync Points'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* MANAGE QUIZZES & OLD QUIZ CLEANUP */}
      <div className="rounded-2xl p-5 bg-[#FFF07C]/25 border border-[#0A0A0A]/10 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="-rotate-1 inline-block px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold">
                Manage Quizzes &amp; Cleanup
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white text-[#0A0A0A] text-[11px] font-bold border border-[#0A0A0A]/10">
                {quizzes.length} total
              </span>
            </div>
            <p className="text-xs text-[#222222]/70 font-medium">
              Update Q&amp;A, toggle Live/Draft, or delete old quizzes from Supabase (student total scores stay saved).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loadingQuizzes}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-white/80 text-[#0A0A0A] text-xs font-semibold cursor-pointer border border-[#0A0A0A]/10 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingQuizzes ? 'animate-spin' : ''}`} />
              {loadingQuizzes ? 'Loading...' : 'Refresh'}
            </button>

            {pastQuizzes.length > 0 && (
              confirmClearPast ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingPast}
                    onClick={handleClearPastQuizzes}
                    className="px-3 py-1.5 rounded-full bg-[#FF0F67] hover:opacity-90 text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                  >
                    {clearingPast ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                    {clearingPast ? 'Deleting...' : `Confirm Delete (${pastQuizzes.length})`}
                  </button>
                  <button
                    type="button"
                    disabled={clearingPast}
                    onClick={() => setConfirmClearPast(false)}
                    className="px-2.5 py-1.5 rounded-full bg-white text-[#0A0A0A] text-xs font-semibold cursor-pointer border border-[#0A0A0A]/10"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearPast(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FF0F67]/15 hover:bg-[#FF0F67]/25 text-[#FF0F67] text-xs font-bold cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Old ({pastQuizzes.length})
                </button>
              )
            )}
          </div>
        </div>

        {quizzes.length === 0 ? (
          <p className="text-xs text-[#222222]/60 text-center py-6 bg-white/60 rounded-xl">
            No quizzes found. Create or schedule a quiz above.
          </p>
        ) : (
          <div className="flex flex-col gap-2.5 max-h-96 overflow-y-auto pr-1">
            {quizzes.map(qz => {
              const meta = getQuizStatusMeta(qz)
              const isPast = qz.scheduled_date < todayIST
              const isFuture = qz.scheduled_date > todayIST
              const isEditing = editingQuizId === qz.id
              const isToggling = togglingId === qz.id
              const isConfirmingRowDel = confirmRowDeleteId === qz.id
              const isDeletingRow = deletingRowId === qz.id

              return (
                <div
                  key={qz.id}
                  className="rounded-xl bg-white p-3.5 border border-[#0A0A0A]/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span className="text-sm font-bold text-[#0A0A0A] truncate">
                        {qz.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#222222]/60 mt-1 font-medium">
                      {formatISTDateLabel(qz.scheduled_date)} • {qz.duration_minutes}m • {qz.question_count} Qs
                      {isFuture && qz.is_active ? ' • Opens 6:00 PM IST' : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isPast && (
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => handleToggleLive(qz)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                          qz.is_active
                            ? 'bg-[#439775]/15 hover:bg-[#439775]/25 text-[#2c6e53]'
                            : 'bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white'
                        }`}
                      >
                        {isToggling ? '...' : qz.is_active ? 'Pause' : 'Go Live'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenEditQuiz(isEditing ? null : qz.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        isEditing
                          ? 'bg-[#454ADE] text-white'
                          : 'bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white'
                      }`}
                    >
                      {isEditing ? 'Close' : 'Edit Q&A'}
                    </button>

                    {isConfirmingRowDel ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeletingRow}
                          onClick={() => handleDeleteRowQuiz(qz)}
                          className="px-3 py-1.5 rounded-full bg-[#FF0F67] hover:opacity-90 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isDeletingRow ? '...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingRow}
                          onClick={() => setConfirmRowDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-full bg-[#f0f0f0] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRowDeleteId(qz.id)}
                        title="Delete quiz from database"
                        aria-label={`Delete ${qz.title}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FF0F67]/12 hover:bg-[#FF0F67]/22 text-[#FF0F67] text-xs font-bold cursor-pointer transition-colors"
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
        )}
      </div>
    </div>
  )
}
