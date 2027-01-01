import { currentLocale, isLocale, languages, localeEvents, setLocale, t as tr } from '../ui/locale.ts'
import './audio-settings.ts'
import { notifyError } from '../ui/notifications.ts'
import { downloads, downloadEvents } from '../storage/downloads.ts'
import { prepareWhisper, whisperReady } from '../ai/local-speech.ts'
import { StudyStorage, type StudyManager } from '../storage/study-storage.ts'
import type { Profile, Provider, Model } from '../ai/connections.ts'
declare global {
  interface HTMLElementTagNameMap {
    'studio-settings': StudioSettings
  }
}
import { providerIcons } from './provider-icons.ts'
import { apiURL, requestHeaders, supportsAudioInput, type Config } from '../ai/api.ts'
import { minAppPasswordLength, supportedKey } from '../ai/key-storage.ts'
import { fetchAPI, formatError, readAPIJson, responseError } from '../ai/api-errors.ts'
import {
  authTypes,
  checkedUrl,
  routesFor,
  defaultAuth,
  protocols,
  speechFormats,
  newRoute,
  customProvider,
  providers,
  createProfile,
  roles,
  localModels,
  formats,
  store,
} from '../ai/connections.ts'
import { prepareVoice, stopSpeech, voiceOptions, voiceStatus } from '../voice/player.ts'
import { modelRows } from '../storage/model-cache.ts'
import { autoDownloadLocalModels, localModelDownloadKey, settingsBytes } from './settings-reset.ts'
import { icon as svg, esc, choice, privacyNote } from '../ui/ui.ts'

export const connections = store(localStorage)
const { state } = connections
const privacyPage = () => `<div class="privacy-page">
  <h2>${tr('개인정보 처리')}</h2>
  <p>이 앱은 Google 태그 관리자를 사용합니다. 페이지 방문 정보와 이용 정보가 Google 애널리틱스로 전송됩니다. 하지만 환경설정(AI 연결의 API 키 등)은 별도로 저장되지 않습니다. (정보를 수집하고 추적할 서버 비용이 없습니다!)</p>
  <h3>이 브라우저에 저장되는 정보</h3>
  <p>AI 연결 설정, 녹음 파일과 학습 기록은 이 기기에 저장됩니다. 설정 → 저장소에서 녹음과 기록을 따로 또는 함께 삭제할 수 있습니다.</p>
  <p>파일 → 학습 기록 내보내기에서 앱 설정을 선택하면 AI 연결과 저장된 API 키가 포함됩니다. 암호화한 키는 암호화된 상태로, 평문 키는 누구나 읽을 수 있는 평문으로 저장됩니다. 녹음과 답변, 연결 주소도 암호화되지 않습니다. 브라우저에서 기록을 삭제해도 내려받은 백업 파일은 남습니다.</p>
  <h3>외부 AI로 보내는 정보</h3>
  <p>외부 AI로 전사할 때는 녹음을, 채점할 때는 질문과 답변을 선택한 서버로 보냅니다. 채점에 녹음을 첨부하면 녹음도 함께 전송합니다.</p>
  <h3>API 키 보관 방법</h3>
  <p>설정 → AI 연결에서 연결을 편집할 때 보관 방법을 선택할 수 있습니다. 공용 기기에서는 API 키를 저장하지 마세요.</p>
  <dl>
    <dt>이 탭에서만 사용 · 기본값</dt>
    <dd>API 키를 메모리에만 보관합니다. 탭을 닫거나 새로고침하면 사라집니다.</dd>
    <dt>암호화 저장 · 권장</dt>
    <dd>‘이 브라우저에 API 키 저장’과 ‘앱 공통 암호로 암호화’를 켜고 처음 한 번만 ${minAppPasswordLength}자 이상의 암호를 설정하세요. API 키는 ML-KEM-768과 AES-256-GCM을 사용해 저장합니다. 공통 암호는 저장하지 않으므로 잊어버리면 저장한 키를 삭제하고 다시 등록해야 합니다.</dd>
    <dd>연습 녹음을 시작하거나 녹음 파일을 열 때, 또는 실전 타이머가 시작되기 전에 암호를 묻습니다. ‘나중에’를 선택해도 학습을 계속할 수 있습니다. 답변과 채점 기록은 바로 볼 수 있으며, 전사나 채점에 사용할 키가 잠겨 있으면 요청할 때 암호를 묻습니다. 한 번 입력하면 이 탭에서 모든 암호화 키가 열립니다. 새로고침하거나 AI 연결에서 ‘모든 암호화 키 잠그기’를 누르면 다시 잠깁니다. 설정의 ‘앱 공통 암호’에서 암호를 변경할 수 있습니다.</dd>
    <dt>암호화 없이 저장</dt>
    <dd>‘이 브라우저에 API 키 저장’을 켜고 ‘앱 공통 암호로 암호화’를 끈 뒤 위험을 확인하고 ‘연결 저장’을 누르세요. 키가 브라우저에 평문으로 남아 별도 암호 없이 사용할 수 있습니다.</dd>
  </dl>
  <div class="plain-warning"><strong>API 키를 보호하세요</strong><p>컴퓨터에 설치된 악성 프로그램이 저장된 키를 가져갈 수 있습니다. 암호화한 키도 잠금을 푼 동안에는 악성 스크립트에 노출될 수 있습니다. 누군가 개발자 도구를 열고 낯선 코드를 붙여넣어 실행하라고 해도 절대 따라 하지 마세요.</p></div>
  <h3>저장한 API 키 삭제</h3>
  <p>‘이 브라우저에 API 키 저장’을 끄고 ‘연결 저장’을 누르세요. 이 탭의 메모리에 남은 키는 새로고침하면 사라집니다.</p>
  <a role="link" aria-disabled="true">소스코드 보기</a>
</div>`
const tabs = {
  general: ['settings', '일반'],
  audio: ['headphones', '오디오 장치'],
  voice: ['volume-2', '음성 읽기'],
  stt: ['mic', roles.stt],
  ai: ['sparkles', roles.ai],
  connections: ['sliders-horizontal', 'AI 연결'],
  password: ['lock-keyhole', '앱 공통 암호'],
  cache: ['hard-drive', '저장소'],
  privacy: ['shield', '개인정보 처리'],
}
const button = (cmd: string, title: string, cls = '') =>
  `<button type="button" class="${cls}" data-pref="${esc(cmd)}">${tr(title)}</button>`
