import { useCallback, useEffect, useRef, useState } from 'react'
import type { SpeechRecognitionLike, VoiceState } from './types'
import { transcribeLocally } from './localTranscription'

const MAX_RECORDING_MS = 20_000
const MIN_AUDIO_BYTES = 200
const INVALID_TRANSCRIPT = /^(?:\s*[[(]?(?:blank[_ ]audio|silence|music|noise|background noise|birds? chirping|applause|inaudible|unintelligible)[\])]?\s*[.!?,;-]*)+$/i
const SOUND_CAPTION_ONLY = /^\s*[[(][a-z][a-z\s_-]{1,48}[\])]\s*[.!?]?\s*$/i

const DOMAIN_TRANSCRIPT_CORRECTIONS: Array<[RegExp, string]> = [
  [/^(?:what is |what's )?(?:rate of (?:the )?eye|stream rate of ai|generative eye)$/i, 'What is generative AI?'],
  [/^(?:is )?gen(?:erative)?\s*(?:w\.?\s*)?a\.?i?\.?$/i, 'What is generative AI?'],
]

export function validateTranscript(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Transcription failed. Please try again.')
  const text = value.replace(/<\|[^|]+\|>/g, '').replace(/\s+/g, ' ').trim()
  if (!text || INVALID_TRANSCRIPT.test(text) || SOUND_CAPTION_ONLY.test(text)) throw new Error('No clear question was detected. Please try again and reduce background noise.')
  if (!/[a-z0-9]/i.test(text)) throw new Error('The transcript was unclear. Please try again.')
  for (const [pattern, correction] of DOMAIN_TRANSCRIPT_CORRECTIONS) {
    if (pattern.test(text.replace(/[,.!?]+$/g, '').trim())) {
      console.info('[voice] Corrected a known speech-recognition variant.', { heard: text, transcript: correction })
      return correction
    }
  }
  return text
}

function preferredMimeType(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
}

export function useVoice(onTranscript: (text: string) => void) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const discardRecordingRef = useRef(false)
  const transcriptionRef = useRef<AbortController | null>(null)
  const recordingTimerRef = useRef<number | null>(null)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const browserTranscriptRef = useRef('')
  const speechTimerRef = useRef<number | null>(null)
  const supported = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined'

  const clearRecordingTimer = useCallback(() => {
    if (recordingTimerRef.current !== null) window.clearTimeout(recordingTimerRef.current)
    recordingTimerRef.current = null
  }, [])

  const releaseMicrophone = useCallback(() => {
    clearRecordingTimer()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    recorderRef.current = null
    recognitionRef.current = null
  }, [clearRecordingTimer])

  const stopAudio = useCallback(() => {
    if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current)
    speechTimerRef.current = null
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    utteranceRef.current = null
  }, [])

  const cancelRecording = useCallback(() => {
    discardRecordingRef.current = true
    transcriptionRef.current?.abort()
    transcriptionRef.current = null
    const recorder = recorderRef.current
    recognitionRef.current?.abort()
    recognitionRef.current = null
    browserTranscriptRef.current = ''
    if (recorder?.state === 'recording') recorder.stop()
    else releaseMicrophone()
    chunksRef.current = []
  }, [releaseMicrophone])

  const stop = useCallback(() => {
    stopAudio()
    cancelRecording()
    setVoiceState('idle')
  }, [cancelRecording, stopAudio])

  const interrupt = useCallback(() => {
    stopAudio()
    cancelRecording()
    setVoiceState('interrupted')
  }, [cancelRecording, stopAudio])

  const transcribe = useCallback(async (blob: Blob, browserTranscript = '') => {
    const controller = new AbortController()
    transcriptionRef.current = controller
    setVoiceState('processing')
    try {
      if (browserTranscript.trim()) {
        const text = validateTranscript(browserTranscript)
        console.info('[voice] Browser transcription complete.', { transcript: text })
        onTranscript(text)
        setVoiceState('reviewing')
        return
      }
      const form = new FormData()
      const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
      form.append('audio', blob, `question.${extension}`)
      const response = await fetch('/api/transcribe', { method: 'POST', body: form, signal: controller.signal })
      const payload = await response.json().catch(() => ({})) as { text?: unknown; detail?: unknown }
      let text = typeof payload.text === 'string' ? payload.text.trim() : ''
      if (response.status === 503) {
        console.info('[voice] Server transcription unavailable; using local Whisper fallback.')
        text = await transcribeLocally(blob)
      } else if (!response.ok) {
        const detail = typeof payload.detail === 'string' ? payload.detail : 'Transcription failed. Please try again.'
        throw new Error(detail)
      }
      text = validateTranscript(text)
      console.info('[voice] Transcription complete.', { transcript: text })
      onTranscript(text)
      setVoiceState('reviewing')
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
      setVoiceError(error instanceof Error ? error.message : 'Transcription failed. Please try again.')
      setVoiceState('error')
    } finally {
      if (transcriptionRef.current === controller) transcriptionRef.current = null
    }
  }, [onTranscript])

  const listen = useCallback(async () => {
    stopAudio()
    cancelRecording()
    setVoiceError(null)
    if (!supported) {
      setVoiceError('Microphone recording is not supported in this browser. Open VoiceDeck in Chrome or Edge.')
      setVoiceState('error')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      streamRef.current = stream
      chunksRef.current = []
      discardRecordingRef.current = false
      browserTranscriptRef.current = ''
      const SpeechRecognitionConstructor = (window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike
        webkitSpeechRecognition?: new () => SpeechRecognitionLike
      }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition
      if (SpeechRecognitionConstructor) {
        const recognition = new SpeechRecognitionConstructor()
        recognition.continuous = true
        recognition.interimResults = true
        recognition.lang = 'en-US'
        recognition.onresult = (event) => {
          let combined = ''
          for (let index = 0; index < event.results.length; index += 1) combined += `${event.results[index][0].transcript} `
          browserTranscriptRef.current = combined.trim()
        }
        recognition.onerror = (event) => console.info('[voice] Browser recognition unavailable; recorded audio will be transcribed.', { error: event.error })
        recognitionRef.current = recognition
        try { recognition.start() } catch { recognitionRef.current = null }
      }
      const mimeType = preferredMimeType()
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorderRef.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data) }
      recorder.onerror = () => {
        releaseMicrophone()
        setVoiceError('The microphone recording stopped unexpectedly. Please try again.')
        setVoiceState('error')
      }
      recorder.onstop = () => {
        const chunks = chunksRef.current
        const discard = discardRecordingRef.current
        chunksRef.current = []
        releaseMicrophone()
        if (discard) return
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        console.info('[voice] Recording stopped.', { bytes: blob.size, type: blob.type })
        if (blob.size < MIN_AUDIO_BYTES) {
          setVoiceError('No audio was captured. Check microphone permission and try again.')
          setVoiceState('error')
          return
        }
        const browserTranscript = browserTranscriptRef.current
        browserTranscriptRef.current = ''
        void transcribe(blob, browserTranscript)
      }
      recorder.start(250)
      setVoiceState('listening')
      recordingTimerRef.current = window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, MAX_RECORDING_MS)
    } catch (error) {
      releaseMicrophone()
      const name = (error as DOMException).name
      const message = name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Microphone access was denied. Allow microphone access and try again.'
        : name === 'NotFoundError'
          ? 'No microphone was found on this device.'
          : 'The microphone could not be started. Please try again.'
      setVoiceError(message)
      setVoiceState('error')
    }
  }, [cancelRecording, releaseMicrophone, stopAudio, supported, transcribe])

  const finishListening = useCallback(() => {
    clearRecordingTimer()
    const recorder = recorderRef.current
    recognitionRef.current?.stop()
    if (recorder?.state === 'recording') {
      if (recognitionRef.current) window.setTimeout(() => { if (recorder.state === 'recording') recorder.stop() }, 350)
      else recorder.stop()
    }
  }, [clearRecordingTimer])

  const speak = useCallback((text: string, onDone: () => void) => {
    if (!('speechSynthesis' in window)) {
      setVoiceError('Speech playback is unavailable in this browser, but the response is shown below.')
      setVoiceState('idle')
      onDone()
      return
    }
    stopAudio()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.rate = 0.96
    utterance.pitch = 1
    setVoiceState('speaking')
    const finish = () => {
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current)
      speechTimerRef.current = null
      utteranceRef.current = null
      setVoiceState('idle')
      onDone()
    }
    utterance.onstart = () => setVoiceState('speaking')
    utterance.onend = finish
    utterance.onerror = (event) => {
      if (event.error !== 'canceled' && event.error !== 'interrupted') setVoiceError('Speech playback was unavailable, but the response is shown below.')
      finish()
    }
    utteranceRef.current = utterance
    window.speechSynthesis.speak(utterance)
    speechTimerRef.current = window.setTimeout(finish, Math.max(8_000, text.length * 65))
  }, [stopAudio])

  useEffect(() => stop, [stop])

  return { voiceState, setVoiceState, voiceError, setVoiceError, supported, listen, finishListening, speak, stop, interrupt, stopAudio }
}
