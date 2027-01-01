import { t } from '../ui/locale.ts'
import { showOverlay } from '../ui/overlay.ts'
import { connections } from './settings.ts'
import type { Role } from '../ai/connections.ts'

// A skipped preflight should never prompt again between exam questions.
let skipped = false
export async function prepareAI(stage: 'practice' | 'exam' | 'request' | 'manual', role?: Role) {
  const manual = stage === 'manual'
  const required = manual || stage === 'request'
  const roles: Role[] = role ? [role] : ['ai', 'stt']
  const locked = roles.filter((r) => connections.requiresUnlock(r))
  if (!manual && !locked.length) {
    skipped = false
    return true
  }
  if (manual && (!connections.configured() || connections.unlocked)) return connections.unlocked
  if (!manual && ((skipped && stage === 'practice') || connections.unlocked)) return !required
  const dialog = document.createElement('dialog')
  dialog.className = 'key-prompt'
  const use = locked.map((r) => t(r === 'ai' ? 'AI 채점' : '음성 전사')).join(t('과 '))
  const intro = stage === 'exam' ? t('아직 시험 시간이 시작되지 않았습니다.') + ' ' : ''
  dialog.innerHTML = `<form autocomplete="off">
    <h2>${t('AI 연결 잠금 해제')}</h2>
    <p>${manual ? t('공통 암호로 저장한 API 키가 잠겨 있습니다.') : intro + t('{use}에 사용할 API 키가 잠겨 있습니다.', { use })}</p>
    <label>${t('앱 공통 암호')}<input type="password" required autofocus autocomplete="off"></label>
    <small>${t('한 번 입력하면 이 탭에서 공통 암호로 저장한 연결을 모두 사용할 수 있습니다.')}</small>
    <p role="alert" class="form-error"></p>
    <div class="form-buttons"><button class="primary" type="submit">${t('잠금 해제')}</button><button type="button">${t(required ? '취소' : '나중에')}</button></div>
  </form>`
  document.body.append(dialog)
  const form = dialog.querySelector('form')!
  const input = form.querySelector('input')!
  const error = form.querySelector('[role=alert]')!
  return new Promise<boolean>((resolve) => {
    dialog.onclose = () => {
      input.value = ''
      dialog.remove()
      if (!dialog.returnValue) return resolve(false)
      const unlocked = dialog.returnValue === 'unlocked'
      if (unlocked || !manual) skipped = !unlocked
      resolve(!required || unlocked)
    }
    form.querySelector<HTMLButtonElement>('[type=button]')!.onclick = () => dialog.close('skip')
    form.onsubmit = async (event) => {
      event.preventDefault()
      if (input.readOnly) return
      input.readOnly = true
      error.textContent = '확인 중…'
      try {
        await connections.unlock(input.value, () => dialog.open)
        if (!dialog.open || !connections.unlocked) return
        if (!required && locked.some((r) => connections.requiresUnlock(r))) {
          form.querySelector('label')!.hidden = true
          input.required = false
          form.querySelector('small')!.textContent = ''
          form.querySelector<HTMLButtonElement>('[type=submit]')!.hidden = true
          form.querySelector<HTMLButtonElement>('[type=button]')!.textContent = '학습 계속하기'
          error.textContent =
            '일부 키가 아직 잠겨 있습니다. 설정 → AI 연결 → 편집에서 해당 키를 다시 등록하세요.'
          return
        }
        dialog.close('unlocked')
      } catch (e) {
        error.textContent = e instanceof Error ? e.message : '잠금 해제에 실패했습니다.'
        input.focus()
      } finally {
        input.value = ''
        input.readOnly = false
      }
    }
    showOverlay(dialog)
  })
}