const select = (values: Record<string, string>, current: string) =>
  Object.entries(values)
    .map(
      ([id, label]) =>
        `<option value="${esc(id)}" ${id === current ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('')
const providerTitle = (name: string) => (name === 'xAI' ? 'Grok (xAI)' : esc(name))
const brand = (label: string) => {
  const icon = Object.hasOwn(providerIcons, label) ? providerIcons[label] : null
  return `<b class="provider-icon" aria-hidden="true">${icon ? `<img width="23" height="23" alt="" src="${new URL('../provider-icons/' + icon + '.svg', import.meta.url).href}">` : svg('sliders-horizontal')}</b>`
}
const labelFor = (routes: Record<string, { disabled?: boolean } | Config | undefined>) =>
  Object.keys(roles)
    .filter((k) => routes[k] && !('disabled' in routes[k] && routes[k].disabled))
    .map((k) => tr(roles[k]))
    .join(' · ')
const providerSearch = () =>
  `<input class="provider-search" type="search" aria-label="${tr('제공자 검색')}" placeholder="${tr('제공자 검색')}"><small role="status" class="search-empty" hidden>${tr('일치하는 제공자가 없습니다.')}</small>`
function keyStatus(p: Profile) {
  if (p.plainKey) return ' · 평문 저장됨'
  if (p.protectedKey && !supportedKey(p.protectedKey)) return ' · 키 재등록 필요'
  if (p.protectedKey) return connections.key(p.id) ? ' · 잠금 해제됨' : ' · 키 잠김'
  return connections.key(p.id) ? ' · 키 입력됨' : p.needsKey ? ' · 키 재입력 필요' : ''
}
function connectionList(origin: Role | null) {
  if (origin) {
    const available = providers.filter((p) => p.routes[origin])
    return `${button('back', svg('chevron-left') + ' ' + tr(roles[origin]), 'subback')}<h2>${tr('AI 연결 추가')}</h2>
    <p>${tr('{role}에 사용할 제공자를 선택하세요. 저장하면 첫 번째 모델이 선택됩니다.', { role: tr(roles[origin]) })}</p>
    ${providerSearch()}<h3 class="popular">${tr('제공자')}</h3>${available.map(providerRow).join('')}`
  }
  const featured = providers.filter((p, i) => i < 7 || p.label === 'OpenRouter' || p.label === 'xAI')
  return `<h2>${tr('AI 연결')}</h2><p>${tr('제공자를 등록한 뒤 음성 전사와 AI 채점에서 각각 연결과 모델을 선택하세요.')}</p>
    ${privacyNote()}
    ${state.profiles.length ? `<h3>저장된 연결${connections.unlocked ? button('lock-all', '모든 암호화 키 잠그기', 'outline') : ''}</h3>${state.profiles.map((p) => button('edit:' + p.id, `${brand(p.provider)}<span><strong>${esc(p.name)}</strong><small>${providerTitle(p.provider)} · ${labelFor(p.routes) || '사용 안 함'}${keyStatus(p)}</small></span>${tr('편집')} ${svg('chevron-right')}`, 'provider')).join('')}` : ''}
    ${providerSearch()}<h3 class="popular">${tr('주요 제공자')}</h3>${featured.map(providerRow).join('')}
    <details class="more"><summary>${svg('settings')} ${tr('다른 제공자 보기')} ${svg('chevron-right')}</summary>${providers
      .filter((p) => !featured.includes(p))
      .map(providerRow)
      .join('')}</details>`
}
function providerRow(p: Provider) {
  return button(
    'new:' + providers.indexOf(p),
    `${brand(p.label)}<span><strong>${providerTitle(p.label)}</strong><small>${esc(p.description)} · ${labelFor(p.routes)}</small></span><em>${tr('＋ 연결')}</em>`,
    'provider',
  )
}
function methodList(role: Role) {
  const selected = state[role]
  const local =
    role === 'ai'
      ? choice('none', '채점 사용 안 함', '답변을 작성하거나 전사만 합니다.', !selected)
      : Object.entries(localModels)
          .map(([id, label]) =>
            choice(
              'local:' + id,
              'Whisper ' + label,
              '이 기기에서 사용',
              selected?.local === id,
            ),
          )
          .join('')
  const methods = state.profiles.flatMap((p) =>
    routesFor(p, role).flatMap(([route, r], _, all) =>
      r.models.map((m, i) =>
        choice(
          'model:' + p.id + ':' + i + ':' + route,
          p.name + ' · ' + (m.name || m.id || p.provider),
          ({ ...formats, ...speechFormats } as Record<string, string>)[r.format] +
            (all.filter(([, other]) => other.format === r.format).length > 1
              ? ' · ' + (r.path || '기본 URL')
              : '') +
            (m.name ? ' · ' + m.id : '') +
            keyStatus(p),
          selected?.id === p.id && (selected.route ?? role) === route && selected.model === m.id,
        ),
      ),
    ),
  )
  return `<h2>${tr(roles[role])}</h2><p>${tr(role === 'stt' ? '녹음 파일을 글로 옮길 방법을 선택하세요. AI 연결을 사용하면 녹음이 해당 서버로 전송됩니다.' : '연습 답변과 실전 모드 전체를 평가할 모델을 선택하세요. 선택한 서버로 질문과 답변을 보냅니다.')} ${tr('선택하면 바로 저장됩니다.')}</p>
  <h3>${tr(role === 'stt' ? '브라우저에서 전사' : '채점 방법')}</h3>${local}
  ${role === 'stt' ? `<p>${tr(autoDownloadLocalModels()
    ? '앱을 열거나 모델을 바꾸면 선택한 Whisper 모델을 준비합니다. 처음에는 수십~수백 MB를 다운로드합니다. 진행 상황은 알림에서 확인하세요.'
    : '자동 다운로드가 꺼져 있습니다. 선택한 Whisper 모델을 직접 준비하거나 전사할 때 필요한 파일을 다운로드할 수 있습니다.')}</p>
  ${button('prepare-whisper', svg('download') + '선택한 모델 준비', 'outline')}` : ''}<h3>${tr('AI 연결')}</h3>
  ${methods.join('') || `<p>${tr('사용할 수 있는 연결이 없습니다.')}</p>`}
  ${button('add', '＋ AI 연결 추가' + svg('chevron-right'), 'add-link')}`
}
function voiceList() {
  const voice = localStorage.getItem('opic-voice')
    ? JSON.parse(localStorage.getItem('opic-voice')!)
    : 'instant'
  return `<h2>${tr('음성 읽기')}</h2><p>질문과 예시 답변을 읽어 줄 음성을 선택하세요. 선택한 음성은 실전 모드에도 적용됩니다.</p>
  <h3>영어 음성</h3>
  ${['instant', 'system', 'af_heart', 'am_michael'].map((id) => choice(id, voiceOptions[id as keyof typeof voiceOptions], id === 'instant' ? '앱에 포함된 음원으로 바로 재생' : id === 'system' ? '브라우저의 영어 음성 엔진 사용' : 'Kokoro · 최초 1회 약 100MB 다운로드 후 기기에서 합성', voice === id)).join('')}
  <p id="downloadState" role="status"></p>
  ${button('preview', svg('volume-2') + '미리 듣기', 'sound')}<p id="voiceStatus" role="status"></p>`
}
const audioStatus = (checked: boolean) => checked ? '오디오 첨부' : '오디오 첨부 미지원'

function modelOptions(m: Model, format: string) {
  const input = { format, model: m.id }
  const checked = supportsAudioInput({ ...input, audioInput: m.audioInput })
  const supported = supportsAudioInput({ ...input, audioInput: true })
  const status = audioStatus(checked)
  return `<details class="model-options">
    <summary aria-label="모델 옵션 · ${status}">
      ${svg('chevron-right', 14)}<span class="model-option-status">${status}</span>
    </summary>
    <label class="model-audio" title="이 모델이 녹음을 입력으로 받을 수 있으면 체크하세요.">
      <input type="checkbox" class="model-audio-input"
        ${checked ? 'checked' : ''} ${supported ? '' : 'disabled'}
        ${m.audioInput === undefined ? '' : `data-audio-override="${m.audioInput}"`}>
      오디오 첨부 지원
    </label>
  </details>`
}
function modelRow(role: string, m: Model, format: string) {
  return `<div class="model-row">
    <button type="button" class="model-grip" aria-label="모델 순서 변경" title="드래그하거나 위·아래 화살표 키를 눌러 순서 변경">${svg('grip-vertical')}</button>
    <input aria-label="${roles[role.split('-')[0]]} 모델 ID" placeholder="${tr('모델 ID')}" class="model-id" list="models-${esc(role)}" value="${esc(m.id)}">
    <input aria-label="${tr('모델 표시 이름')}" placeholder="${tr('표시 이름 (선택)')}" class="alias" value="${esc(m.name)}">
    <button type="button" data-pref="drop" aria-label="${tr('모델 삭제')}">${svg('trash-2')}<span>${tr('삭제')}</span></button>
    ${role.startsWith('ai') ? modelOptions(m, format) : ''}
  </div>`
}
function apiBlock(id: string, r: Profile['routes'][string]) {
  const ai = id.startsWith('ai')
  const main = id === 'ai' || id === 'stt'
  const choices = ai ? formats : speechFormats
  return `<div class="model-block" data-role="${esc(id)}">
  <div class="api-grid">
  <label>${tr('API 프로토콜')}<select name="${ai ? 'protocol' : 'speechProtocol'}" class="wire-format">${select(choices, r.format)}</select></label>
  <label>${tr('인증 방식')}<select class="wire-auth">${select({ '': '연결 기본값', ...Object.fromEntries(authTypes.map((a) => [a, a])) }, r.auth || '')}</select></label>
  </div>
  <label>${tr('API 경로')}<input class="wire-path" value="${esc(r.path)}" placeholder="비워 두면 기본 URL로 요청"></label>
  <div class="model-tools">${button('fetch', svg('refresh-cw') + ' 모델 불러오기', 'outline')}<small class="model-status" ${id === 'ai' ? 'id="modelStatus"' : ''} role="status"></small></div>
  <datalist id="models-${esc(id)}"></datalist>
  <h3>${tr('모델')}</h3>
  <div class="models">${r.models.map((m) => modelRow(id, m, r.format)).join('')}</div>
  <div class="model-actions">${button('insert:' + id, '＋ 모델 추가', 'outline')}</div>
  <div class="model-order-status" role="status"></div>
  <fieldset class="fetched-models" hidden>
    <legend>${tr('불러온 모델')}</legend>
    <div class="fetched-model-list"></div>
    <small class="fetched-model-empty" hidden>불러온 모델이 모두 추가되어 있습니다.</small>
    ${button('add-fetched', '선택한 모델 추가', 'outline')}
  </fieldset>
  ${main ? '' : button('remove-api', svg('trash-2') + ' 프로토콜 삭제', 'danger')}</div>`
}
function modelEditor(p: Profile) {
  const base = providers.find((v) => v.label === p.provider)
  return (['ai', 'stt'] as const)
    .map((role) => {
      const fallback = base?.routes[role]
      if (!fallback && !p.routes[role]) return ''
      const list = Object.entries(p.routes).filter(([id]) => id === role || id.startsWith(role + '-'))
      const enabled = list.some(([, r]) => !r.disabled)
      if (!list.length && base) list.push([role, createProfile(base).routes[role]])
      return `<div class="api-group" data-use="${role}">
    <label class="api-switch">${role === 'ai' ? 'LLM 사용 · AI 채점' : '음성 전사 사용'}<input type="checkbox" role="switch" name="${role === 'ai' ? 'llm' : 'transcription'}" ${enabled ? 'checked' : ''}></label>
    <div class="api-body" ${enabled ? '' : 'hidden'}>
      <div class="api-list">${list.map(([id, r]) => apiBlock(id, r)).join('')}</div>
      <div class="api-actions">${button('add-api', '＋ API 프로토콜 추가', 'outline')}</div>
    </div></div>`
    })
    .join('')
}
function lockedEditor(p: Profile) {
  const hint = '이 탭에서 공통 암호로 저장된 모든 연결을 잠금 해제합니다.'
  return `${button('back', svg('chevron-left') + ' AI 연결', 'subback')}
 <h2>API 키 잠금 해제</h2>
 <p>${esc(p.name)} · ${esc(p.base)}</p>
 <form data-locked autocomplete="off">
 <label>${tr('앱 공통 암호')}<input type="password" name="passphrase" required autocomplete="off"></label>
 <small>${hint} 암호를 잊었다면 저장한 키를 삭제하고 다시 등록하세요.</small>
 <p role="alert" class="form-error"></p>
 <div class="form-buttons"><button class="primary" type="submit">${tr('잠금 해제')}</button>${button('forget-key', '저장한 키 삭제', 'danger')}</div>
 </form>`
}
function editor(p: Profile, editing: boolean) {
  const unsupported = p.protectedKey && !supportedKey(p.protectedKey)
  if (unsupported) delete p.protectedKey
  if (p.protectedKey && !connections.key(p.id)) return lockedEditor(p)
  const persistByDefault = !editing && !!crypto.subtle
  return `${button('back', svg('chevron-left') + ' AI 연결', 'subback')}
  <h2 class="provider-title">${brand(p.provider)}${providerTitle(p.provider)} 연결</h2>
  ${unsupported ? '<p role="alert">지원하지 않는 저장 형식입니다. API 키를 다시 입력하고 저장하세요.</p>' : ''}
  <form autocomplete="off">
  <label>${tr('연결 ID')}<input required pattern="[a-z0-9_\\-]+" name="profileId" placeholder="my-provider" ${editing ? 'readonly' : ''} value="${esc(p.id)}"></label>
  <small>영문 소문자, 숫자, 하이픈, 밑줄을 사용할 수 있습니다.</small>
  <label>${tr('표시 이름')}<input required name="display" value="${esc(p.name)}" placeholder="내 AI 서버"></label>
  <label>${tr('기본 URL')}<input required type="url" name="base" value="${esc(p.base)}" placeholder="https://example.com/v1"></label>
  ${p.provider === 'Google Vertex AI' ? '<small>PROJECT_ID와 리전을 바꾸고 API 키 칸에 Google Cloud 액세스 토큰을 입력하세요.</small>' : p.provider === 'Amazon Bedrock' ? '<small>사용할 AWS 리전을 지정하고 Bedrock API 키와 모델 또는 추론 프로필 ID를 입력하세요.</small>' : ''}
  <label>${tr('기본 인증 방식')}<select name="auth">${select(Object.fromEntries(authTypes.map((a) => [a, a])), p.auth)}</select></label>
  <label>${tr('API 키')}<input type="password" name="secret" autocomplete="off" placeholder="${tr('인증이 필요할 때 입력')}"></label>
  ${p.provider.startsWith('TimelyAI · ') ? '<small>TimelyAI 연동 키(tgpt_sk_…)를 입력하세요. 모델 ID는 공급사 접두어 없이 입력하세요.</small>' : ''}
  <small>신뢰하는 주소를 사용하고 URL에 키를 넣지 마세요.</small>
  <div class="key-options">
    <label class="key-choice"><input type="checkbox" name="persist" ${persistByDefault || p.protectedKey || p.plainKey ? 'checked' : ''} ${!crypto.subtle && !p.plainKey ? 'disabled' : ''}>${tr('이 브라우저에 API 키 저장')}</label>
    <label class="key-choice encryption-choice"><input type="checkbox" name="encrypt" ${p.plainKey ? '' : 'checked'}>${tr('앱 공통 암호로 암호화 (권장)')}</label>
    <small class="key-note"></small>
    <div class="plain-warning" hidden>
      <strong>주의 · API 키가 평문으로 저장됩니다.</strong>
      <p>컴퓨터에 설치된 악성 프로그램이나 이 페이지에서 실행되는 스크립트가 키를 가져갈 수 있습니다. 누군가 개발자 도구를 열고 낯선 코드를 붙여넣어 실행하라고 해도 절대 따라 하지 마세요.</p>
      <label class="key-choice"><input type="checkbox" name="acceptRisk">위험을 이해했으며 암호화 없이 저장합니다.</label>
    </div>
    <div class="key-passwords" hidden>
      <label>${connections.configured() ? '앱 공통 암호' : '앱 공통 암호 설정'}<input type="password" name="passphrase" autocomplete="off" placeholder="${connections.configured() ? '기존 앱 암호 입력' : `API 키와 다른 ${minAppPasswordLength}자 이상`}"></label>
      <label>${tr('암호 확인')}<input type="password" name="repeatPass" autocomplete="new-password"></label>
    </div>
    ${p.protectedKey ? button('lock-key', '모든 암호화 키 잠그기', 'outline') : ''}
  </div>
  <p class="model-hint">이 서버가 지원하는 프로토콜만 추가하세요. 기본 URL과 API 키는 이 연결의 모든 프로토콜에서 공유합니다.</p><div id="modelEditor">${modelEditor(p)}</div>
  <p class="form-error" role="alert"></p>
  <div class="form-buttons"><button type="submit" class="primary">${tr('연결 저장')}</button>${button('back', '취소')}${editing ? button('remove', '연결 삭제', 'danger') : ''}</div></form>`
}
function passwordPanel() {
  const heading = '<h2>앱 공통 암호 변경</h2>'
  if (!connections.configured()) {
    return heading + '<p>AI 연결에서 API 키를 암호화해 저장하면 앱 공통 암호를 설정할 수 있습니다.</p>'
  }
  return `${heading}
  <p>저장된 API 키를 새 암호로 다시 암호화하고 이 탭에서 잠급니다.</p>
  <form data-change-password>
    <label>현재 암호<input type="password" name="currentPass" autocomplete="current-password" required></label>
    <label>새 암호<input type="password" name="newPass" autocomplete="new-password" minlength="${minAppPasswordLength}" required></label>
    <small>API 키와 다른 ${minAppPasswordLength}자 이상의 암호를 입력하세요.</small>
    <label>새 암호 확인<input type="password" name="repeatPass" autocomplete="new-password" required></label>
    <p class="form-error" role="alert"></p>
    <div class="form-buttons"><button type="submit" class="primary">암호 변경</button></div>
  </form>
  <p class="password-status" role="status"></p>`
}
export type Tab = keyof typeof tabs
type Role = 'ai' | 'stt'
type Fields = Record<
  | 'profileId'
  | 'base'
  | 'display'
  | 'auth'
  | 'secret'
  | 'passphrase'
  | 'repeatPass'
  | 'persist'
  | 'encrypt'
  | 'acceptRisk',
  HTMLInputElement
>
const fields = (form: HTMLFormElement) => form.elements as HTMLFormControlsCollection & Fields
const downloadLabel = '필요한 로컬 모델 자동 다운로드'
const downloadHelp = '로컬 모델을 삭제하더라도 사용 설정된 모델은 자동으로 다시 다운로드될 수 있습니다. 기기 용량과 데이터 네트워크의 사용을 제한하고자 한다면 이 설정을 비활성화하세요.'

function generalPanel() {
  return `<h2>${tr('일반')}</h2>
  <form>
    <label><span>${tr('언어')}</span><select name="locale">${select(languages, currentLocale())}</select></label>
    <div class="general-download">
      <label class="api-switch"><span id="local-download-label">${tr(downloadLabel)}</span>
        <input type="checkbox" name="autoDownloadLocalModels" role="switch" aria-describedby="local-download-help" ${autoDownloadLocalModels() ? 'checked' : ''}>
      </label>
      <small id="local-download-help">${tr(downloadHelp)}</small>
    </div>
  </form>`
}
export class StudioSettings extends HTMLElement {
  tab: Tab
  studyData?: StudyManager
  origin: Role | null = null
  draft: Profile | null = null
  editing = false
  lookups = new Set<AbortController>()
  private cancelModelDrag?: () => void
  status: () => void
  constructor() {
    super()
    this.tab = 'general'
    this.addEventListener('click', (e) => {
      const target = e.target as Element
      if (target.closest('.privacy-note a') && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        return this.show('privacy')
      }
      const b = target.closest<HTMLButtonElement>('[data-pref]')
      if (b) this.act(b.dataset.pref!, b)
    })
    this.addEventListener('change', (e) => this.change(e.target as HTMLInputElement | HTMLSelectElement))
    this.addEventListener('submit', (e) => {
      e.preventDefault()
      const form = e.target as HTMLFormElement
      if (form.hasAttribute('data-change-password')) void this.changePassword(form)
      else void this.submit(form)
    })
    this.addEventListener('input', (e) => {
      const field = e.target as HTMLInputElement
      if (field.matches('.model-id')) {
        this.detectModelAudio(field.closest('.model-row')!)
        this.updateFetchedModels(field.closest<HTMLElement>('.model-block')!)
      }
      if (field.name === 'secret') {
        fields(field.form!).acceptRisk.checked = false
        this.keyOptions()
      }
      if (field.matches('.provider-search')) {
        const query = field.value.trim().toLowerCase()
        const more = this.querySelector<HTMLDetailsElement>('.more')
        const rows = [...this.querySelectorAll<HTMLButtonElement>('[data-pref^="new:"]')]
        for (const row of rows) row.hidden = !row.textContent?.toLowerCase().includes(query)
        this.querySelector<HTMLElement>('.popular')!.hidden = !rows.some(
          (row) => !row.hidden && !row.closest('.more'),
        )
        this.querySelector<HTMLElement>('.search-empty')!.hidden = rows.some((row) => !row.hidden)
        if (more) {
          more.hidden = !more.querySelector('button:not([hidden])')
          more.open = !!query
        }
        return
      }
      const routeChanged = field.matches('.wire-format,.wire-auth,.wire-path')
      if (['base', 'auth'].includes(field.name) || routeChanged) {
        if (field.name === 'base' || field.name === 'auth' || field.matches('.wire-auth'))
          this.querySelector<HTMLInputElement>('[name=secret]')!.value = ''
        this.keyOptions()
        if (field.matches('.wire-path')) this.showLookup()
      }
      if (['base', 'auth', 'secret'].includes(field.name) || routeChanged) {
        this.lookups.forEach((lookup) => lookup.abort())
        this.querySelectorAll<HTMLElement>('.model-block').forEach((block) => this.clearFetchedModels(block))
      }
    })
    this.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.cancelModelDrag) {
        this.cancelModelDrag()
        e.preventDefault()
        return
      }
      const grip = (e.target as Element).closest<HTMLButtonElement>('.model-grip')
      if (grip && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        const row = grip.closest<HTMLElement>('.model-row')!
        const up = e.key === 'ArrowUp'
        const neighbor = up ? row.previousElementSibling : row.nextElementSibling
        if (neighbor) this.moveModel(row, neighbor, up)
        return
      }
      if (e.key === 'Escape' && !this.querySelector(':popover-open') && !this.querySelector('dialog[open]'))
        this.act(this.draft || this.origin ? 'back' : 'exit')
    })
    this.addEventListener('pointerdown', (e) => this.startModelDrag(e))
    this.status = () => {
      const el = this.querySelector('#downloadState')
      if (!el) return
      const value = voiceStatus()
      el.textContent = !['af_heart', 'am_michael'].includes(
        this.querySelector<HTMLInputElement>(':checked')?.value ?? '',
      )
        ? ''
        : value === 'ready'
          ? '음성 엔진 준비 완료'
          : value === 'idle'
            ? '다음 재생 시 음성 엔진을 준비합니다.'
            : value === 'error'
              ? '준비 실패 · 미리 듣기로 다시 시도하세요.'
              : value === 100
                ? '음성 엔진 시작 중…'
                : '음성 엔진 다운로드 중 · ' + value + '%'
    }
  }
  private updatePrepareButton = () => {
    const button = this.querySelector<HTMLButtonElement>('[data-pref="prepare-whisper"]')
    if (!button) return
    const size = state.stt?.local
    button.hidden = !size
    if (!size) return
    const active = downloads.get(size)?.state === 'active'
    const ready = whisperReady(size)
    button.disabled = active || ready
    const label = active ? '모델 준비 중…' : ready ? '모델 준비 완료' : '선택한 모델 준비'
    if (button.textContent !== label) button.innerHTML = svg(ready ? 'check' : 'download') + label
  }
  private updateLocale = () => {
    const title = this.querySelector('.pref-title button')
    title?.setAttribute('aria-label', tr('설정 닫고 이전 화면으로 돌아가기'))
    const titleLabel = title?.querySelector('span')
    if (titleLabel) titleLabel.textContent = tr('설정')
    const nav = this.querySelector('.pref-layout nav')
    nav?.setAttribute('aria-label', tr('설정 항목'))
    for (const [id, [, label]] of Object.entries(tabs)) {
      const button = nav?.querySelector(`[data-pref="tab:${id}"]`)
      button?.setAttribute('aria-label', tr(label))
      const text = button?.querySelector('span')
      if (text) text.textContent = tr(label)
    }
    const locale = this.querySelector<HTMLSelectElement>('[name=locale]')
    if (locale) {
      locale.value = currentLocale()
      this.querySelector('.pref-inner h2')!.textContent = tr('일반')
      locale.closest('label')!.querySelector('span')!.textContent = tr('언어')
      this.querySelector('#local-download-label')!.textContent = tr(downloadLabel)
      this.querySelector('#local-download-help')!.textContent = tr(downloadHelp)
    }
  }
  connectedCallback() {
    downloadEvents.addEventListener('change', this.updatePrepareButton)
    window.addEventListener('voice-status', this.status)
    localeEvents.addEventListener('change', this.updateLocale)
  }
  disconnectedCallback() {
    this.cancelModelDrag?.()
    downloadEvents.removeEventListener('change', this.updatePrepareButton)
    window.removeEventListener('voice-status', this.status)
    localeEvents.removeEventListener('change', this.updateLocale)
    this.lookups.forEach((lookup) => lookup.abort())
  }
  show(tab: Tab = 'general', profileId?: string): void {
    this.origin = null
    this.tab = tab
    this.draft = null
    if (profileId) return void this.act('edit:' + profileId)
    this.paint()
  }
  paint() {
    this.cancelModelDrag?.()
    stopSpeech()
    this.lookups.forEach((lookup) => lookup.abort())
    const body = this.draft
      ? editor(this.draft, this.editing)
      : this.tab === 'general'
        ? generalPanel()
      : this.tab === 'connections'
        ? connectionList(this.origin)
        : this.tab === 'voice'
          ? voiceList()
          : this.tab === 'cache'
            ? `<h2>${tr('저장소')}</h2><study-storage></study-storage>`
            : this.tab === 'privacy'
              ? privacyPage()
              : this.tab === 'audio'
                ? `<h2>${tr('오디오 장치')}</h2><audio-settings></audio-settings>`
                : this.tab === 'password'
                  ? passwordPanel()
                  : methodList(this.tab)
    if (!this.querySelector('.pref-layout')) {
      this.innerHTML = `<div class="pref-layout">
        <aside>
          <div class="pref-title"><button type="button" data-pref="exit" aria-label="${tr('설정 닫고 이전 화면으로 돌아가기')}">${svg('chevron-left')}<span>${tr('설정')}</span></button></div>
          <nav aria-label="${tr('설정 항목')}">${Object.entries(tabs)
            .map(
              ([id, [icon, title]]) =>
                `<button type="button" data-pref="tab:${id}" aria-label="${tr(title)}">${svg(icon)}<span>${tr(title)}</span></button>`,
            )
            .join('')}</nav>
        </aside>
        <div class="pref-body"><div class="pref-inner"></div></div></div>`
    }
    for (const item of this.querySelectorAll<HTMLButtonElement>('nav [data-pref]')) {
      const active = item.dataset.pref === 'tab:' + this.tab
      item.classList.toggle('selected', active)
      if (active) item.setAttribute('aria-current', 'page')
      else item.removeAttribute('aria-current')
    }
    this.querySelector('.pref-inner')!.innerHTML = body
    this.updatePrepareButton()
    this.querySelector('.pref-body')!.scrollTop = 0
    const study = this.querySelector('study-storage')
    if (study instanceof StudyStorage && this.studyData)
      void study.manage({
        study: this.studyData,
        models: modelRows,
        settings: () => settingsBytes(localStorage),
        reset: () => connections.reset(),
        voiceStatus,
      })
    if (this.draft) {
      const form = this.querySelector('form')
      if (form?.hasAttribute('data-locked')) {
        fields(form).passphrase.focus()
        return
      }
      fields(form!).secret.value = connections.key(this.draft.id)
      this.keyOptions()
      this.showLookup()
    }
    this.status()
    this.querySelector('h2')!.tabIndex = -1
    this.querySelector('h2')!.focus({ preventScroll: true })
  }
  keyOptions() {
    const p = this.draft!
    const form = this.querySelector('form')!
    const f = fields(form)
    const key = f.secret.value.trim()
    const saved = !!p.protectedKey
    const unchanged =
      saved &&
      connections.key(p.id) === key &&
      f.base.value === p.base &&
      f.auth.value === p.auth
    const persist = f.persist.checked && (this.editing || !!key)
    const plain = persist && !f.encrypt.checked
    form.querySelector<HTMLElement>('.encryption-choice')!.hidden = !f.persist.checked
    form.querySelector<HTMLElement>('.plain-warning')!.hidden = !plain
    f.acceptRisk.required = plain
    if (!plain) f.acceptRisk.checked = false
    const needsPassword = persist && f.encrypt.checked && !unchanged && !connections.unlocked
    form.querySelector<HTMLElement>('.key-passwords')!.hidden = !needsPassword
    f.passphrase.required = needsPassword
    f.repeatPass.required = needsPassword && !connections.configured()
    f.repeatPass.closest('label')!.hidden = !f.repeatPass.required
    if (!needsPassword) f.passphrase.value = f.repeatPass.value = ''
    form.querySelector('.key-note')!.textContent = !crypto.subtle
      ? '브라우저 저장에는 HTTPS 또는 localhost가 필요합니다.'
      : !f.persist.checked
        ? saved || p.plainKey
          ? '연결을 저장하면 브라우저에 저장한 키가 삭제되고 이 탭의 메모리에만 남습니다.'
          : 'API 키는 이 탭의 메모리에만 보관됩니다. 새로고침하면 키가 사라집니다.'
        : !persist
          ? '저장할 API 키를 입력하세요.'
          : plain
            ? '새로고침 후에도 암호 입력 없이 키를 사용합니다. 공용 기기에서는 저장하지 마세요.'
            : !connections.configured()
              ? '모든 AI 연결에 사용할 암호를 한 번 설정하세요. 암호는 저장하거나 복구할 수 없습니다.'
              : connections.unlocked
                ? '앱 공통 암호를 사용합니다. 새로고침하면 모든 암호화 키가 다시 잠깁니다.'
                : '이미 설정한 앱 공통 암호를 입력하세요.'
  }
  showLookup() {
    for (const block of this.querySelectorAll<HTMLElement>('.model-block')) {
      const format = block.querySelector<HTMLSelectElement>('.wire-format')!.value
      block.querySelector<HTMLElement>('.model-tools')!.hidden =
        !['chat', 'responses', 'ollama', 'claude', 'gemini', 'audio', 'cohere'].includes(format) ||
        !block.querySelector<HTMLInputElement>('.wire-path')!.value
    }
  }
  change(t: HTMLInputElement | HTMLSelectElement) {
    if (t.name === 'locale' && isLocale(t.value)) {
      setLocale(t.value)
      return
    }
    if (t instanceof HTMLInputElement && t.name === 'autoDownloadLocalModels') {
      if (t.checked) localStorage.removeItem(localModelDownloadKey)
      else localStorage.setItem(localModelDownloadKey, 'off')
      return
    }
    if (t instanceof HTMLInputElement && t.matches('.model-audio-input')) {
      t.dataset.audioOverride = String(t.checked)
      this.updateModelAudioStatus(t)
      return
    }
    if (t.matches('.fetched-model-list input'))
      return this.updateFetchedModels(t.closest<HTMLElement>('.model-block')!)
    if (t.name === 'persist' || t.name === 'encrypt') {
      if (t.name === 'persist') fields(t.form!).encrypt.checked = true
      return this.keyOptions()
    }
    if (t instanceof HTMLInputElement && t.getAttribute('role') === 'switch') {
      t.closest('.api-group')!.querySelector<HTMLElement>('.api-body')!.hidden = !t.checked
      return
    }
    if (t.classList.contains('wire-format')) {
      const block = t.closest('.model-block')!
      const format = t.value
      block.querySelectorAll('.model-row').forEach((row) => this.detectModelAudio(row))
      const base = fields(t.form!).base
      if (
        this.draft?.provider === customProvider &&
        ['http://localhost:8000/v1', 'http://localhost:11434', 'http://localhost:8080'].includes(
          base.value,
        ) &&
        !fields(t.form!).secret.value &&
        this.querySelectorAll('.api-body:not([hidden]) .model-block').length === 1
      ) {
        if (format === 'ollama') base.value = 'http://localhost:11434'
        else if (format === 'cpp') base.value = 'http://localhost:8080'
        else if (['chat', 'responses', 'audio'].includes(format)) base.value = 'http://localhost:8000/v1'
      }
      block.querySelector<HTMLInputElement>('.wire-path')!.value = protocols[format]
      const auth = defaultAuth(format)
      block.querySelector<HTMLSelectElement>('.wire-auth')!.value =
        auth === fields(t.form!).auth.value ? '' : auth
      this.showLookup()
      return
    }
    if (t.name !== 'method') return
    if (this.tab === 'voice') {
      stopSpeech()
      localStorage.setItem('opic-voice', JSON.stringify(t.value))
      this.querySelector('#voiceStatus')!.textContent = ''
      prepareVoice(t.value)
      this.status()
      return
    }
    if (this.tab !== 'stt' && this.tab !== 'ai') return
    const [kind, id, i, route] = t.value.split(':')
    const profile = state.profiles.find((p) => p.id === id)
    try {
      connections.select(
        this.tab,
        kind === 'none'
          ? null
          : kind === 'local'
            ? { local: id }
            : { id, route, model: profile!.routes[route].models[+i].id },
      )
    } catch (e) {
      this.paint()
      alert(e instanceof Error ? e.message : String(e))
      return
    }
    if (this.tab === 'stt') this.updatePrepareButton()
    if (kind === 'local') prepareWhisper(id)
    if (profile?.needsKey && !connections.key(id)) {
      this.origin = this.tab
      this.act('edit:' + id)
    }
  }
  act(command: string, b?: HTMLButtonElement): void | boolean | Promise<void> {
    const [op, id] = command.split(':')
    if (op === 'prepare-whisper' && state.stt?.local) return prepareWhisper(state.stt.local, true)
    if (op === 'exit') return this.dispatchEvent(new Event('leave'))
    if (op === 'tab') return this.show(id as Tab)
    if (op === 'preview') return this.dispatchEvent(new CustomEvent('preview', { detail: b }))
    if (op === 'add' && (this.tab === 'stt' || this.tab === 'ai')) {
      this.origin = this.tab
      this.tab = 'connections'
    }
    if (op === 'edit' || op === 'new') {
      this.tab = 'connections'
      this.editing = op === 'edit'
      if (this.editing) this.draft = structuredClone(state.profiles.find((p) => p.id === id)!)
      else {
        const p = providers[+id]
        this.draft = createProfile(p)
        if (p.label === customProvider && this.origin === 'stt') this.draft = createProfile(p, 'audio')
        const slug =
          p.label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'custom'
        this.draft.id = slug
        let i = 2
        while (state.profiles.some((p) => p.id === this.draft!.id)) this.draft.id = slug + '-' + i++
        if (this.draft.id !== slug) this.draft.name += ' ' + (i - 1)
      }
    }
    if (op === 'back') {
      if (this.draft && this.origin && !this.editing) {
        this.draft = null
        return this.paint()
      }
      this.draft = null
      this.tab = this.origin || 'connections'
      this.origin = null
    }
    if (op === 'add-api') {
      const group = b!.closest<HTMLElement>('.api-group')!
      const role = group.dataset.use!
      const used = [...group.querySelectorAll<HTMLSelectElement>('.wire-format')].map((el) => el.value)
      const format =
        Object.keys(role === 'ai' ? formats : speechFormats).find((f) => !used.includes(f)) ?? used[0]
      let n = 2
      while (group.querySelector('[data-role="' + role + '-' + n + '"]')) n++
      const route = newRoute(format)
      const auth = defaultAuth(format)
      if (auth !== fields(b!.form!).auth.value) route.auth = auth
      const list = group.querySelector('.api-list')!
      list.insertAdjacentHTML('beforeend', apiBlock(role + '-' + n, route))
      this.showLookup()
      list.lastElementChild!.querySelector('select')!.focus()
      return
    }
    if (op === 'remove-api') return b!.closest('.model-block')!.remove()
    if (op === 'insert') {
      const block = b!.closest('.model-block')!
      const parent = block.querySelector('.models')!
      const format = block.querySelector<HTMLSelectElement>('.wire-format')!.value
      parent.insertAdjacentHTML('beforeend', modelRow(id, { id: '', name: '' }, format))
      return parent.lastElementChild!.querySelector('input')!.focus()
    }
    if (op === 'drop') {
      const block = b!.closest<HTMLElement>('.model-block')!
      b!.closest('.model-row')!.remove()
      return this.updateFetchedModels(block)
    }
    if (op === 'add-fetched') return this.addFetchedModels(b!.closest<HTMLElement>('.model-block')!)
    if (op === 'fetch') return this.fetchModels(b!)
    if (op === 'lock-all') {
      connections.lock()
      return this.paint()
    }
    if (op === 'lock-key' || op === 'forget-key') {
      const p = this.draft!
      if (op === 'lock-key') {
        connections.lock()
        return this.act('back')
      }
      if (!confirm('저장된 API 키를 삭제할까요? 연결 설정과 모델 목록은 유지됩니다.')) return
      const updated = structuredClone(p)
      delete updated.protectedKey
      try {
        connections.upsert(updated, '')
      } catch {
        alert('키를 삭제하지 못했습니다. 새로고침 후 다시 시도하세요.')
        return
      }
      this.draft = structuredClone(updated)
      return this.paint()
    }
    if (op === 'remove') {
      if (!confirm('연결을 삭제할까요? 사용 중인 전사는 Whisper Base로 바뀌고 채점은 꺼집니다.')) return
      try {
        connections.remove(this.draft!.id)
      } catch {
        alert('연결을 삭제하지 못했습니다. 새로고침 후 다시 시도하세요.')
        return
      }
      return this.act('back')
    }
    this.paint()
  }
  private clearFetchedModels(block: HTMLElement) {
    block.querySelector<HTMLElement>('.fetched-models')!.hidden = true
    block.querySelectorAll('datalist,.model-status,.fetched-model-list').forEach((el) => el.replaceChildren())
  }
  private moveModel(row: HTMLElement, target: Element, before: boolean) {
    if (before) target.before(row)
    else target.after(row)
    row.querySelector<HTMLButtonElement>('.model-grip')!.focus()
    const name = row.querySelector<HTMLInputElement>('.model-id')!.value.trim() || '모델'
    const position = [...row.parentElement!.children].indexOf(row) + 1
    row.closest('.model-block')!.querySelector('.model-order-status')!.textContent = `${name}, ${position}번째로 이동`
  }
  private startModelDrag(e: PointerEvent) {
    const grip = (e.target as Element).closest<HTMLButtonElement>('.model-grip')
    if (!grip || !e.isPrimary || e.button !== 0 || this.cancelModelDrag) return
    const row = grip.closest<HTMLElement>('.model-row')!
    const list = row.parentElement!
    if (list.children.length < 2) return
    const scroller = this.querySelector<HTMLElement>('.pref-body')!
    const controller = new AbortController()
    const { signal } = controller
    let marker: HTMLElement | undefined
    let preview: HTMLElement | undefined
    let point = e
    let frame = 0
    const findDrop = () => {
      marker?.removeAttribute('data-drop')
      marker = undefined
      const { clientX: x, clientY: y } = point
      const rect = list.getBoundingClientRect()
      const viewport = scroller.getBoundingClientRect()
      if (x < rect.left || x > rect.right || y < Math.max(rect.top, viewport.top) ||
          y > Math.min(rect.bottom, viewport.bottom)) return
      const rows = [...list.children] as HTMLElement[]
      const next = rows.find((item) => {
        const bounds = item.getBoundingClientRect()
        return y < (bounds.top + bounds.bottom) / 2
      })
      const target = next ?? rows.at(-1)!
      if (target === row || next === row.nextElementSibling) return
      marker = target
      marker.dataset.drop = next ? 'before' : 'after'
    }
    const track = () => {
      frame = 0
      const bounds = scroller.getBoundingClientRect()
      const { clientY: y } = point
      const delta = y >= bounds.top && y < bounds.top + 32 ? -10 : y <= bounds.bottom && y > bounds.bottom - 32 ? 10 : 0
      const previous = scroller.scrollTop
      if (delta) scroller.scrollTop += delta
      findDrop()
      if (scroller.scrollTop !== previous) frame = requestAnimationFrame(track)
    }
    const clear = () => {
      this.cancelModelDrag = undefined
      controller.abort()
      cancelAnimationFrame(frame)
      preview?.remove()
      marker?.removeAttribute('data-drop')
      row.removeAttribute('data-dragging')
      if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId)
    }
    this.cancelModelDrag = clear
    grip.setPointerCapture(e.pointerId)
    grip.addEventListener('pointermove', (event) => {
      if (event.pointerId !== e.pointerId) return
      point = event
      if (!preview) {
        const id = row.querySelector<HTMLInputElement>('.model-id')!.value.trim()
        const alias = row.querySelector<HTMLInputElement>('.alias')!.value.trim()
        const name = alias && id && alias !== id ? `${alias} (${id})` : alias || id || '새 모델'
        preview = document.createElement('div')
        preview.className = 'model-drag-preview'
        preview.setAttribute('aria-hidden', 'true')
        preview.innerHTML = `${svg('grip-vertical')}<span>${esc(name)}</span>`
        document.body.append(preview)
        row.dataset.dragging = ''
      }
      const x = Math.max(8, Math.min(event.clientX + 14, window.innerWidth - preview.offsetWidth - 8))
      const y = event.clientY + preview.offsetHeight + 22 < window.innerHeight
        ? event.clientY + 14
        : Math.max(8, event.clientY - preview.offsetHeight - 14)
      preview.style.transform = `translate(${x}px, ${y}px)`
      if (!frame) frame = requestAnimationFrame(track)
    }, { signal })
    grip.addEventListener('pointerup', (event) => {
      if (event.pointerId !== e.pointerId) return
      if (row.hasAttribute('data-dragging')) {
        point = event
        findDrop()
      }
      const target = marker
      const before = target?.dataset.drop === 'before'
      clear()
      if (target) this.moveModel(row, target, before)
    }, { signal })
    grip.addEventListener('lostpointercapture', clear, { signal })
  }
  private updateFetchedModels(block: HTMLElement) {
    const added = new Set(
      [...block.querySelectorAll<HTMLInputElement>('.model-id')].map((input) => input.value.trim()),
    )
    const options = [...block.querySelectorAll<HTMLInputElement>('.fetched-model-list input')]
    for (const option of options) {
      option.disabled = added.has(option.value)
      option.closest('label')!.hidden = option.disabled
      if (option.disabled) option.checked = false
    }
    block.querySelector<HTMLElement>('.fetched-model-empty')!.hidden = options.some((option) => !option.disabled)
    block.querySelector<HTMLButtonElement>('[data-pref="add-fetched"]')!.disabled =
      !options.some((option) => option.checked)
  }
  private detectModelAudio(row: Element) {
    const checkbox = row.querySelector<HTMLInputElement>('.model-audio-input')
    if (!checkbox) return
    const format = row.closest('.model-block')!.querySelector<HTMLSelectElement>('.wire-format')!.value
    const model = row.querySelector<HTMLInputElement>('.model-id')!.value.trim()
    delete checkbox.dataset.audioOverride
    checkbox.disabled = !supportsAudioInput({ format, model, audioInput: true })
    checkbox.checked = supportsAudioInput({ format, model })
    this.updateModelAudioStatus(checkbox)
  }
  private updateModelAudioStatus(checkbox: HTMLInputElement) {
    const summary = checkbox.closest('.model-options')!.querySelector('summary')!
    const status = audioStatus(checkbox.checked)
    summary.querySelector('.model-option-status')!.textContent = status
    summary.setAttribute('aria-label', '모델 옵션 · ' + status)
  }
  private addFetchedModels(block: HTMLElement) {
    this.updateFetchedModels(block)
    const selected = [...block.querySelectorAll<HTMLInputElement>('.fetched-model-list input:checked')]
    if (!selected.length) return
    const models = block.querySelector('.models')!
    const format = block.querySelector<HTMLSelectElement>('.wire-format')!.value
    const blankIds = [...models.querySelectorAll<HTMLInputElement>('.model-id')].filter(
      (input) =>
        !input.value.trim() && !input.closest('.model-row')!.querySelector<HTMLInputElement>('.alias')!.value.trim(),
    )
    for (const option of selected) {
      const blank = blankIds.shift()
      if (blank) {
        blank.value = option.value
        this.detectModelAudio(blank.closest('.model-row')!)
      } else models.insertAdjacentHTML('beforeend', modelRow(block.dataset.role!, { id: option.value, name: '' }, format))
    }
    this.updateFetchedModels(block)
    block.querySelector('.model-status')!.textContent = `${selected.length}개 모델을 추가했습니다.`
    const next =
      block.querySelector<HTMLInputElement>('.fetched-model-list input:enabled') ??
      block.querySelector<HTMLButtonElement>('[data-pref="fetch"]')!
    next.focus()
  }
  async fetchModels(b: HTMLButtonElement) {
    const f = fields(b.form!)
    const block = b.closest<HTMLElement>('.model-block')!
    const status = block.querySelector('.model-status')!
    const format = block.querySelector<HTMLSelectElement>('.wire-format')!.value
    const ctrl = new AbortController()
    this.lookups.add(ctrl)
    this.clearFetchedModels(block)
    b.disabled = true
    status.textContent = '모델 목록을 확인하고 있습니다…'
    try {
      const base = new URL(checkedUrl(f.base.value))
      base.pathname = base.pathname.replace(/\/$/, '') + (format === 'ollama' ? '/api/tags' : '/models')
      const url = apiURL(format, base.href)
      const auth = block.querySelector<HTMLSelectElement>('.wire-auth')!.value || f.auth.value
      const key = f.secret.value.trim()
      const headers = requestHeaders(format, auth, key, url)
      const response = await fetchAPI(url, {
        headers,
        signal: ctrl.signal,
        credentials: 'omit',
        redirect: 'error',
      })
      if (!response.ok) throw responseError(response, await response.text(), key)
      const { data, body } = await readAPIJson(response, key)
      if (ctrl.signal.aborted || !block.isConnected) return
      if (data?.error) throw responseError(response, body, key)
      const entries: { id?: unknown; name?: unknown }[] = data?.data ?? data?.models
      if (!Array.isArray(entries)) throw formatError(response, body, key, '응답에서 모델 목록을 찾지 못했습니다.')
      const ids = entries
        .map((m) => (format === 'gemini' ? m?.name : m?.id || m?.name))
        .filter((id): id is string => typeof id === 'string')
        .map((id) => (format === 'gemini' ? id.replace(/^models\//, '') : id).trim())
        .filter(Boolean)
      const models = [...new Set(ids)]
      block.querySelector('datalist')!.innerHTML = models
        .map((id) => `<option value="${esc(id)}"></option>`)
        .join('')
      block.querySelector('.fetched-model-list')!.innerHTML = models
        .map((id) => `<label><input type="checkbox" value="${esc(id)}"><span>${esc(id)}</span></label>`)
        .join('')
      this.updateFetchedModels(block)
      block.querySelector<HTMLElement>('.fetched-models')!.hidden = !models.length
      status.textContent = models.length ? `${models.length}개 모델을 불러왔습니다.` : '표시할 모델이 없습니다.'
    } catch (error) {
      if (!ctrl.signal.aborted && block.isConnected) {
        status.textContent = '모델 목록을 불러오지 못했습니다.'
        notifyError('모델 조회', error)
      }
    } finally {
      this.lookups.delete(ctrl)
      b.disabled = false
    }
  }
  private async changePassword(form: HTMLFormElement) {
    if (form.inert) return
    const current = form.querySelector<HTMLInputElement>('[name=currentPass]')!
    const next = form.querySelector<HTMLInputElement>('[name=newPass]')!
    const repeat = form.querySelector<HTMLInputElement>('[name=repeatPass]')!
    const error = form.querySelector('.form-error')!
    const status = this.querySelector('.password-status')!
    error.textContent = ''
    status.textContent = ''
    if (next.value !== repeat.value) {
      error.textContent = '새 암호가 일치하지 않습니다.'
      repeat.focus()
      return
    }
    form.inert = true
    status.textContent = '암호 변경 중…'
    try {
      await connections.changePassword(current.value, next.value, () => this.contains(form) && form.isConnected)
      if (!form.isConnected) return
      form.reset()
      status.textContent = '앱 공통 암호를 변경했습니다. 새 암호로 잠금을 해제할 수 있습니다.'
    } catch (e) {
      status.textContent = ''
      form.inert = false
      error.textContent = e instanceof Error ? e.message : '암호를 변경하지 못했습니다.'
    } finally {
      current.value = ''
      form.inert = false
      if (form.isConnected) current.focus()
    }
  }
  async submit(form: HTMLFormElement) {
    if (form.inert) return
    const f = fields(form)
    form.inert = true
    try {
      const p = structuredClone(this.draft!)
      if (form.hasAttribute('data-locked')) {
        await connections.unlock(f.passphrase.value, () => form.isConnected)
        if (!form.isConnected) return
        this.draft = structuredClone(state.profiles.find((x) => x.id === p.id)!)
        if (!connections.key(p.id)) {
          throw Error('이 연결의 저장된 키를 열 수 없습니다. 키를 다시 등록하세요.')
        }
        if (this.origin) return this.act('back')
        return this.paint()
      }
      p.id = f.profileId.value
      if (!this.editing && state.profiles.some((x) => x.id === p.id))
        throw Error('이미 사용 중인 연결 ID입니다.')
      p.name = f.display.value.trim()
      if (!p.name) throw Error('표시 이름을 입력하세요.')
      p.base = checkedUrl(f.base.value)
      p.auth = f.auth.value
      const key = f.secret.value.trim()
      p.needsKey = !!key
      p.routes = {}
      for (const group of form.querySelectorAll<HTMLElement>('.api-group')) {
        const role = group.dataset.use!
        const disabled = !group.querySelector<HTMLInputElement>('[role=switch]')!.checked
        const seen = new Set<string>()
        for (const block of group.querySelectorAll<HTMLElement>('.model-block')) {
          const id = block.dataset.role!
          const format = block.querySelector<HTMLSelectElement>('.wire-format')!.value
          const path = block.querySelector<HTMLInputElement>('.wire-path')!.value.trim()
          const auth = block.querySelector<HTMLSelectElement>('.wire-auth')!.value
          if (path && (!/^\/(?!\/)/.test(path) || /[?#\\]/.test(path)))
            throw Error('API 경로는 /로 시작하세요. 쿼리 문자열은 기본 URL에 입력하세요.')
          if (!disabled && seen.has(format + ':' + path))
            throw Error('같은 프로토콜과 경로의 모델은 한 곳에 추가하세요.')
          seen.add(format + ':' + path)
          const models = [...block.querySelectorAll('.model-row')].map((row) => {
            const audio = row.querySelector<HTMLInputElement>('.model-audio-input')?.dataset.audioOverride
            return {
              id: row.querySelector<HTMLInputElement>('.model-id')!.value.trim(),
              name: row.querySelector<HTMLInputElement>('.alias')!.value.trim(),
              ...(audio === 'true' || audio === 'false' ? { audioInput: audio === 'true' } : {}),
            }
          })
          if (!disabled) {
            if (!models.length || (!['raw', 'cpp'].includes(format) && models.some((m) => !m.id)))
              throw Error(roles[role] + ' 모델 ID를 입력하거나 사용을 끄세요.')
            if (new Set(models.map((m) => m.id)).size !== models.length)
              throw Error('같은 프로토콜에 모델 ID가 중복됩니다.')
          }
          p.routes[id] = { format, path, auth, disabled, models }
        }
      }
      if (this.origin && !routesFor(p, this.origin).length)
        throw Error(roles[this.origin] + '을 켜고 모델을 등록하세요.')
      const persist = f.persist.checked && (this.editing || !!key)
      const plain = persist && !f.encrypt.checked
      if (persist && !crypto.subtle) throw Error('저장하려면 HTTPS 또는 localhost에서 열어 주세요.')
      if (plain && !f.acceptRisk.checked) throw Error('평문 저장 위험을 확인하세요.')
      if (persist && !key) throw Error('저장할 API 키를 입력하세요.')
      const selectRole = !this.editing && this.origin ? this.origin : undefined
      const encrypt = persist && !plain
      if (!encrypt) delete p.protectedKey
      if (
        encrypt &&
        (!p.protectedKey ||
          connections.key(p.id) !== key ||
          p.base !== this.draft!.base ||
          p.auth !== this.draft!.auth)
      ) {
        if (!connections.configured() && f.passphrase.value !== f.repeatPass.value)
          throw Error('앱 암호가 일치하지 않습니다.')
        await connections.saveEncrypted(p, key, f.passphrase.value, selectRole, () => form.isConnected)
        if (!form.isConnected) return
      } else connections.upsert(p, key, selectRole, plain)
      this.draft = null
      this.act('back')
    } catch (e) {
      const message = form.querySelector('.form-error')!
      message.textContent = e instanceof Error ? e.message : String(e)
      message.scrollIntoView({ block: 'nearest' })
    } finally {
      form.inert = false
      f.passphrase.value = ''
      if (f.repeatPass) f.repeatPass.value = ''
    }
  }
}
customElements.define('studio-settings', StudioSettings)
