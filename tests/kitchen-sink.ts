import { modelTitle } from '../src/storage/model-storage.ts'
import '../src/ui/notifications.ts'
import { showOverlay } from '../src/ui/overlay.ts'
import { StudyStorage } from '../src/storage/study-storage.ts'
import '../src/ui/menu.ts'
import '../src/ui/answer-player.ts'
import type { StudioMenu } from '../src/ui/menu.ts'
import { btn, choice, header, icon, privacyNote, questionCard, tabs, wave } from '../src/ui/ui.ts'
import icons from '../src/ui/icons.ts'
import { bank } from '../src/questions/questions.ts'
import { clipIndex } from '../src/voice/clips.ts'
import { SpeechReview } from '../src/analysis/timeline.ts'
import { measure } from '../src/analysis/timing.ts'

const names = [
  '색상과 글자',
  '메뉴와 탭',
  '버튼과 상태',
  '입력과 선택',
  '문제은행',
  '질문과 녹음',
  '전사와 채점',
  '시험과 기록',
  '설정과 저장소',
  '대화상자',
  'HTML 기본 요소',
  '아이콘',
]
const clip = './voice/clips/0.mp3'
const samples = [
  `<div class="swatches">${['ink', 'muted', 'accent', 'primary', 'primary-hover', 'focus', 'danger', 'line', 'hover', 'hover-accent', 'hover-danger'].map((name) => `<div><i style="background:var(--${name})"></i><b>${name}</b><code></code></div>`).join('')}</div>
<h1 lang="en">What makes you feel at home?</h1><h2>나의 영어 말하기 연습</h2><h3>답변 해설 <small>Q01 · 묘사</small></h3><p>가장 좋아하는 방을 떠올려 보세요. <strong>구체적인 장면</strong>을 덧붙여 설명하면 좋아요.</p>
<small>보조 문구 · 0.8초 이상 쉼 2회</small>`,
  `<studio-menu></studio-menu><studio-header>${header('practice')}</studio-header>`,
  `<div class="tools">${btn('primary', 'sparkles', 'AI 채점', 'primary')}${btn('pick', 'list-filter', '문제 선택', 'outline')}${btn('sound', 'volume-2', '질문 듣기', 'sound')}${btn('shuffle', 'shuffle', '랜덤 문제')}${btn('star', 'bookmark', '', 'marked', 'aria-label="북마크" aria-pressed="true"')}</div>
<div class="tools">${btn('pending', 'sparkles', '채점 중', 'primary', 'disabled')}${btn('disabled', 'chevron-left', '이전 문제', 'outline', 'disabled')}${btn('playing', 'pause', '재생 중', 'sound', 'data-speaking')}${btn('remove', 'trash-2', '삭제', '', 'disabled')}</div>
<div class="actions">${['예시 답변', '해설', '전사 · AI 채점'].map((s, i) => btn('panel' + i, ['book-open', 'lightbulb', 'sparkles'][i], s, i ? '' : 'on', 'aria-pressed="' + !i + '"')).join('')}</div>`,
  `<div class="pref-inner"><form autocomplete="off">
<label>표시 이름<input value="영어 회화 연습"></label><label>기본 URL<input type="url" value="https://example.com/v1" readonly></label>
<label>API 키<input type="password" disabled value="example"></label><label>모델 ID<input list="models" placeholder="모델 이름 입력" required aria-invalid="true" aria-describedby="model-error"></label>
<datalist id="models"><option value="whisper-1"></option></datalist><p class="form-error" id="model-error">모델 이름을 입력하세요.</p>
<label>읽기 속도<select><option>1×</option><option>1.25×</option></select></label>
<label class="key-choice"><input type="checkbox" checked>이 브라우저에 저장</label>
<div class="api-group"><label class="api-switch">음성 전사 사용<input type="checkbox" role="switch" checked></label>
<div class="model-block"><div class="api-grid"><label>프로토콜<select><option>OpenAI 호환</option></select></label><label>인증 방식<select><option>Bearer</option></select></label></div>
<div class="model-row"><button type="button" class="model-grip" aria-label="모델 순서 변경">${icon('grip-vertical')}</button><input aria-label="채점 모델 ID" value="gpt-audio"><input aria-label="모델 표시 이름" placeholder="표시 이름 (선택)">
<button type="button" data-pref="drop" aria-label="모델 삭제">${icon('trash-2')}<span>삭제</span></button>
<details class="model-options"><summary aria-label="모델 옵션 · 오디오 첨부">${icon('chevron-right', 14)}<span class="model-option-status">오디오 첨부</span></summary>
<label class="model-audio"><input type="checkbox" class="model-audio-input" checked>오디오 첨부 지원</label></details></div></div></div>
<label>답변<textarea rows="3" placeholder="영어로 답변을 작성하세요."></textarea></label>
<div class="form-buttons"><button type="submit" class="primary">저장</button><button type="reset">초기화</button><button type="button" class="danger">연결 삭제</button></div></form></div>`,
  `<question-list><div class="tools"><input id="search" type="search" aria-label="문제 검색" placeholder="주제, 한글·영어 검색"><div class="filters"><select id="topic" aria-label="주제"><option>전체 주제</option><option>집</option></select>${btn('only', 'bookmark', '북마크', '', 'aria-pressed="false"')}</div></div><div id="rows"></div></question-list>`,
  `<article><question-card class="home">${questionCard(bank[0], false, 1)}</question-card>
<voice-recorder><div class="recHead"><b>${icon('mic')} 내 답변</b><small>녹음 상태 미리보기</small></div><div class="recording">${wave()}${btn('record', 'mic', '녹음 시작', 'primary')}${wave()}</div></voice-recorder></article>
<div class="pager">${btn('prev', 'chevron-left', '이전 문제', 'outline', 'disabled')}<div><b>01</b> / ${bank.length}</div>${btn('next', '', '다음 문제' + icon('chevron-right'), 'outline')}</div>`,
  `<div class="recHead"><b>${icon('mic')} 내 답변</b><select aria-label="내 답변 선택"><option>답변 1 · 녹음</option><option>새 답변</option></select>
  <div class="answer-tools"><a aria-label="예시 음성 다운로드" download href="${clip}">${icon('download')}</a></div></div>
<div class="answer-player-dock"><answer-player src="${clip}"></answer-player></div>
<small>단어를 균등하게 나눈 재생 예시로 실제 발화 시각과 다릅니다. 아래 수치는 표시 상태를 확인하기 위한 샘플입니다.</small>
<transcription-picker><details><summary><span>Whisper Base · 다운로드 완료</span>${icon('chevron-down', 16)}</summary>
<div class="transcription-options"><strong>브라우저에서 전사</strong>
<button type="button" aria-pressed="true"><span class="transcription-option-icon">${icon('check', 16)}</span><span>Whisper Base</span><small>다운로드 완료</small></button>
<button type="button" aria-pressed="false"><span class="transcription-option-icon">${icon('download', 16)}</span><span>Whisper Small</span><small>다운로드 필요</small></button></div>
<div class="transcription-options"><strong>AI 연결</strong>
<button type="button" aria-pressed="false"><span class="transcription-option-icon">${icon('external-link', 16)}</span><span>OpenAI · whisper-1</span><small>외부 연결</small></button></div></details></transcription-picker>
<speech-review></speech-review>
<div class="legend"><span class="sound-tag">Um,</span><span class="phrase-tag">you know,</span><span class="repeated">I I</span><span class="gap-tag">쉼 1.2초</span></div>
<div class="pace"><div class="pace-bars">${[92, 141, 124, 86].map((n, i) => `<button class="pace-bar" style="--bar:${n / 1.5}%" aria-pressed="false">${n}<small>0:${i}0</small></button>`).join('')}</div></div>
<details class="original"><summary>전사 원본 확인</summary><p lang="en">${bank[0].en}</p></details>
<div class="feedback">과제 수행\n<button class="jump">“your home”</button>에서 집의 특징을 한 가지 더 설명해 보세요.</div>`,
  `<div class="mock"><h2 class="exam-heading"><span>실전 모드</span><span>3 / 15</span><span id="clock" role="timer">31:48</span></h2>${btn('listen', 'volume-2', '질문 듣기 (1/2)', 'sound')}</div><div class="results"><h3>학습 기록</h3><div class="row">${btn('history-row', 'mic', '<small>12월 28일</small><span>Q01 · 집 · 묘사　채점 완료</span>')}${btn('delete-demo', 'trash-2', '', '', 'aria-label="기록 삭제"')}</div><p class="empty">아직 저장된 시험 결과가 없습니다.</p></div>`,
  `<div class="pref-inner">${choice('local', '브라우저 Whisper', '기기에서 전사 · Base', true)}${choice('api', '로컬 서버', 'OpenAI 호환 · whisper-1', false)}
<h3>AI 연결</h3><button class="provider" type="button"><b class="provider-icon">${icon('sliders-horizontal')}</b><span><strong>사용자 지정</strong><small>로컬 서버 · OpenAI 호환</small></span><em>＋ 연결</em></button>
<details class="more"><summary>${icon('settings')} 다른 제공자 보기 ${icon('chevron-right')}</summary><p>제공자 목록을 펼친 상태입니다.</p></details>
${privacyNote}
<h3>오디오 장치</h3>
<audio-settings><label>마이크 <select><option>시스템 기본 장치</option><option>USB 마이크</option></select></label>
<h3>스피커 또는 헤드폰</h3><select aria-label="스피커 또는 헤드폰" disabled><option>시스템 기본 장치</option></select></audio-settings>
<study-storage></study-storage></div>`,
  `<div class="tools">${btn('dialog', 'settings', '입력 창 열기', 'outline')}${btn('progress', 'refresh-cw', '진행 창 열기', 'outline')}${btn('toast', '', '알림 보기')}</div>
<dialog aria-labelledby="dialog-title"></dialog><div id="notice" role="status"></div>`,
  `<div class="native"><header><hgroup><h3>문서 요소</h3><p>제목, 본문과 보조 정보</p></hgroup></header><h1>제목 1</h1><h2>제목 2</h2><h3>제목 3</h3><h4>제목 4</h4><h5>제목 5</h5><h6>제목 6</h6><p><em>강조</em> · <mark>표시</mark> · <del>이전</del> · <ins>수정</ins> · H<sub>2</sub>O · x<sup>2</sup> · <kbd>Tab</kbd> · <code>audio</code></p>
<hr><p><abbr title="words per minute">WPM</abbr> · <samp>120</samp> · <var>t</var> · <q>질문</q> · <bdi>OPIc</bdi> · <bdo dir="rtl">ABC</bdo> · <cite>Practice</cite> · <data value="3">3회</data> · <time datetime="09:30">09:30</time> · <s>삭제</s> · <u>밑줄</u> · <dfn>단어</dfn><br>speech<wbr>recognition</p><blockquote lang="en">I feel at home here.</blockquote><ul><li>문제 듣기</li></ul><ol><li>답변 녹음</li></ol><dl><dt>WPM</dt><dd>분당 단어 수</dd></dl>
<table><caption>응답 비교</caption><colgroup><col><col span="2"></colgroup><thead><tr><th>문항</th><th>길이</th><th>속도</th></tr></thead><tbody><tr><th>Q01</th><td>42초</td><td>114 WPM</td></tr></tbody><tfoot><tr><th>합계</th><td colspan="2">1문항</td></tr></tfoot></table>
<fieldset><legend>기본 입력 유형</legend><label>목록<select multiple><optgroup label="주제"><option>집</option><option>학교</option></optgroup></select></label>${['text', 'email', 'tel', 'date', 'time', 'datetime-local', 'month', 'week', 'color', 'range'].map((type) => `<label>${type}<input type="${type}"></label>`).join('')}<label>file<input type="file"></label><label>진행률<progress value="62" max="100"></progress></label><label>사용량<meter value=".72"></meter></label></fieldset>
<details><summary>코드 예시</summary><pre><code>&lt;audio controls&gt;&lt;/audio&gt;</code></pre></details>
<details><summary>이미지, 미디어와 수식</summary>
<figure><picture><source media="(min-width:681px)" srcset="./scenery.svg"><img src="./home.svg" alt="질문 카드 삽화"></picture><figcaption>질문 카드 배경</figcaption></figure>
<video controls preload="none" poster="./home.svg" aria-label="영상 컨트롤 예시"></video>
<iframe title="독립 문서 예시" sandbox srcdoc="<p>별도 문서의 기본 글꼴</p>"></iframe>
<aside>분당 단어 수 <math><mrow><mfrac><mtext>단어 수</mtext><mtext>시간(분)</mtext></mfrac></mrow></math></aside></details>
<footer><address>UI Kitchen Sink</address></footer></div>`,
  `<div class="symbols">${Object.keys(icons)
    .map((key) => `<div>${icon(key, 22)}<code>${key}</code></div>`)
    .join('')}</div>`,
]
class Kitchen extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `<div class="sink-top"><strong>UI 키친 싱크</strong><small id="viewport"></small><a href="./index.html">${icon('chevron-left')} 앱으로</a></div>
 <div class="sink-layout"><nav class="sink-index" aria-label="구성 요소">${names.map((n, i) => `<a href="../kitchen-sink.html#sample-${i}"><code>${String(i + 1).padStart(2, '0')}</code>${n}</a>`).join('')}</nav>
 <main class="sink-body"><div class="sink-intro"><b>화면 점검</b><p>예시 데이터만 사용합니다. 녹음, 저장, 삭제, API 요청은 실행되지 않습니다.</p><button class="outline" id="audit">다시 점검</button><output id="checks" aria-live="polite"></output></div>
 ${samples.map((s, i) => `<div id="sample-${i}" class="sample"><h2><code>${String(i + 1).padStart(2, '0')}</code>${names[i]}</h2><section class="${i === 1 || i === 5 ? 'flush' : ''}">${s}</section></div>`).join('')}</main></div>`
    const get = <T extends HTMLElement = HTMLElement>(s: string) => this.querySelector<T>(s)!
    for (const box of this.querySelectorAll('.swatches div')) {
      const value = getComputedStyle(box.querySelector('i')!).backgroundColor
      box.querySelector('code')!.textContent =
        '#' +
        (value.match(/[\d.]+/g) ?? [])
          .map((x, i) =>
            Math.round(+x * (i === 3 ? 255 : 1))
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
    }
    const toast = (text: string) => {
      const el = get('#notice')
      el.textContent = text
      clearTimeout(timer)
      timer = window.setTimeout(() => (el.textContent = ''), 2000)
    }
    let timer = 0
    const menu = get<StudioMenu>('studio-menu')
    menu.update({
      파일: [
        ['open', '녹음 파일 열기…'],
        ['save', '현재 녹음 저장…', true],
      ],
      편집: [['find', '문제 찾기…']],
      보기: tabs.map(([id, , name]) => [id, name]),
      학습: [['pick', '문제 선택…']],
      도움말: [
        ['repository', 'Git 리포지토리'],
        ['issues', '이슈트래커'],
        ['privacy', '개인정보 처리'],
      ],
    })
    menu.addEventListener('command', () => toast('메뉴 선택 예시'))
    const audio = get<HTMLAudioElement>('answer-player audio')
    const questionAudio = new Audio()
    const review = get<SpeechReview>('speech-review')
    if (review instanceof SpeechReview) {
      const words = bank[0].en.split(' ')
      const demo = () => {
        const duration = Number.isFinite(audio.duration) ? audio.duration : 6
        const interval = duration / words.length
        review.attach(
          measure(
            new Float32Array(Math.ceil(duration * 16000)).fill(0.1),
            bank[0].en,
            words.map((word, i) => ({ word, start: i * interval, end: (i + 1) * interval })),
          ).timeline!,
          audio,
          toast,
        )
      }
      demo()
      audio.addEventListener('loadedmetadata', demo, { once: true })
    }
    let page = 0,
      q = 0
    const marks = new Set([0])
    function rows() {
      const query = get<HTMLInputElement>('#search').value.toLowerCase()
      const topic = get<HTMLSelectElement>('#topic').value
      const list = bank.filter(
        (b) =>
          (!get('[data-action="only"]').classList.contains('on') || marks.has(b.id)) &&
          (topic === '전체 주제' || topic === b.topic) &&
          [b.topic, b.ko, b.en].join(' ').toLowerCase().includes(query),
      )
      const pages = Math.ceil(list.length / 3)
      page = Math.max(0, Math.min(page, pages - 1))
      get('#rows').innerHTML = list.length
        ? `<div class="pagination"><small>${list.length}문제</small>${btn('back', 'chevron-left', '', '', 'aria-label="이전 페이지" ' + (!page ? 'disabled' : ''))}<input aria-label="페이지 번호" type="number" min="1" max="${pages}" id="pageNumber" value="${page + 1}"> / ${pages}${btn('forward', 'chevron-right', '', '', 'aria-label="다음 페이지" ' + (page + 1 >= pages ? 'disabled' : ''))}</div>` +
          list
            .slice(page * 3, page * 3 + 3)
            .map(
              (b) =>
                `<div class="row">${btn('q' + b.id, '', `<b>Q${b.id + 1}</b><small>${b.topic} · ${b.type}</small><span>${b.en}</span>`)}${btn('mark' + b.id, 'bookmark', '', marks.has(b.id) ? 'marked' : '', 'aria-label="북마크" aria-pressed="' + marks.has(b.id) + '"')}</div>`,
            )
            .join('')
        : '<p class="empty">조건에 맞는 문제가 없습니다.</p>'
    }
    rows()
    questionAudio.addEventListener('play', () => audio.pause())
    audio.addEventListener('play', () => questionAudio.pause())
    const study = get<StudyStorage>('study-storage')
    const sample: import('../src/storage/study-data.ts').Answer = {
      id: 1,
      date: 1,
      blob: new Blob(['demo']),
      text: 'Example answer',
    }
    let settingsSize = 5300
    const models = [modelTitle('kokoro'), modelTitle('base')].map((title, i) => ({
      id: 'model' + i,
      title,
      color: i ? '#4285ee' : '#fa743c',
      voice: !i,
      bytes: i ? 145000000 : 82000000,
      description: '모델 캐시 · ' + (i ? '음성 전사' : '음성 읽기'),
      remove: async () => {
        models.splice(
          models.findIndex((m) => m.title === title),
          1,
        )
      },
    }))
    if (study instanceof StudyStorage)
      void study.manage({
        models: async () => models,
        settings: () => settingsSize,
        reset: () => {
          settingsSize = 0
        },
        voiceStatus: () => 'idle',
        study: async (remove) => {
          if (remove?.audio) delete sample.blob
          if (remove?.history) sample.text = ''
          return { answers: sample.blob || sample.text ? [sample] : [], sessions: [] }
        },
      })
    const dialog = get<HTMLDialogElement>('dialog[aria-labelledby=dialog-title]')
    this.addEventListener('submit', (e) => {
      e.preventDefault()
      toast('저장 예시')
    })
    this.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement
      if (el.matches('[role=switch]')) get('.model-block').hidden = !el.checked
      if (el.id === 'search' || el.id === 'topic') {
        page = 0
        rows()
      }
      if (el.id === 'speed') questionAudio.playbackRate = parseFloat(el.value)
      if (el.hasAttribute('aria-invalid')) {
        el.setAttribute('aria-invalid', String(!el.value))
        get('#model-error').hidden = !!el.value
      }
    })
    this.addEventListener('reset', () => {
      get('.model-block').hidden = false
      get('#model-error').hidden = false
      get('[aria-invalid]').setAttribute('aria-invalid', 'true')
    })
    this.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement
      if (el.id === 'pageNumber') {
        page = Number(el.value) - 1
        rows()
      }
    })
    this.addEventListener('click', (e) => {
      const b = (e.target as Element).closest('button')
      if (
        !b ||
        b.closest('speech-review,studio-menu,study-storage') ||
        b.type === 'reset' ||
        (b.closest('form') && b.type === 'submit')
      )
        return
      const id = b.dataset.action || ''
      const press = (cls: string) => b.setAttribute('aria-pressed', String(b.classList.toggle(cls)))
      if (b.id === 'audit') {
        audit()
        toast(get('#checks').textContent || '')
      } else if (b.closest('studio-header') && id !== 'settings') get('studio-header').innerHTML = header(id)
      else if (id === 'only') {
        press('on')
        page = 0
        rows()
      } else if (id.startsWith('mark')) {
        const i = +id.slice(4)
        if (marks.has(i)) marks.delete(i)
        else marks.add(i)
        rows()
      } else if (id === 'back' || id === 'forward') {
        page += id === 'back' ? -1 : 1
        rows()
      } else if (id === 'star') press('marked')
      else if (id === 'record') {
        const live = get('.recording').classList.toggle('live')
        b.innerHTML = live ? icon('square') + '녹음 정지' : icon('mic') + '녹음 시작'
      } else if (id === 'translate') {
        const t = get('#translation')
        t.hidden = !t.hidden
        b.innerHTML = icon('languages') + (t.hidden ? '해석 보기' : '해석 숨기기')
      } else if (id === 'next' || id === 'prev' || /^q\d+$/.test(id)) {
        q = id.startsWith('q') ? +id.slice(1) : q + (id === 'next' ? 1 : -1)
        questionAudio.pause()
        get('question-card').innerHTML = questionCard(bank[q], false, 1)
        get('question-card').className = bank[q].topic === '집' ? 'home' : 'other'
        get('.pager b').textContent = String(q + 1).padStart(2, '0')
        get<HTMLButtonElement>('[data-action=prev]').disabled = q === 0
        get<HTMLButtonElement>('[data-action=next]').disabled = q === bank.length - 1
        if (id.startsWith('q')) get('question-card').scrollIntoView({ block: 'center' })
      } else if (id.startsWith('panel') || b.matches('.pace-bar')) {
        for (const item of b.parentElement!.querySelectorAll('button')) {
          item.setAttribute('aria-pressed', String(item === b))
          if (id.startsWith('panel')) item.classList.toggle('on', item === b)
          else item.toggleAttribute('aria-current', item === b)
        }
      } else if (b.matches('.jump')) review.playFrom((audio.duration * 3) / bank[0].en.split(' ').length || 0)
      else if (id === 'listen' || id === 'sound' || id === 'playing') {
        if (!questionAudio.paused) questionAudio.pause()
        else if (!audio.paused) audio.pause()
        else if (b.closest('question-card')) {
          questionAudio.src = './voice/clips/' + clipIndex.get(bank[q].en) + '.mp3'
          questionAudio.playbackRate = parseFloat(get<HTMLSelectElement>('#speed').value)
          void questionAudio.play().catch(() => toast('음성 로드 실패'))
        } else review.playFrom(0)
      } else if (id === 'dialog' || id === 'progress') {
        dialog.innerHTML =
          `<div class="dialog-heading"><h2 id="dialog-title">${id === 'dialog' ? '연결 이름' : '전사 중'}</h2>${btn('close', 'x', '', 'close', 'aria-label="닫기"')}</div>` +
          (id === 'dialog'
            ? '<form method="dialog"><label>표시 이름<input value="로컬 모델"></label></form>'
            : '<p id="progress">음성을 분석하고 있습니다…</p>') +
          btn('close', '', '닫기', 'outline')
        showOverlay(dialog)
      } else if (id === 'close') dialog.close()
      else toast('미리보기 · 실제 데이터는 변경되지 않습니다.')
    })
    function audit() {
      const issues: string[] = []
      get('#viewport').textContent = innerWidth + ' × ' + innerHeight
      for (const el of document.querySelectorAll<HTMLElement>(
        '.sample, .sample :is(button,input,select,textarea,section,.row,.tools,.actions,studio-header,.pagination)',
      )) {
        if (!el.getClientRects().length || el.closest('details:not([open])')) continue
        const name = el.closest('.sample')?.querySelector('h2')?.textContent
        const r = el.getBoundingClientRect()
        if (el.matches('button,input,select,textarea') && !el.closest('studio-menu,dialog')) {
          for (const sibling of el.parentElement!.children) {
            if (sibling === el) break
            if (!sibling.matches('button,input,select,textarea,a')) continue
            const box = sibling.getBoundingClientRect()
            if (
              Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top) > 2 &&
              Math.min(box.right, r.right) - Math.max(box.left, r.left) > 2
            )
              issues.push(name + ' 조작 요소 겹침')
          }
        }
        if (
          r.left < -1 ||
          r.right > document.documentElement.clientWidth + 1 ||
          (!el.matches('input,textarea,select') && el.scrollWidth > el.clientWidth + 2)
        )
          issues.push(name + ' 너비 초과')
        if (
          el.matches('button,input,select,textarea') &&
          !el.textContent?.trim() &&
          !el.hasAttribute('aria-label') &&
          !el.closest('label')
        )
          issues.push(name + ' 이름 누락')
      }
      const out = get('#checks')
      out.textContent = issues.length
        ? [...new Set(issues)].join(' · ')
        : '가로 넘침, 인접 컨트롤 겹침, 이름 누락 없음'
      out.classList.toggle('problem', !!issues.length)
    }
    this.addEventListener('toggle', audit, true)
    window.addEventListener('resize', audit)
    this.addEventListener('click', () => requestAnimationFrame(audit))
    document.fonts.ready.then(audit)
    const links = [...this.querySelectorAll('.sink-index a')]
    const highlight = () => {
      const index = Math.max(
        0,
        [...this.querySelectorAll('.sample')].filter(
          (el) => el.getBoundingClientRect().top < innerHeight * 0.33,
        ).length - 1,
      )
      links.forEach((a, i) =>
        i === index ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current'),
      )
    }
    window.addEventListener('scroll', highlight, { passive: true })
    highlight()
  }
}
customElements.define('ui-kitchen', Kitchen)
