/**
 * 色相 → tint 颜色(票 #72,spec §1.1):客人角色精灵按外观色相着色的
 * 唯一换算点。HSL 固定饱和/明度取「可辨但不刺眼」的一档(留白通道让原贴图
 * 明暗可读,tint 是乘法不是替换);非法输入(NaN/越界)钳回合法域,不抛错。
 */

/** 色相变体的固定饱和度(0..1)与明度(0..1):辨识度与原贴图可读性的折中 */
const HUE_SATURATION = 0.65
const HUE_LIGHTNESS = 0.55

/** HSL → RGB 整型 tint(0xRRGGBB;色相可取任意实数,负/越界按模 360 归一) */
export function hueTint(hue: number): number {
  const h = (((Number.isFinite(hue) ? hue : 0) % 360) + 360) % 360
  const c = (1 - Math.abs(2 * HUE_LIGHTNESS - 1)) * HUE_SATURATION
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = HUE_LIGHTNESS - c / 2
  let rp = 0
  let gp = 0
  let bp = 0
  if (h < 60) [rp, gp, bp] = [c, x, 0]
  else if (h < 120) [rp, gp, bp] = [x, c, 0]
  else if (h < 180) [rp, gp, bp] = [0, c, x]
  else if (h < 240) [rp, gp, bp] = [0, x, c]
  else if (h < 300) [rp, gp, bp] = [x, 0, c]
  else [rp, gp, bp] = [c, 0, x]
  const r = Math.round((rp + m) * 255)
  const g = Math.round((gp + m) * 255)
  const b = Math.round((bp + m) * 255)
  return (r << 16) | (g << 8) | b
}

/**
 * 色相 → CSS 色(票 #73 HUD 对方区「色相小圆点」的 DOM 消费):与 hueTint
 * 同一换算点、同一组饱和/明度常量——圆点色与角色 tint 不漂移。非法输入
 * 钳回合法域(负/越界按模 360 归一),与 hueTint 同口径。
 */
export function hueCss(hue: number): string {
  const h = (((Number.isFinite(hue) ? hue : 0) % 360) + 360) % 360
  // 常量已是两位小数,×100 后取整抖掉浮点尾(0.55 × 100 = 55.000…01)
  return `hsl(${h} ${Math.round(HUE_SATURATION * 100)}% ${Math.round(HUE_LIGHTNESS * 100)}%)`
}
