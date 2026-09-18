import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useVoice, validateTranscript } from './useVoice'
import { transcribeLocally } from './localTranscription'

vi.mock('./localTranscription', () => ({ transcribeLocally: vi.fn() }))

let activeRecorder: FakeMediaRecorder | null = null

class FakeMediaRecorder {
  static isTypeSupported = () => true
  state: RecordingState = 'inactive'
  mimeType: string
  ondataavailable: ((event: BlobEvent) => void) | null = null
  onerror: (() => void) | null = null
  onstop: (() => void) | null = null
  start = vi.fn(() => { this.state = 'recording' })
  stop = vi.fn(() => { this.state = 'inactive'; this.onstop?.() })
  constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
    this.mimeType = options?.mimeType ?? 'audio/webm'
    activeRecorder = this
  }
  emit(blob: Blob) { this.ondataavailable?.({ data: blob } as BlobEvent) }
}

class FakeUtterance {
  text: string
  rate = 1
  pitch = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  constructor(text: string) { this.text = text }
}

class FakeRecognition {
  continuous = false
  interimResults = false
  lang = ''
  onresult: ((event: never) => void) | null = null
  onerror: ((event: never) => void) | null = null
  onend: (() => void) | null = null
  start = vi.fn()
  stop = vi.fn()
  abort = vi.fn()
}

const stopTrack = vi.fn()
const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream

function installRecorder(getUserMedia = vi.fn().mockResolvedValue(stream)) {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined })
  delete (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis
  activeRecorder = null
})

describe('useVoice', () => {
  it.each(['', '   ', '[BLANK_AUDIO]', '(birds chirping)', '(crowd talking)', '[silence]', '<|endoftext|>'])('rejects a non-question transcript: %s', (value) => {
    expect(() => validateTranscript(value)).toThrow()
  })

  it('normalizes a real transcript without changing its words', () => {
    expect(validateTranscript('  How   are AI models trained?  ')).toBe('How are AI models trained?')
  })

  it.each(['rate of the eye', 'rate of eye', 'stream rate of AI', 'generative eye'])('corrects the observed generative-AI misrecognition: %s', (value) => {
    expect(validateTranscript(value)).toBe('What is generative AI?')
  })

  it('reports microphone permission denial', async () => {
    installRecorder(vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')))
    const { result } = renderHook(() => useVoice(vi.fn()))
    await act(() => result.current.listen())
    expect(result.current.voiceState).toBe('error')
    expect(result.current.voiceError).toContain('denied')
  })

  it('handles an empty recording without sending it', async () => {
    installRecorder()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useVoice(vi.fn()))
    await act(() => result.current.listen())
    act(() => result.current.finishListening())
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.voiceState).toBe('error')
    expect(result.current.voiceError).toContain('No audio')
  })

  it('records audio, uploads it, and emits the returned transcript', async () => {
    installRecorder()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ text: 'Explain transformers' }) }))
    const onTranscript = vi.fn()
    const { result } = renderHook(() => useVoice(onTranscript))
    await act(() => result.current.listen())
    act(() => activeRecorder?.emit(new Blob([new Uint8Array(300)], { type: 'audio/webm' })))
    act(() => result.current.finishListening())
    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('Explain transformers'))
    expect(result.current.voiceState).toBe('reviewing')
    expect(stopTrack).toHaveBeenCalled()
  })

  it('prefers a browser transcript when speech recognition is available', async () => {
    vi.useFakeTimers()
    installRecorder()
    const recognition = new FakeRecognition()
    vi.stubGlobal('webkitSpeechRecognition', class { constructor() { return recognition } })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const onTranscript = vi.fn()
    const { result } = renderHook(() => useVoice(onTranscript))
    await act(() => result.current.listen())
    act(() => recognition.onresult?.({ results: { length: 1, 0: { 0: { transcript: 'How do transformers work?' } } } } as never))
    act(() => activeRecorder?.emit(new Blob([new Uint8Array(300)], { type: 'audio/webm' })))
    act(() => result.current.finishListening())
    await act(async () => { vi.advanceTimersByTime(400); await Promise.resolve() })
    expect(onTranscript).toHaveBeenCalledWith('How do transformers work?')
    expect(result.current.voiceState).toBe('reviewing')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back to local transcription when the server has no API key', async () => {
    installRecorder()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ detail: 'Key missing' }) }))
    vi.mocked(transcribeLocally).mockResolvedValue('How does inference work?')
    const onTranscript = vi.fn()
    const { result } = renderHook(() => useVoice(onTranscript))
    await act(() => result.current.listen())
    act(() => activeRecorder?.emit(new Blob([new Uint8Array(300)], { type: 'audio/webm' })))
    act(() => result.current.finishListening())
    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('How does inference work?'))
    expect(transcribeLocally).toHaveBeenCalled()
  })

  it('does not submit a local non-speech caption', async () => {
    installRecorder()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ detail: 'Key missing' }) }))
    vi.mocked(transcribeLocally).mockResolvedValue('[BLANK_AUDIO]')
    const onTranscript = vi.fn()
    const { result } = renderHook(() => useVoice(onTranscript))
    await act(() => result.current.listen())
    act(() => activeRecorder?.emit(new Blob([new Uint8Array(300)], { type: 'audio/webm' })))
    act(() => result.current.finishListening())
    await waitFor(() => expect(result.current.voiceState).toBe('error'))
    expect(onTranscript).not.toHaveBeenCalled()
    expect(result.current.voiceError).toContain('No clear question')
  })

  it('actually cancels speech and can speak a new response after interruption', () => {
    const cancel = vi.fn()
    const speak = vi.fn()
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { cancel, speak } })
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
    const { result } = renderHook(() => useVoice(vi.fn()))
    act(() => result.current.speak('First response', vi.fn()))
    expect(result.current.voiceState).toBe('speaking')
    act(() => result.current.interrupt())
    expect(cancel).toHaveBeenCalled()
    expect(result.current.voiceState).toBe('interrupted')
    act(() => result.current.speak('Second response', vi.fn()))
    expect(speak).toHaveBeenCalledTimes(2)
  })
})
