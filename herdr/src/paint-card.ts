import { div } from 'gpui-kit'
import type { Element } from 'gpui-kit'
import { h_flex, v_flex } from 'gpui-base'
import type { Block } from './blocks'
import { EDGE, colorOf } from './paint-theme'
import type { Paint } from './paint-theme'

type CardBlock = Extract<Block, { kind: 'card' }>

/** A task card as the Board draws it: a raised box with the status pill and title, with the bar, the count and the next step first. */
export function cardEl(b: CardBlock, p: Paint): Element {
  const { t } = p
  const tone = colorOf(t, b.tone)
  const fill = b.done >= 10 ? t.done : t.ansi4
  // One cell for each step: filled when done, with a hover that names the step and where it stands.
  const bar = h_flex()
    .flex_none()
    .children(
      b.steps.map((name, i) =>
        div()
          .id(`task step ${b.id} ${i}`)
          .flex_none()
          .text_size(19)
          .text_color(i < b.done ? fill : t.foreground)
          .when(i >= b.done, e => e.opacity(0.3))
          .tooltip(`${i + 1}. ${name}: ${i < b.done ? 'done' : i === b.done ? 'next' : 'not started'}`)
          .child('\u25B0'),
      ),
    )
  // The task id (CHAT-24454) links to the task. A title without an id links as a whole.
  const id = /\b([A-Z][A-Z0-9]*-\d+)\b/.exec(b.title)
  const isLinked = b.url !== ''
  const open = (e: Element) =>
    isLinked
      ? e
          .cursor_pointer()
          .hover(s => s.opacity(0.7))
          .on_click((_, cx) => {
            cx.stop_propagation()
            p.open(b.url)
          })
      : e
  const atStart = id !== null && id.index === 0
  const rest = atStart ? b.title.slice(id![1]!.length).replace(/^[:\s]+/, '') : b.title
  const titleEl = div().min_w(0).font_semibold().whitespace_normal()
  const head = h_flex()
    .gap(8)
    .items_center()
    .child(div().flex_none().px(6).rounded(5).border_1().border_color(tone).text_color(tone).child(b.pill))
    .when(id !== null, e =>
      e.child(open(div().id(`task link ${b.id}`).flex_none().font_semibold().text_color(t.ansi4)).child(id![1]!)),
    )
  const title = id === null ? open(titleEl.id(`task link ${b.id}`).text_color(isLinked ? t.ansi4 : t.foreground)).child(b.title) : titleEl.child(rest)
  const progress = h_flex()
    .gap(8)
    .items_center()
    .text_color(t.muted)
    .child(bar)
    .child(div().flex_none().child(`${b.done}/10`))
    .child(div().flex_1().min_w(0).truncate().child(b.next))
  return div()
    .pl(EDGE)
    .pr(EDGE)
    .child(v_flex().gap(6).p(10).rounded(10).bg(t.raised).border_1().border_color(t.border).child(progress).child(head).child(title))
}
