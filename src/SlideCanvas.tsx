import type { Slide } from './types'
import { SlideVisual } from './SlideVisual'

export function SlideCanvas({ slide }: { slide: Slide }) {
  return (
    <article className={`slide slide-${slide.id}`} aria-labelledby={`slide-${slide.id}-title`}>
      <div className="slide-heading">
        <span className="eyebrow">{slide.eyebrow}</span>
        <span className="slide-index">0{slide.id} / 06</span>
      </div>
      <div className="slide-grid">
        <div className="slide-copy">
          <h1 id={`slide-${slide.id}-title`}>{slide.title}</h1>
          <p className="slide-summary">{slide.summary}</p>
          <ul>{slide.points.map((point, index) => <li key={point}><span>0{index + 1}</span>{point}</li>)}</ul>
        </div>
        <SlideVisual slideId={slide.id} />
      </div>
      <p className="slide-note"><span>In one line</span>{slide.note}</p>
    </article>
  )
}
