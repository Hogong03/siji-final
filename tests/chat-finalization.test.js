import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatEngine } from '../composables/useChatEngine.js'
import { useAppStore } from '../store/index.js'
import { runAgentLoop } from '../utils/ai/agent-loop.js'
import { chatRequestStream } from '../utils/api.js'
import { resetStorage } from './setup.js'

vi.mock('../utils/api.js', async (importOriginal) => ({
  ...await importOriginal(),
  chatRequestStream: vi.fn()
}))

const reply = 'NOVA-4721。'

beforeEach(() => {
  resetStorage()
  setActivePinia(createPinia())
  vi.useFakeTimers()
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(chatRequestStream).mockReset()
})

describe('聊天回复收尾', () => {
  it.each([
    ['重叠', [0.75, 0.25]],
    ['跳字', [0, 0.75]]
  ])('Agent 回放分片连续（防止%s）', async (_label, draws) => {
    let draw = 0
    const random = vi.spyOn(Math, 'random')
    const chunks = []
    const responder = vi.fn(async () => {
      // 等构建完上下文再固定随机序列。
      random.mockImplementation(() => draws[draw++] ?? 0)
      return { message: { role: 'assistant', content: reply }, id: 'model-reply' }
    })
    const run = runAgentLoop(null, '解释一下海水的颜色。', 'regression', {
      provider: 'deepseek',
      model: 'deepseek-flash',
      apiKey: 'mock-' + 'local-fixture',
      _mockResponder: responder
    }, [], chunk => chunks.push(chunk))
    await vi.runAllTimersAsync()
    expect((await run).reply).toBe(reply)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join('')).toBe(reply)
  })

  it('已完成回复不接受取消后仍到达的帧或流式分片', async () => {
    const store = useAppStore()
    store.createConversation('回复收尾回归')
    store.setProviderKey('deepseek', 'mock-' + 'local-fixture')
    uni.setStorageSync('siji_memory_enabled', 'false')
    vi.stubGlobal('uni', {
      ...uni,
      getNetworkType: ({ success }) => success({ networkType: 'wifi' })
    })

    const frames = []
    vi.stubGlobal('requestAnimationFrame', callback => frames.push(callback))
    const cancel = vi.fn()
    vi.stubGlobal('cancelAnimationFrame', cancel)
    const update = vi.spyOn(store, 'updateLastMessage')
    const engine = useChatEngine()
    let deliverChunk
    vi.mocked(chatRequestStream).mockImplementation(async (_text, _conv, _cfg, onChunk) => {
      deliverChunk = onChunk
      onChunk(reply)
      return { reply, _agentMode: true, execResults: [] }
    })

    await engine.handleSend('请查一下旧记录里的校验码。', null, () => {})
    expect(cancel).toHaveBeenCalledWith(1)
    expect(frames).toHaveLength(1)
    expect(store.messages[store.messages.length - 1]).toMatchObject({ content: reply, aiReply: reply, loading: false })
    expect(engine.isSending.value).toBe(false)

    update.mockClear()
    frames[0]()
    deliverChunk('迟到的内容')
    await vi.advanceTimersByTimeAsync(550)
    expect(update).not.toHaveBeenCalled()
    expect(frames).toHaveLength(1)
    const saved = JSON.parse(uni.getStorageSync('siji_conversations'))[0].messages
    expect(saved[saved.length - 1]).toMatchObject({ content: reply, aiReply: reply })
  })
})
