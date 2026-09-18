import { FormEvent, useCallback, useRef, useState } from 'react'
import { slides } from './slides'
import { SlideCanvas } from './SlideCanvas'
import { useVoice } from './useVoice'
import type { AgentResponse, ConversationMessage } from './types'

const statusCopy = { idle: 'Ready when you are', listening: 'Listening…', processing: 'Finding the clearest answer…', reviewing: 'Review what I heard', speaking: 'Speaking — interrupt anytime', interrupted: 'Interrupted', error: 'Needs your attention' }

function uid() { return `${Date.now()}-${Math.random().toString(16).slice(2)}` }

export function parseAgentResponse(value: unknown): AgentResponse {
  if (!value || typeof value !== 'object') throw new Error('The assistant returned an invalid response.')
  const candidate = value as Record<string, unknown>
  if (!Number.isInteger(candidate.target_slide) || Number(candidate.target_slide) < 1 || Number(candidate.target_slide) > slides.length ||
      typeof candidate.should_navigate !== 'boolean' || !Array.isArray(candidate.related_slides) || candidate.related_slides.some((slide) => !Number.isInteger(slide) || Number(slide) < 1 || Number(slide) > slides.length) ||
      typeof candidate.response !== 'string' || !candidate.response.trim() ||
      typeof candidate.reason !== 'string' || !candidate.reason.trim()) {
    throw new Error('The assistant returned an invalid response.')
  }
  return candidate as unknown as AgentResponse
}

