# train-opic

## AI 채점 연결

설정의 **AI 연결**에서 두 종류의 연결을 각각 저장하고 AI 채점에서 사용할 모델을 선택할 수 있습니다.

- **TimelyAI**를 검색해 OpenAI, OpenAI Responses, Claude, Solar, Gemini 중 하나를 선택합니다. 기본 URL을 유지하고 연동 키(`tgpt_sk_…`)와 공급사 접두어가 없는 모델 ID를 입력합니다. 지원 모델은 [TimelyAI Direct API 가이드](https://github.com/timely-hub/timely-gpt-sdk/blob/master/DIRECT_API_GUIDE.md)를 참고하세요.
- **사용자지정**에서 **OpenAI Compatible**을 선택하고 서버의 기본 URL(예: `https://example.com/v1`), 모델 ID와 필요한 API 키를 입력합니다. 앱이 기본 URL 뒤에 `/chat/completions`를 붙입니다.

### CLI 연결 테스트

`.env.example`을 `.env`로 복사하고 아래 설정을 입력한 뒤 `npm run test:ai`를 실행하면 예시 답변으로 채점을 요청합니다.

| RATING_PROVIDER | 설정 |
| --- | --- |
| `timelyai` (OpenAI Chat), `timelyai-responses`, `timelyai-claude`, `timelyai-solar`, `timelyai-gemini` | `TIMELYGPT_API_KEY` 필수, `RATING_MODEL` 선택 |
| `openai-compatible` | `RATING_MODEL`, `/chat/completions`까지 포함한 HTTPS 주소 `RATING_URL`, 인증이 필요하면 `OPENAI_COMPATIBLE_API_KEY` |
