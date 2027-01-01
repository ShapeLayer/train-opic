import { currentLocale, languages, t } from './locale.ts'
import { icon } from './ui.ts'

export type MenuGroups = Record<string, [string, string, boolean?][]>
export interface StudioMenu extends HTMLElement {
  close(): void
  update(groups: MenuGroups): void
}
// Native disclosure buttons support tab, enter and space, with arrow keys for desktop navigation.
customElements.define(
  'studio-menu',
  class extends HTMLElement {
    private preview: HTMLElement | null = null
    connectedCallback() {
      this.addEventListener('keydown', (e) => {
        this.preview = null
        const group = (e.target as Element).closest('details')
        if (!group) return
        const groups = [...this.querySelectorAll('details')]
        const move = (items: HTMLButtonElement[], d: number) =>
          items[(items.indexOf(e.target as HTMLButtonElement) + d + items.length) % items.length]
        if (e.key === 'Escape') {
          group.open = false
          group.querySelector('summary')!.focus()
        } else if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          const next =
            groups[
              (groups.indexOf(group) + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length
            ]
          next.open = group.open
          group.open = false
          next.querySelector('summary')!.focus()
        } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
          group.open = true
          const items = [...group.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
          const down = e.key === 'ArrowDown'
          const next = items.includes(e.target as HTMLButtonElement)
            ? move(items, down ? 1 : -1)
            : items.at(down ? 0 : -1)
          next?.focus()
        } else return
        e.preventDefault()
      })
      this.addEventListener('focusout', (e) => {
        if (!this.contains(e.relatedTarget as Node | null)) this.close()
      })
      this.addEventListener('pointerover', (e) => {
        const item = (e.target as Element).closest('summary')
        if (
          !item ||
          e.pointerType !== 'mouse' ||
          !this.querySelector('details[open]') ||
          (item.parentElement as HTMLDetailsElement).open
        )
          return
        item.focus({ preventScroll: true })
        this.close()
        ;(item.parentElement as HTMLDetailsElement).open = true
        this.preview = item
      })
      this.addEventListener('click', (e) => {
        const item = (e.target as Element).closest('summary')
        if (item) {
          // A menu opened by pointer movement should stay open on the first click.
          if (item === this.preview && (item.parentElement as HTMLDetailsElement).open) e.preventDefault()
          this.close(item.parentElement as HTMLDetailsElement)
        }
        const command = (e.target as Element).closest<HTMLElement>('[data-command]')
        if (command) {
          this.close()
          this.dispatchEvent(new CustomEvent('command', { detail: command.dataset.command }))
        }
      })
    }
    close(except?: HTMLDetailsElement) {
      this.preview = null
      for (const d of this.querySelectorAll<HTMLDetailsElement>('details[open]'))
        if (d !== except) d.open = false
    }
    update(groups: MenuGroups) {
      this.preview = null
      this.innerHTML = Object.entries(groups)
        .map(
          ([title, items]) =>
            `<details name="desktop"><summary>${t(title)}</summary><div>${items
              .map(
                ([command, label, disabled]) =>
                  `<button data-command="${command}" ${disabled ? 'disabled' : ''}>${t(label)}</button>`,
              )
              .join('')}</div></details>`,
        )
        .join('') + `<details class="locale-menu" name="desktop">
          <summary aria-label="${t('언어')}" title="${t('언어')}">${icon('globe', 17)}<span>${currentLocale().toUpperCase()}</span></summary>
          <div>${Object.entries(languages).map(([code, name]) => {
            const selected = currentLocale() === code
            return `<button type="button" data-command="locale-${code}" aria-pressed="${selected}">
              <span lang="${code}">${name}</span>${selected ? icon('check', 16) : ''}
            </button>`
          }).join('')}</div>
        </details>`
    }
  },
)
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as Element).closest('studio-menu'))
    document.querySelector<StudioMenu>('studio-menu')?.close()
})
