import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import App from './App'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const cases = [
  ['What is generative AI?', 1, 'What Is Generative AI?'],
  ['Explain how transformers work.', 2, 'How Transformers Work'],
  ['How are AI models trained?', 3, 'How AI Models Are Trained'],
  ['What happens during inference?', 4, 'How Inference Works'],
  ['How does multimodal AI work?', 5, 'Multimodal AI'],
  ['Where is generative AI used?', 6, 'Applications & Limitations'],
] as const

function mockAnswer(targetSlide: number, response = 'A relevant explanation.') {
  return vi.fn().mockResolvedValue({ ok: true, json: async () => ({ target_slide: targetSlide, should_navigate: true, related_slides: [], response, reason: 'Relevant slide' }) })
}

describe('VoiceDeck', () => {
  it('renders exactly six slide navigation controls', () => {
    render(<App />)
    expect(screen.getAllByLabelText(/^Go to slide/)).toHaveLength(6)
    expect(screen.getByText('What Is Generative AI?')).toBeInTheDocument()
  })

  it('supports manual navigation', () => {
    render(<App />)
    fireEvent.click(screen.getByLabelText('Go to slide 5: Multimodal AI'))
    expect(screen.getByText('Multimodal AI')).toBeInTheDocument()
  })

  it('submits a typed question and navigates from a structured response', async () => {
    vi.stubGlobal('fetch', mockAnswer(2, 'Attention connects relevant tokens.'))
    render(<App />)
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'How does attention work?' } })
    fireEvent.click(screen.getByLabelText('Send question'))
    await waitFor(() => expect(screen.getByText('How Transformers Work')).toBeInTheDocument())
    expect(screen.getAllByText('Attention connects relevant tokens.').length).toBeGreaterThan(0)
  })

  it.each(cases)('routes “%s” to slide %i', async (question, slide, title) => {
    vi.stubGlobal('fetch', mockAnswer(slide))
    render(<App />)
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: question } })
    fireEvent.click(screen.getByLabelText('Send question'))
    await waitFor(() => expect(screen.getByRole('heading', { name: title })).toBeInTheDocument())
    expect(screen.getAllByText(question).length).toBeGreaterThan(0)
  })

  it('shows an API failure and stays usable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }))
    render(<App />)
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Explain transformers' } })
    fireEvent.click(screen.getByLabelText('Send question'))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not respond')
    expect(screen.getByLabelText('Question')).not.toBeDisabled()
  })

  it('rejects an invalid backend response without navigating', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ target_slide: 99, should_navigate: true, response: '', reason: '' }) }))
    render(<App />)
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Break the contract' } })
    fireEvent.click(screen.getByLabelText('Send question'))
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid response')
    expect(screen.getByRole('heading', { name: 'What Is Generative AI?' })).toBeInTheDocument()
  })

  it('resets the slide, transcript, response, and conversation', async () => {
    vi.stubGlobal('fetch', mockAnswer(4))
    render(<App />)
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'What is inference?' } })
    fireEvent.click(screen.getByLabelText('Send question'))
    await screen.findByRole('heading', { name: 'How Inference Works' })
    fireEvent.click(screen.getByRole('button', { name: 'Reset session' }))
    expect(screen.getByRole('heading', { name: 'What Is Generative AI?' })).toBeInTheDocument()
    expect(screen.queryByText('What is inference?')).not.toBeInTheDocument()
    expect(screen.getByText('Ask the deck.')).toBeInTheDocument()
  })
})
