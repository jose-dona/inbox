import { div } from 'gpui-kit'
import type { Element } from 'gpui-kit'
import { h_flex, v_flex } from 'gpui-base'
import type { Block } from './blocks'
import { EDGE, colorOf, tint } from './paint-theme'
import type { Paint } from './paint-theme'

type FlagBlock = Extract<Block, { kind: 'flag' }>
type FlagsBar = Extract<Block, { kind: 'flags-bar' }>

/** A flag as a raised card: its rollout status and name (a link to Split), where each environment stands, and when it was added. */
export function flagEl(b: FlagBlock, p: Paint): Element {
  const { t } = p
  const tone = colorOf(t, b.tone)
  const isLinked = b.url !== ''
  const name = div().id(`flag link ${b.name}`).min_w(0).font_semibold().whitespace_normal()
  const linked = isLinked
    ? name
        .text_color(t.ansi4)
        .cursor_pointer()
        .hover(s => s.opacity(0.7))
        .on_click((_e, cx) => {
          cx.stop_propagation()
          p.open(b.url)
        })
    : name.text_color(t.foreground)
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
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(div().flex_none().px(6).rounded(5).border_1().border_color(tone).text_color(tone).child(b.pill))
            .child(div().flex_1().min_w(0).child(linked.child(b.name)))
            .child(moveButton(b, -1, p))
            .child(moveButton(b, 1, p)),
        )
        .child(
          b.envs.length === 0
            ? div().text_color(t.muted).child('No environments configured.')
            : h_flex()
                .gap(6)
                .flex_wrap()
                .children(
                  b.envs.map(e => {
                    const c = colorOf(t, e.tone)
                    return h_flex()
                      .flex_none()
                      .gap(5)
                      .items_center()
                      .px(8)
                      .py(2)
                      .rounded(6)
                      .border_1()
                      .border_color(tint(c, 0.45))
                      .bg(tint(c, 0.1))
                      .child(div().text_color(t.muted).child(e.label))
                      .child(div().font_semibold().text_color(c).child(`\u25CF ${e.headline}`))
                      .child(e.detail === '' ? div() : div().text_color(t.muted).child(e.detail))
                  }),
                ),
        )
        .child(div().text_color(t.muted).child(b.added)),
    )
}

/** A small up or down button that moves the card one place; a dim, inert one where it cannot move. */
function moveButton(b: FlagBlock, dir: -1 | 1, p: Paint): Element {
  const { t } = p
  const isEnd = dir === -1 ? b.isFirst : b.isLast
  const button = div()
    .id(`flag move ${dir === -1 ? 'up' : 'down'} ${b.name}`)
    .flex_none()
    .px(6)
    .rounded(5)
    .border_1()
    .border_color(t.border)
    .text_color(t.muted)
  return isEnd
    ? button.opacity(0.35).child(dir === -1 ? '\u25B2' : '\u25BC')
    : button
        .cursor_pointer()
        .hover(s => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation()
          p.moveFlag(b.name, dir, cx)
        })
        .child(dir === -1 ? '\u25B2' : '\u25BC')
}

/** The row above the flag cards: how many there are, and a Refresh button. The flags refresh only when it is pressed. */
export function flagsBarEl(b: FlagsBar, p: Paint): Element {
  const { t } = p
  const button = div()
    .id('flags refresh')
    .flex_none()
    .px(6)
    .rounded(5)
    .border_1()
    .border_color(t.border)
    .text_color(t.muted)
  return div()
    .pl(EDGE)
    .pr(EDGE)
    .child(
      h_flex()
        .items_center()
        .child(div().flex_1().min_w(0).font_semibold().text_color(t.muted).child(`Flags ${b.count}`))
        .child(
          b.isBusy
            ? button.opacity(0.5).child('Refreshing...')
            : button
                .cursor_pointer()
                .hover(s => s.text_color(t.foreground))
                .on_click((_e, cx) => {
                  cx.stop_propagation()
                  p.refreshFlags(cx)
                })
                .child('Refresh'),
        ),
    )
}
