/**
 * 配对码(票 #71,spec #69 §3.3 配对码复制粘贴回退;GLOSSARY「配对码」):
 * 配对时互换的连接信息块 = 一段可复制粘贴的文本。
 *
 * 形态:`STARRYHOOK1.` + base64url(JSON `{k: 角色, s: SDP}`)。手工带外交换
 * SDP(spec §3.1 零信令依赖)的带外载体就是这个文本块——信令配对本身留组合根,
 * 这里只管「文本 ↔ 连接信息」的无损往返:
 * - encode:offer/answer SDP → 码(剪贴板级体量,spec §3.1 容量推算);
 * - decode:容忍首尾空白与粘贴断行,无法识别一律 null(不抛错)。
 */

/** 码前缀(版本即编码形态版本;格式变更时递增并保留旧解码兼容决策) */
const CODE_PREFIX = 'STARRYHOOK1.'

export type PairingCodeKind = 'offer' | 'answer'

export interface PairingCode {
  kind: PairingCodeKind
  sdp: string
}

/** 配对码编码:base64url 保持可复制粘贴(无 +/= 之外的转义敏感字符) */
export function encodePairingCode(kind: PairingCodeKind, sdp: string): string {
  const body = btoa(JSON.stringify({ k: kind, s: sdp }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  return CODE_PREFIX + body
}

/** 配对码解码:容忍空白与换行;任何无法识别的输入返回 null */
export function decodePairingCode(text: string): PairingCode | null {
  const compact = text.replace(/\s+/g, '')
  if (!compact.startsWith(CODE_PREFIX)) return null
  const body = compact.slice(CODE_PREFIX.length)
  if (body === '') return null
  let json: string
  try {
    const b64 = body.replace(/-/g, '+').replace(/_/g, '/')
    json = atob(b64)
  } catch {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const rec = parsed as Record<string, unknown>
  if ((rec.k !== 'offer' && rec.k !== 'answer') || typeof rec.s !== 'string' || rec.s === '') {
    return null
  }
  return { kind: rec.k, sdp: rec.s }
}