export default function App() {
  const [currentSlide, setCurrentSlide] = useState(1)
  const [messages, setMessages] = useState<ConversationMessage[]>([])
  const [question, setQuestion] = useState('')
  const [transcript, setTranscript] = useState('')
  const [appError, setAppError] = useState<string | null>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const requestSequence = useRef(0)

  const reviewVoiceTranscript = useCallback((text: string) => {
    const clean = text.trim()
    if (!clean) return
    setTranscript(clean)
    setQuestion(clean)
    setAppError(null)
  }, [])

  const processQuestion = useCallback(async (text: string) => {
    const clean = text.trim()
    if (!clean) return
    activeRequest.current?.abort()
    voice.stop()
    const sequence = ++requestSequence.current
    const controller = new AbortController()
    activeRequest.current = controller
    setQuestion('')
    setTranscript(clean)
    setAppError(null)
    setMessages((current) => [...current, { id: uid(), role: 'user', content: clean }])
    voice.setVoiceState('processing')
    try {
      const history = messages.slice(-8).map(({ role, content }) => ({ role, content }))
      console.info('[question] Sending transcript.', { transcript: clean, current_slide: currentSlide })
      const response = await fetch('/api/question', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ question: clean, current_slide: currentSlide, history }),
      })
      if (!response.ok) throw new Error(response.status === 422 ? 'Please ask a little more clearly.' : 'The assistant could not respond just now.')
      const answer = parseAgentResponse(await response.json())
      if (sequence !== requestSequence.current) return
      if (answer.should_navigate && answer.target_slide >= 1 && answer.target_slide <= slides.length) setCurrentSlide(answer.target_slide)
      const answerId = uid()
      setMessages((current) => [...current, { id: answerId, role: 'assistant', content: answer.response }])
      voice.speak(answer.response, () => undefined)
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
      if (sequence !== requestSequence.current) return
      setAppError(error instanceof Error ? error.message : 'Something went wrong. Please try again.')
      voice.setVoiceState('error')
    } finally {
      if (sequence === requestSequence.current) activeRequest.current = null
    }
  // voice methods are stable callbacks; including the object would recreate this every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSlide, messages])

  const voice = useVoice(reviewVoiceTranscript)

  function interrupt(startListening = false, markResponse = true) {
    requestSequence.current += 1
    activeRequest.current?.abort()
    activeRequest.current = null
    if (markResponse && voice.voiceState === 'speaking') {
      voice.interrupt()
      setMessages((current) => current.map((message, index) => index === current.length - 1 && message.role === 'assistant' ? { ...message, interrupted: true } : message))
    } else {
      voice.stop()
    }
    if (startListening) window.setTimeout(voice.listen, 120)
  }

  function submit(event: FormEvent) { event.preventDefault(); void processQuestion(question) }
  function navigate(direction: number) { interrupt(false, false); setCurrentSlide((slide) => Math.min(6, Math.max(1, slide + direction))) }
  function reset() { interrupt(false, false); setCurrentSlide(1); setMessages([]); setAppError(null); voice.setVoiceError(null); setQuestion(''); setTranscript('') }

  const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant')
  const isBusy = voice.voiceState === 'processing' || voice.voiceState === 'speaking'

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">V</span><strong>VoiceDeck</strong></div>
        <div className="deck-title"><span>Explainer 01</span>How Generative AI Works</div>
        <button className="text-button" onClick={reset}>Reset session</button>
      </header>

      <section className="workspace">
        <div className="presentation-column">
          <div className="canvas-wrap"><SlideCanvas slide={slides[currentSlide - 1]} /></div>
          <nav className="slide-nav" aria-label="Slide navigation">
            <button onClick={() => navigate(-1)} disabled={currentSlide === 1} aria-label="Previous slide">←</button>
            <div className="slide-dots">{slides.map((slide) => <button key={slide.id} className={slide.id === currentSlide ? 'active' : ''} onClick={() => { interrupt(false, false); setCurrentSlide(slide.id) }} aria-label={`Go to slide ${slide.id}: ${slide.title}`}><span>{slide.id}</span></button>)}</div>
            <button onClick={() => navigate(1)} disabled={currentSlide === 6} aria-label="Next slide">→</button>
          </nav>
        </div>

        <aside className="voice-panel" aria-label="Voice assistant">
          <div className="assistant-header"><div><span className={`state-dot ${voice.voiceState}`} /> <span>{statusCopy[voice.voiceState]}</span></div><span className="state-label">VOICE GUIDE</span></div>
          <div className="response-area" aria-live="polite">
            {transcript && <div className="transcript"><span>You said</span><p>{transcript}</p></div>}
            {lastAssistant ? <div className="response"><span className="speaker">VoiceDeck</span><p>{lastAssistant.content}</p>{lastAssistant.interrupted && <span className="interrupted-label">Interrupted</span>}</div> : <div className="welcome"><div className="sound-glyph"><i/><i/><i/><i/><i/></div><h2>Ask the deck.</h2><p>Try “How does attention work?” or ask for a simpler explanation.</p></div>}
            {(appError || voice.voiceError) && <div className="error-message" role="alert">{appError || voice.voiceError}</div>}
          </div>

          {messages.length > 0 && <div className="conversation-strip">{messages.slice(-3).map((message) => <div key={message.id} className={message.role}><span>{message.role === 'user' ? 'You' : 'VD'}</span><p>{message.content}</p></div>)}</div>}

          <div className="voice-actions">
            {isBusy ? <button className="interrupt-button" onClick={() => interrupt(true)}><span className="stop-icon" />Interrupt & ask</button> : <button className={`mic-button ${voice.voiceState === 'listening' ? 'listening' : ''}`} onClick={voice.voiceState === 'listening' ? voice.finishListening : voice.listen} aria-pressed={voice.voiceState === 'listening'}><span className="mic-icon" />{voice.voiceState === 'listening' ? 'Finish question' : 'Ask with your voice'}</button>}
            <span className="support-note">{voice.supported ? (voice.voiceState === 'reviewing' ? 'Check the transcript below, correct it if needed, then press Send.' : 'Click, speak, then finish your question.') : 'Microphone recording is unavailable here. Open in Chrome or Edge.'}</span>
            <div className="or"><span>or type a question</span></div>
            <form onSubmit={submit} className="question-form"><label htmlFor="question" className="sr-only">Question</label><input id="question" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="What happens during training?" disabled={voice.voiceState === 'processing'} /><button type="submit" disabled={!question.trim() || voice.voiceState === 'processing'} aria-label="Send question">↑</button></form>
          </div>
        </aside>
      </section>
      <footer><span>Use ← → to explore</span><span>Browser voice · responses may contain errors</span></footer>
    </main>
  )
}
