type SpeechResult = { text: string }
type Transcriber = (audio: Float32Array) => Promise<SpeechResult | SpeechResult[]>

const MIN_AUDIO_SECONDS = 0.35
const MIN_RMS = 0.004
const NON_SPEECH_ONLY = /^(?:\s*[[(]?(?:blank[_ ]audio|silence|music|noise|background noise|birds? chirping|applause|inaudible|unintelligible)[\])]?\s*[.!?,;-]*)+$/i
const SOUND_CAPTION_ONLY = /^\s*[[(][a-z][a-z\s_-]{1,48}[\])]\s*[.!?]?\s*$/i

let transcriberPromise: Promise<Transcriber> | null = null

function getTranscriber(): Promise<Transcriber> {
  if (!transcriberPromise) {
    transcriberPromise = import('@huggingface/transformers').then(({ pipeline }) => pipeline(
      'automatic-speech-recognition',
        'onnx-community/whisper-small.en',
        { dtype: 'q8' },
      )).then((value) => value as unknown as Transcriber)
  }
  return transcriberPromise
}

function resample(input: Float32Array, inputRate: number, outputRate = 16_000): Float32Array {
  if (inputRate === outputRate) return input
  const outputLength = Math.round(input.length * outputRate / inputRate)
  const output = new Float32Array(outputLength)
  const ratio = inputRate / outputRate
  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ratio
    const left = Math.floor(position)
    const right = Math.min(left + 1, input.length - 1)
    const mix = position - left
    output[index] = input[left] * (1 - mix) + input[right] * mix
  }
  return output
}

async function decodeAudio(blob: Blob): Promise<Float32Array> {
  const AudioContextConstructor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  if (!AudioContextConstructor) throw new Error('This browser cannot decode the microphone recording.')
  const context = new AudioContextConstructor()
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer())
    const mono = new Float32Array(buffer.length)
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel)
      for (let index = 0; index < data.length; index += 1) mono[index] += data[index] / buffer.numberOfChannels
    }
    return resample(mono, buffer.sampleRate)
  } finally {
    await context.close()
  }
}

export async function transcribeLocally(blob: Blob): Promise<string> {
  const audio = await decodeAudio(blob)
  if (audio.length < 16_000 * MIN_AUDIO_SECONDS) throw new Error('The recording was too short. Please try again and speak a complete question.')
  let energy = 0
  for (const sample of audio) energy += sample * sample
  const rms = Math.sqrt(energy / audio.length)
  if (!Number.isFinite(rms) || rms < MIN_RMS) throw new Error('No clear speech was detected. Please try again closer to the microphone.')
  const transcriber = await getTranscriber()
  const result = await transcriber(audio)
  const text = Array.isArray(result) ? result.map((item) => item.text).join(' ') : result.text
  const clean = text.replace(/<\|[^|]+\|>/g, '').replace(/\s+/g, ' ').trim()
  if (!clean || NON_SPEECH_ONLY.test(clean) || SOUND_CAPTION_ONLY.test(clean)) throw new Error('No clear question was detected. Please try again and reduce background noise.')
  return clean
}
