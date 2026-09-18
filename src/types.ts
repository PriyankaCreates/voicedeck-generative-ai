export type VoiceState = 'idle' | 'listening' | 'processing' | 'reviewing' | 'speaking' | 'interrupted' | 'error'

export interface Slide {
  id: number
  eyebrow: string
  title: string
  summary: string
  points: string[]
  note: string
  visibleContent: string[]
  detailedContent: string
  concepts: string[]
  examples: string[]
  relatedQuestions: string[]
  limitations: string[]
  speakerNotes: string
}

export interface ConversationMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  interrupted?: boolean
}

export interface AgentResponse {
  target_slide: number
  should_navigate: boolean
  related_slides: number[]
  response: string
  reason: string
}

export interface SpeechRecognitionEventLike extends Event {
  results: { length: number; [index: number]: { [index: number]: { transcript: string } } }
}

export interface SpeechRecognitionErrorEventLike extends Event { error: string }

export interface SpeechRecognitionLike {
  continuous: boolean
  interimResults: boolean
  lang: string
  start(): void
  stop(): void
  abort(): void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
}
