import { div } from 'gpui-kit'
import type { Element } from 'gpui-kit'
import { h_flex, v_flex } from 'gpui-base'
import type { Block } from './blocks'
import { EDGE } from './paint-theme'
import type { Paint } from './paint-theme'

type UpdateBlock = Extract<Block, { kind: 'update' }>

/** A coordinator message as a raised card: how long ago, a Dismiss button at the right, then the message. */
export function updateEl(b: UpdateBlock, p: Paint): Element {
  const { t } = p
  const head = h_flex()
    .items_center()
    .text_color(t.muted)
    .child(div().flex_1().min_w(0).truncate().child(`${b.by} · ${b.ago}`))
    .child(
      div()
        .id(`update dismiss ${b.id}`)
        .flex_none()
        .px(6)
        .rounded(5)
        .border_1()
        .border_color(t.border)
        .cursor_pointer()
        .hover(s => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation()
          p.dismiss(b.id, cx)
        })
        .child(b.label),
    )
  return div()
    .pl(EDGE)
    .pr(EDGE)
    .child(
      v_flex()
        .gap(6)
        .p(10)
        .rounded(10)
        .bg(t.raised)
        .border_1()
        .border_color(t.border)
        .child(head)
        .child(div().min_w(0).whitespace_normal().text_color(t.foreground).child(b.text)),
    )
}

type UpdatesBar = Extract<Block, { kind: 'updates-bar' }>

/** The row above the messages: how many are unread, and a button that dismisses them all. */
export function updatesBarEl(b: UpdatesBar, p: Paint): Element {
  const { t } = p
  return div()
    .pl(EDGE)
    .pr(EDGE)
    .child(
      h_flex()
        .items_center()
        .child(div().flex_1().min_w(0).font_semibold().text_color(t.muted).child(`Updates ${b.count}`))
        .child(
          div()
            .id('update dismiss all')
            .flex_none()
            .px(6)
            .rounded(5)
            .border_1()
            .border_color(t.border)
            .text_color(t.muted)
            .cursor_pointer()
            .hover(s => s.text_color(t.foreground))
            .on_click((_e, cx) => {
              cx.stop_propagation()
              p.dismiss('*', cx)
            })
            .child(b.label),
        ),
    )
}
