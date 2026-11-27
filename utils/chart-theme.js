/**
 * chart-theme.js — 图表配色唯一事实源（4.48.3）
 *
 * 为什么单独一层：深色下「图表看不清」有三种来源，之前一个都没兜住 ——
 *  ① 调用方把浅色系列色原样传进 canvas（#18181B 压 #27272A 只有 1.6:1，等于隐形）；
 *  ② canvas 自身不铺底，App 端原生画布底色不可控（白底/透明各版本不一致）；
 *  ③ 轴 / 轨道 / 轴标签用的是「装饰灰」，深色下 1.4:1，比数据本身还难认。
 *
 * 本模块给两条硬保证：
 *  - 任何数据系列色，进 canvas 前统一过 seriesColor()：深色下若对比度 < 3:1 就
 *    朝白（或朝黑，看底色）按 4% 步长提亮，直到达标；已达标的一律原样返回。
 *  - 非数据色（轴 / 轨道 / 文字 / 空态）走 chartPalette()，每个值都在 tests/chart-theme.test.js
 *    里按 WCAG 比值钉死，改色必须过测试。
 *
 * 对比度口径：WCAG 2.1 相对亮度公式。正文/标签 >= 4.5:1，数据系列 >= 3:1
 * （非文本图形的最低要求），轴/轨道作为装饰线 >= 2.2:1（低于 2:1 手机屏上直接看不见）。
 */

/** 图表所在卡片的底色（与页面 stats.scss 里的深色 card 同值） */
export const CHART_SURFACE = {
	light: '#FFFFFF',
	dark: '#27272A'
}

/** 数据系列最低对比度（WCAG 非文本图形） */
export const MIN_SERIES_CONTRAST = 3
/** 文字 / 标签最低对比度 */
export const MIN_TEXT_CONTRAST = 4.5
/** 轴 / 轨道等装饰线最低对比度 */
export const MIN_LINE_CONTRAST = 2.2

/**
 * 深色下的显式换色表：只放「提亮后会变浑」的近黑色。
 * 其余颜色交给 ensureContrast 兜底（例如 #52525B / #999 会自动提到 3:1 以上）。
 */
const SERIES_DARK_MAP = {
	'#000000': '#FAFAFA',
	'#18181B': '#FAFAFA',
	'#1E1E20': '#FAFAFA',
	'#D35D5D': '#F87171',
	'#E8A838': '#FBBF24'
}

/** 查表用副本：键统一小写，避免 '#18181B' / '#18181b' 查不到 */
const SERIES_DARK_LOOKUP = Object.keys(SERIES_DARK_MAP).reduce((acc, key) => {
	acc[key.toLowerCase()] = SERIES_DARK_MAP[key]
	return acc
}, {})

/** 非数据色板：每个值都在测试里核过对比度 */
const PALETTE = {
	light: {
		surface: '#FFFFFF',
		axis: '#E4E4E7',
		text: '#18181B',
		subText: '#71717A',
		label: '#71717A',
		empty: '#71717A',
		areaFill: 'rgba(0,0,0,0.06)',
		dot: '#FFFFFF'
	},
	dark: {
		surface: '#27272A',
		axis: '#636366',
		text: '#FAFAFA',
		subText: '#A1A1AA',
		label: '#A1A1AA',
		empty: '#A1A1AA',
		areaFill: 'rgba(250,250,250,0.10)',
		dot: '#27272A'
	}
}

/** #RGB / #RRGGBB → [r,g,b]，非法输入返回 null */
function hexToRgb(hex) {
	if (typeof hex !== 'string') return null
	let h = hex.trim()
	if (h.charAt(0) === '#') h = h.slice(1)
	if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2)
	if (h.length !== 6 || /[^0-9a-fA-F]/.test(h)) return null
	return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function rgbToHex(rgb) {
	const to2 = (v) => {
		const n = Math.max(0, Math.min(255, Math.round(v)))
		return (n < 16 ? '0' : '') + n.toString(16).toUpperCase()
	}
	return '#' + to2(rgb[0]) + to2(rgb[1]) + to2(rgb[2])
}

/** 单个通道的 WCAG 线性化 */
function lin(c) {
	const v = c / 255
	return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

/** WCAG 相对亮度 */
export function relativeLuminance(color) {
	const rgb = hexToRgb(color)
	if (!rgb) return 0
	return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
}

/**
 * 两色对比度（1~21）。任一侧不是 hex（如 rgba）时返回 null —— 交给调用方跳过。
 */
export function contrastRatio(a, b) {
	if (!hexToRgb(a) || !hexToRgb(b)) return null
	const la = relativeLuminance(a)
	const lb = relativeLuminance(b)
	const hi = Math.max(la, lb)
	const lo = Math.min(la, lb)
	return (hi + 0.05) / (lo + 0.05)
}

function mix(from, to, t) {
	return [
		from[0] + (to[0] - from[0]) * t,
		from[1] + (to[1] - from[1]) * t,
		from[2] + (to[2] - from[2]) * t
	]
}

/**
 * 把前景色沿「白/黑」方向提亮（或压暗）到至少 min 对比度。
 * 已达标的原样返回，未达标时每步 4% 混合，最多 25 步（一定能到纯白/纯黑）。
 *
 * @param {string} color      前景色 hex
 * @param {string} background 底色 hex
 * @param {number} min        目标对比度
 * @returns {string} 调整后的 hex（非法输入原样返回）
 */
export function ensureContrast(color, background, min = MIN_SERIES_CONTRAST) {
	const fg = hexToRgb(color)
	const bg = hexToRgb(background)
	if (!fg || !bg) return color
	const now = contrastRatio(color, background)
	if (now === null || now >= min) return color
	// 深底朝白提亮，浅底朝黑压暗
	const target = relativeLuminance(background) < 0.4 ? [255, 255, 255] : [0, 0, 0]
	let best = color
	for (let i = 1; i <= 25; i++) {
		const candidate = rgbToHex(mix(fg, target, Math.min(1, i * 0.04)))
		best = candidate
		const ratio = contrastRatio(candidate, background)
		if (ratio !== null && ratio >= min) return candidate
	}
	return best
}

/**
 * 数据系列色归一：深色换色表 + 对比度兜底。
 * 浅色模式不做任何处理（浅色色板本身就是按白底设计的）。
 *
 * @param {string} color 调用方传入的系列色（hex）
 * @param {boolean} dark 是否深色
 * @returns {string} 可直接进 canvas / 内联样式的 hex
 */
export function seriesColor(color, dark) {
	if (!color || typeof color !== 'string') return color
	if (!dark) return color
	const key = color.trim().toLowerCase()
	const mapped = SERIES_DARK_LOOKUP[key] || color
	return ensureContrast(mapped, CHART_SURFACE.dark, MIN_SERIES_CONTRAST)
}

/** 批量版 seriesColor（图例 / 饼图配色数组） */
export function seriesColors(list, dark) {
	return (Array.isArray(list) ? list : []).map((c) => seriesColor(c, dark))
}

/**
 * 非数据色板（轴 / 文字 / 空态 / 填充）。
 * @param {boolean} dark
 */
export function chartPalette(dark) {
	const src = dark ? PALETTE.dark : PALETTE.light
	return { ...src }
}
