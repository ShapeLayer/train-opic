// Route backdrop dismissal through the same cancellable event as Escape.
export function showOverlay(dialog: HTMLDialogElement) {
  dialog.setAttribute('closedby', 'any')
  dialog.showModal()
  if ('closedBy' in HTMLDialogElement.prototype) return

  // Older engines report backdrop clicks on the dialog itself, as they do
  // clicks on its padding. Only a gesture wholly outside should dismiss it.
  const controller = new AbortController()
  const { signal } = controller
  const outside = (event: MouseEvent) => {
    if (event.target !== dialog) return false
    const { left, top, right, bottom } = dialog.getBoundingClientRect()
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom
  }
  let startedOutside = false
  dialog.addEventListener(
    'pointerdown',
    (event) => {
      startedOutside = event.isPrimary && event.button === 0 && outside(event)
    },
    { capture: true, signal },
  )
  dialog.addEventListener(
    'pointercancel',
    () => {
      startedOutside = false
    },
    { signal },
  )
  dialog.addEventListener(
    'click',
    (event) => {
      const dismiss = startedOutside && outside(event)
      startedOutside = false
      if (!dismiss || !dialog.open) return
      if (typeof dialog.requestClose === 'function') dialog.requestClose()
      else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
    },
    { signal },
  )
  dialog.addEventListener('close', () => controller.abort(), { once: true })
}
