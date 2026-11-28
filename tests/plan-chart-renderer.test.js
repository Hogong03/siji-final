import { describe, expect, it, vi } from 'vitest'
import { renderChart } from '../utils/chart-renderer.js'

function draw(type, data, options = {}) {
  const { width = 285, height = 86, ...props } = options
  const ctx = new Proxy({}, {
    get(target, name) {
      return target[name] ??= vi.fn()
    }
  })
  renderChart(ctx, type, { data, progress: 1, showAxis: true, ...props }, width, height, rpx => rpx / 2)
  return ctx
}

describe('计划统计图表', () => {
  it('在窄屏为当天分组绘制完整的新建柱和完成柱', () => {
    const data = Array.from({ length: 30 }, () => ({ values: [0, 0] }))
    data[29] = { label: '11/28', values: [2, 1] }
    const ctx = draw('bar', data, { groupMode: true })

    expect(ctx.fill).toHaveBeenCalledTimes(2)
    expect(ctx.arcTo.mock.calls[0][1]).toBe(16)
    expect(ctx.arcTo.mock.calls[4][1]).toBe(37)
    expect(ctx.arcTo.mock.calls[0][4]).toBeGreaterThan(0)
    expect(ctx.arcTo.mock.calls[4][0]).toBeGreaterThan(ctx.arcTo.mock.calls[0][0])
    expect(ctx.fillText).toHaveBeenCalledWith('11/28', expect.any(Number), 68)
  })

  it('在实际画布中心显示计划数，并保留账单环图的分类数', () => {
    const data = [{ value: 3 }, { value: 0 }]
    const plan = draw('ring', data, { width: 100, height: 100, ringTotal: true })
    const bill = draw('ring', data, { width: 120, height: 120, label: '支出' })

    expect(plan.arc.mock.calls[0].slice(0, 3)).toEqual([50, 50, 24])
    expect(plan.fillText).toHaveBeenCalledExactlyOnceWith('3 项', 50, 50)
    expect(bill.fillText.mock.calls.map(([text]) => text)).toEqual(['支出', '1 项'])
  })

  it.each(['ring', 'bar'])('在 %s 无数据时显示空态', type => {
    const ctx = draw(type, [], { width: 100, height: 100 })
    expect(ctx.fillText).toHaveBeenCalledExactlyOnceWith('暂无数据', 50, 50)
    expect(ctx.fill).not.toHaveBeenCalled()
  })
})
