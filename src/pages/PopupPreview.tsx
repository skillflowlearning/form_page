import { useState, useEffect } from 'react'
import { QuizEndPopup } from '@/components/QuizEndPopup'
import { CheckCircle2, XCircle, Clock, Sparkles, Link2, RotateCcw, Send } from 'lucide-react'
import { sanitizeOptionalUrl } from '@/lib/quiz-end-popup'

const DEMO_QUESTION = {
  id: 'demo-q1',
  question_text: 'Which hook is used for side effects (API calls, timers, subscriptions) in React?',
  options: ['useState', 'useEffect', 'useMemo', 'useRef'],
  correct_option: 1,
}

export default function PopupPreview() {
  const [viewMode, setViewMode] = useState<'student' | 'admin'>('student')

  // Admin Broadcast Side Card State (live-linked to the student demo)
  const [adminTitle, setAdminTitle] = useState('Reminder')
  const [adminMessage, setAdminMessage] = useState(
    'Today’s live solution walkthrough starts at 7:00 PM IST. Join using the link below!'
  )
  const [adminLinkUrl, setAdminLinkUrl] = useState('https://meet.google.com/skillflow-live')
  const [adminNotice, setAdminNotice] = useState('')

  // Simulated Student Exam State
  const [quizScreen, setQuizScreen] = useState<'quiz' | 'result'>('quiz')
  const [selectedOption, setSelectedOption] = useState<number | null>(null)
  const [timeLeft, setTimeLeft] = useState(8 * 60)
  const [popupOpen, setPopupOpen] = useState(false)
  const [popupShownThisAttempt, setPopupShownThisAttempt] = useState(false)

  useEffect(() => {
    if (quizScreen !== 'quiz') return
    const timer = setInterval(() => {
      setTimeLeft(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [quizScreen])

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }

  const handleSubmitDemoQuiz = () => {
    setQuizScreen('result')
    if (!popupShownThisAttempt && adminMessage.trim()) {
      setPopupShownThisAttempt(true)
      setPopupOpen(true)
    }
  }

  const handleRetakeDemoQuiz = () => {
    setSelectedOption(null)
    setTimeLeft(8 * 60)
    setPopupOpen(false)
    setPopupShownThisAttempt(false)
    setQuizScreen('quiz')
    setViewMode('student')
  }

  const isCorrect = selectedOption === DEMO_QUESTION.correct_option

  return (
    <div className="min-h-screen bg-white text-[#0A0A0A] flex flex-col font-sans select-none">
      {/* Compact Top Switcher Bar */}
      <header className="w-full border-b border-[#0A0A0A]/10 bg-white/90 backdrop-blur-xl sticky top-0 z-40 px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-[#454ADE]/12 text-[#454ADE] text-xs font-bold">
            Live Simulator
          </span>
          <span className="text-xs text-[#222222]/65 font-medium hidden sm:inline">
            {adminMessage.trim()
              ? 'Popup active for today'
              : 'No admin message set — no popup will show'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="p-1 rounded-full bg-[#f0f0f0] flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode('student')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'student' ? 'bg-[#0A0A0A] text-white' : 'text-[#0A0A0A]/70 hover:text-[#0A0A0A]'
              }`}
            >
              Student Exam
            </button>
            <button
              type="button"
              onClick={() => setViewMode('admin')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'admin' ? 'bg-[#0A0A0A] text-white' : 'text-[#0A0A0A]/70 hover:text-[#0A0A0A]'
              }`}
            >
              Admin Broadcast Card
            </button>
          </div>

          {quizScreen === 'result' && (
            <button
              type="button"
              onClick={handleRetakeDemoQuiz}
              className="px-3.5 py-1.5 rounded-full bg-[#439775]/15 hover:bg-[#439775]/25 text-[#2c6e53] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retake
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-8 py-6">
        {viewMode === 'student' ? (
          quizScreen === 'quiz' ? (
            <div className="max-w-3xl mx-auto flex flex-col gap-5 pb-10">
              <div className="px-4 py-2 rounded-full bg-[#454ADE]/12 text-[#454ADE] text-[11px] font-bold text-center">
                Demo Exam Mode — Select an option and click Submit Quiz to experience the exact post-exam popup
              </div>

              {/* Top Bar: Title + Countdown Timer */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[11px] uppercase font-bold text-[#454ADE] tracking-wider">
                    Question 1 of 1
                  </span>
                  <p className="text-base text-[#0A0A0A] font-bold truncate">Daily SkillFlow Contest</p>
                </div>

                <div className="px-4 py-2 rounded-full flex items-center gap-2 font-mono text-sm font-bold shrink-0 bg-[#0A0A0A]/90 text-white">
                  <Clock className="w-4 h-4" />
                  <span>{formatTimer(timeLeft)}</span>
                </div>
              </div>

              {/* Question Progress Pill */}
              <div className="flex flex-wrap gap-1.5">
                <span className="w-8 h-8 rounded-lg text-xs font-bold bg-[#0A0A0A] text-white flex items-center justify-center">
                  1
                </span>
              </div>

              {/* Question Box */}
              <div className="rounded-xl p-6 bg-[#454ADE]/15">
                <h3 className="text-base md:text-lg font-semibold text-[#0A0A0A] leading-relaxed">
                  {DEMO_QUESTION.question_text}
                </h3>
              </div>

              {/* Options */}
              <div className="flex flex-col gap-3">
                {DEMO_QUESTION.options.map((opt, i) => {
                  const selected = selectedOption === i
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setSelectedOption(i)}
                      className={`w-full p-4 md:p-5 rounded-xl text-left text-sm md:text-base flex items-center gap-3.5 transition-all duration-200 ease-in-out cursor-pointer ${
                        selected
                          ? 'bg-[#439775]/25 text-[#0A0A0A] ring-2 ring-[#439775] scale-[1.01]'
                          : 'bg-[#f0f0f0] text-[#0A0A0A] hover:bg-[#e6e6e6]'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                          selected ? 'bg-[#0A0A0A] text-white' : 'bg-white text-[#0A0A0A]'
                        }`}
                      >
                        {String.fromCharCode(65 + i)}
                      </span>
                      <span className="flex-1 font-medium">{opt}</span>
                      {selected && <CheckCircle2 className="w-5 h-5 text-[#439775]" />}
                    </button>
                  )
                })}
              </div>

              {/* Submit Quiz Button */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleSubmitDemoQuiz}
                  className="w-full py-3.5 rounded-full font-semibold text-sm bg-[#439775] hover:opacity-90 text-white cursor-pointer transition-opacity"
                >
                  Submit Quiz ({selectedOption !== null ? '1/1' : '0/1'} Answered)
                </button>
              </div>
            </div>
          ) : (
            /* Result Screen (Exact Student Dashboard Post-Submit Look) */
            <div className="max-w-3xl mx-auto py-4 flex flex-col gap-6">
              <div className="rounded-xl p-6 md:p-8 bg-[#439775]/20 text-center flex flex-col items-center gap-4">
                <div className="w-24 h-24 rounded-full bg-white flex items-center justify-center text-3xl font-extrabold text-[#0A0A0A] shadow-sm">
                  {isCorrect ? '100%' : '0%'}
                </div>
                <div>
                  <h3 className="text-2xl md:text-3xl font-bold text-[#0A0A0A]">Quiz Completed!</h3>
                  <p className="text-base md:text-lg text-[#222222]/80 mt-1 font-semibold">
                    <span className="text-[#439775]">{isCorrect ? 1 : 0} / 1</span> correct
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2.5 w-full max-w-sm mt-1">
                  <div className="rounded-xl p-3 bg-white/80">
                    <span className="text-[11px] uppercase font-bold text-[#439775] block">Correct</span>
                    <span className="text-lg font-extrabold text-[#0A0A0A]">{isCorrect ? 1 : 0}</span>
                  </div>
                  <div className="rounded-xl p-3 bg-white/80">
                    <span className="text-[11px] uppercase font-bold text-[#FF0F67] block">Wrong</span>
                    <span className="text-lg font-extrabold text-[#0A0A0A]">
                      {selectedOption !== null && !isCorrect ? 1 : 0}
                    </span>
                  </div>
                  <div className="rounded-xl p-3 bg-white/80">
                    <span className="text-[11px] uppercase font-bold text-[#222222]/60 block">Skipped</span>
                    <span className="text-lg font-extrabold text-[#0A0A0A]">
                      {selectedOption === null ? 1 : 0}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-2">
                  <button
                    type="button"
                    onClick={handleRetakeDemoQuiz}
                    className="px-6 py-3 rounded-full font-semibold text-sm bg-[#0A0A0A]/90 hover:bg-[#0A0A0A] text-white cursor-pointer inline-flex items-center gap-2"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Retake Demo Quiz
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('admin')}
                    className="px-5 py-3 rounded-full font-semibold text-sm bg-white hover:bg-white/90 text-[#0A0A0A] border border-[#0A0A0A]/15 cursor-pointer"
                  >
                    Edit Admin Message
                  </button>
                </div>
              </div>

              {/* Question Review */}
              <div
                className={`rounded-xl p-5 flex flex-col gap-3 ${
                  isCorrect ? 'bg-[#439775]/15' : 'bg-[#FF0F67]/15'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm md:text-base font-semibold text-[#0A0A0A] leading-snug">
                    <span className="text-[#222222]/60 font-bold mr-2">Q1.</span>
                    {DEMO_QUESTION.question_text}
                  </p>
                  {isCorrect ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-[#439775] text-[11px] font-bold shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-[#FF0F67] text-[11px] font-bold shrink-0">
                      <XCircle className="w-3.5 h-3.5" /> {selectedOption === null ? 'Skipped' : 'Wrong'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )
        ) : (
          /* Admin Broadcast Tab Simulator */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 rounded-xl p-5 bg-[#454ADE]/15 flex flex-col gap-3">
              <h3 className="text-lg font-bold text-[#0A0A0A]">Broadcast Announcement</h3>
              <textarea
                rows={3}
                disabled
                className="w-full bg-white/80 rounded-xl p-4 text-sm text-[#0A0A0A]/60 resize-none"
                value="Announcements sent here go to the student Community feed..."
              />
              <button
                type="button"
                disabled
                className="py-3 rounded-full font-semibold text-sm bg-[#0A0A0A]/40 text-white inline-flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" /> Send Broadcast
              </button>
            </div>

            <div className="lg:col-span-5 rounded-2xl p-5 bg-[#439775]/15 border border-[#439775]/20 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <span className="-rotate-1 px-3.5 py-1 rounded-full bg-[#0A0A0A]/90 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#FFF07C]" />
                  Exam End Popup
                </span>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                    adminMessage.trim()
                      ? 'bg-[#439775] text-white'
                      : 'bg-white/80 text-[#222222]/60 border border-[#0A0A0A]/10'
                  }`}
                >
                  {adminMessage.trim() ? 'Set for Today' : 'No Popup Today'}
                </span>
              </div>

              <p className="text-xs text-[#222222]/75 leading-relaxed font-medium">
                Opens <strong>once</strong> right after today&apos;s exam ends. Leave message empty if no popup should show today.
              </p>

              {adminNotice && (
                <div className="rounded-xl px-3 py-2 bg-[#439775]/20 text-[#0A0A0A] text-xs font-semibold">
                  {adminNotice}
                </div>
              )}

              <div className="flex flex-col gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 block mb-1">
                    Title
                  </label>
                  <input
                    type="text"
                    value={adminTitle}
                    onChange={e => setAdminTitle(e.target.value)}
                    placeholder="Reminder"
                    className="w-full bg-white rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#439775]"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 block mb-1">
                    Message to Display After Exam
                  </label>
                  <textarea
                    rows={4}
                    value={adminMessage}
                    onChange={e => setAdminMessage(e.target.value)}
                    placeholder="Leave empty for no popup today..."
                    className="w-full bg-white rounded-xl p-3.5 text-sm outline-none focus:ring-2 focus:ring-[#439775] resize-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-[#0A0A0A]/75 flex items-center gap-1.5 mb-1">
                    <Link2 className="w-3.5 h-3.5 text-[#439775]" />
                    Link (Optional)
                  </label>
                  <input
                    type="text"
                    value={adminLinkUrl}
                    onChange={e => setAdminLinkUrl(e.target.value)}
                    placeholder="https://example.com"
                    className="w-full bg-white rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#439775]"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAdminNotice(
                        adminMessage.trim()
                          ? 'Saved! Now switch to Student Exam and submit to test it.'
                          : 'Cleared! Submitting the quiz now will NOT show any popup.'
                      )
                      setTimeout(() => setAdminNotice(''), 3000)
                    }}
                    className="flex-1 py-2.5 px-4 rounded-full bg-[#0A0A0A] text-white text-xs font-semibold cursor-pointer"
                  >
                    Save Message
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminMessage('')
                      setAdminLinkUrl('')
                      setAdminNotice('Cleared! No popup will appear when exam ends.')
                      setTimeout(() => setAdminNotice(''), 3000)
                    }}
                    className="py-2.5 px-3.5 rounded-full bg-[#FF0F67]/15 text-[#FF0F67] text-xs font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={handleRetakeDemoQuiz}
                    className="w-full py-2.5 px-4 rounded-full bg-white border border-[#0A0A0A]/15 text-[#0A0A0A] text-xs font-semibold cursor-pointer"
                  >
                    Test in Student Exam →
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <QuizEndPopup
        isOpen={popupOpen}
        title={adminTitle || 'Reminder'}
        message={adminMessage}
        linkUrl={sanitizeOptionalUrl(adminLinkUrl)}
        onClose={() => setPopupOpen(false)}
      />
    </div>
  )
}
