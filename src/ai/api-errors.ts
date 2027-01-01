export class APIError extends Error {
  readonly status?: number
  readonly kind: 'http' | 'network' | 'format'
  readonly detail: string
  readonly response?: Pick<Response, 'status' | 'statusText'>
  readonly raw?: string
  readonly truncated: boolean

  constructor(
    message: string,
    { response, kind = 'http', body }: {
      response?: Pick<Response, 'ok' | 'status' | 'statusText'>
      kind?: APIError['kind']
      body?: string
    } = {},
  ) {
    super(response ? `HTTP ${response.status}\n${message}` : message)
    this.detail = message
    if (response) {
      this.response = { status: response.status, statusText: response.statusText }
      if (!response.ok) this.status = response.status
    }
    this.kind = kind
    this.raw = body?.slice(0, 65_536)
    this.truncated = (body?.length ?? 0) > 65_536
  }
}

export async function fetchAPI(url: URL, options: RequestInit) {
  try {
    return await fetch(url, options)
  } catch (error) {
    options.signal?.throwIfAborted()
    if (!(error instanceof TypeError)) throw error
    throw new APIError('브라우저에서 응답을 읽을 수 없습니다.', { kind: 'network' })
  }
}

export async function readAPIJson(response: Response, key: string) {
  const body = await response.text()
  try {
    return { data: JSON.parse(body), body }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw formatError(response, body, key, '서버 응답이 올바른 JSON 형식이 아닙니다.')
  }
}

function redactKey(text: string, key: string) {
  if (!key) return text
  for (const value of new Set([key, encodeURIComponent(key), JSON.stringify(key).slice(1, -1)]))
    text = text.replaceAll(value, '[API 키 숨김]')
  return text
}

export function formatError(response: Response, body: string, key: string, message: string) {
  return new APIError(message, { response, kind: 'format', body: redactKey(body, key) })
}

function errorDetails(body: string) {
  try {
    const data = JSON.parse(body)
    if (typeof data === 'string') return [data]
    const detail = data?.detail
    const validation = Array.isArray(detail)
      ? detail.slice(0, 3).map((item) => item?.msg).filter((value) => typeof value === 'string').join('\n')
      : undefined
    const message = [
      data?.error?.message,
      data?.message,
      data?.Message,
      data?.err_msg,
      data?.error_description,
      data?.error,
      detail?.message,
      detail,
      validation,
    ].find((value) => typeof value === 'string' && value.trim())
    const code = [
      data?.error?.code,
      data?.error?.type,
      data?.error?.status,
      data?.err_code,
      detail?.status,
      data?.code,
    ].find((value) => typeof value === 'string' && value.trim())
    return [code, message]
  } catch {
    return /^[<{\[]/.test(body) ? [] : [body]
  }
}

export function responseError(response: Response, body: string, key: string) {
  const details = errorDetails(body.trim())
    .filter((value): value is string => typeof value === 'string' && !!value.trim())
    .map((value) => value.trim())
  let message = redactKey([...new Set(details)].join('\n'), key)
  const limit = 1800
  if (message.length > limit) message = message.slice(0, limit) + '…'
  return new APIError(
    message || '서버가 자세한 오류 메시지를 제공하지 않았습니다.',
    { response, body: redactKey(body, key) },
  )
}
