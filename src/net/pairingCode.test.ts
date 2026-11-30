import { describe, expect, it } from 'vitest'
import { decodePairingCode, encodePairingCode } from './pairingCode'

/**
 * 配对码编解码(票 #71,spec #69 §3.3 配对码复制粘贴回退):
 * 一段可复制粘贴的文本 = 版本前缀 + base64url(角色 + SDP)。
 * decode 容忍复制粘贴带入的空白与换行;无法识别一律 null(不抛错)。
 */

const OFFER_SDP =
  'v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'
const ANSWER_SDP =
  'v=0\r\no=- 8832127338499415803 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'

describe('配对码 round-trip(票 #71:配对码复制粘贴三步)', () => {
  it('offer 编码 → 解码还原角色与 SDP(逐字节)', () => {
    const code = encodePairingCode('offer', OFFER_SDP)
    expect(decodePairingCode(code)).toStrictEqual({ kind: 'offer', sdp: OFFER_SDP })
  })

  it('answer 编码 → 解码还原', () => {
    const code = encodePairingCode('answer', ANSWER_SDP)
    expect(decodePairingCode(code)).toStrictEqual({ kind: 'answer', sdp: ANSWER_SDP })
  })

  it('两种角色的码可区分(粘贴错方向在解码层可辨)', () => {
    const offer = encodePairingCode('offer', OFFER_SDP)
    expect(decodePairingCode(offer)?.kind).toBe('offer')
  })

  it('容忍复制粘贴带来的首尾空白与内部换行', () => {
    const code = encodePairingCode('offer', OFFER_SDP)
    const messy = `  \n${code.slice(0, 10)}\n${code.slice(10)}  \n`
    expect(decodePairingCode(messy)).toStrictEqual({ kind: 'offer', sdp: OFFER_SDP })
  })

  it('码体量与 spec 容量口径一致:纯 DataChannel SDP base64 后仍在剪贴板级', () => {
    // spec §3.1:offer ~587B / answer ~586B(单 mDNS 候选)→ base64 后 <1KB,
    // 多网卡桌面约 1.2–1.5KB SDP → 码 ~2KB,仍是一段可粘贴文本
    const code = encodePairingCode('offer', OFFER_SDP)
    expect(code.length).toBeLessThan(4096)
    expect(code.startsWith('STARRYHOOK1.')).toBe(true)
  })
})

describe('配对码 decode 信任边界(无法识别一律 null)', () => {
  it('空串 / 无前缀 / 坏 base64 / 坏 JSON / 角色非法 / SDP 空 全部 null', () => {
    expect(decodePairingCode('')).toBeNull()
    expect(decodePairingCode('   ')).toBeNull()
    expect(decodePairingCode('look ma no prefix')).toBeNull()
    expect(decodePairingCode('STARRYHOOK1.!!!not-base64!!!')).toBeNull()
    expect(decodePairingCode(`STARRYHOOK1.${btoa('not json')}`)).toBeNull()
    // 角色目录外
    expect(
      decodePairingCode(`STARRYHOOK1.${btoa(JSON.stringify({ k: 'offerx', s: OFFER_SDP }))}`),
    ).toBeNull()
    // SDP 空
    expect(decodePairingCode(`STARRYHOOK1.${btoa(JSON.stringify({ k: 'offer', s: '' }))}`)).toBeNull()
    // 结构不对(数组)
    expect(decodePairingCode(`STARRYHOOK1.${btoa('[1,2,3]')}`)).toBeNull()
  })
})
