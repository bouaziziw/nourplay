import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import { createChildRealtime } from '../src/lib/childRealtime.ts'

function setup(overrides = {}) {
  const socket = new EventEmitter()
  socket.disconnect = () => { socket.disconnected = true }
  const calls = []
  const timers = []
  const ctl = createChildRealtime({
    profileId: 'p1',
    createSocket: () => socket,
    sync: (reason) => { calls.push(reason) },
    setIntervalFn: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t },
    clearIntervalFn: (t) => { t.cleared = true },
    now: () => 10_000,
    ...overrides,
  })
  const activeTimer = () => timers.filter((t) => !t.cleared).at(-1)
  return { socket, calls, ctl, activeTimer }
}

test('starts with an immediate sync and the fast poll while the socket is down', () => {
  const { calls, activeTimer } = setup()
  assert.deepEqual(calls, ['poll'])
  assert.equal(activeTimer().ms, 5_000)
})

test('connect joins the child room, slows polling to a consistency check and resyncs', () => {
  const { socket, calls, activeTimer } = setup()
  const emitted = []
  socket.emit = (...args) => emitted.push(args)
  socket.listeners('connect')[0]()
  assert.deepEqual(emitted[0], ['join-child-session', { profileId: 'p1' }])
  assert.equal(activeTimer().ms, 30_000)
  assert.equal(calls.at(-1), 'connect')
})

test('disconnect falls back to the fast poll (automatic degraded mode)', () => {
  const { socket, activeTimer, ctl } = setup()
  socket.emit = () => {}
  socket.listeners('connect')[0]()
  assert.equal(ctl.isConnected(), true)
  socket.listeners('disconnect')[0]()
  assert.equal(ctl.isConnected(), false)
  assert.equal(activeTimer().ms, 5_000)
})

test('a remote command triggers a resync and reports latency from the server timestamp', () => {
  let seen
  const { socket, calls } = setup({ onCommand: (cmd, latency) => { seen = { cmd, latency } } })
  socket.listeners('child:remote-command')[0]({ type: 'BLOCK', profileId: 'p1', ts: 9_400 })
  assert.equal(calls.at(-1), 'event')
  assert.equal(seen.cmd.type, 'BLOCK')
  assert.equal(seen.latency, 600)
})

test('commands for another profile are ignored', () => {
  const { socket, calls } = setup()
  const before = calls.length
  socket.listeners('child:remote-command')[0]({ type: 'BLOCK', profileId: 'other', ts: 1 })
  assert.equal(calls.length, before)
})

test('a throwing/rejecting sync never breaks the controller', async () => {
  const { ctl } = setup({ sync: () => { throw new Error('boom') } })
  ctl.notify('online')
  const rejecting = setup({ sync: () => Promise.reject(new Error('nope')) })
  rejecting.ctl.notify('visible')
  await new Promise((r) => setTimeout(r, 0))
  assert.ok(true)
})

test('stop disconnects, clears the timer and ignores later events', () => {
  const { socket, calls, ctl, activeTimer } = setup()
  ctl.stop()
  assert.equal(socket.disconnected, true)
  assert.equal(activeTimer(), undefined)
  const before = calls.length
  socket.listeners('child:remote-command')[0]({ type: 'BLOCK', profileId: 'p1' })
  ctl.notify('online')
  assert.equal(calls.length, before)
})

test('poll backs off while the API is unreachable and snaps back after one success', async () => {
  let fail = true
  const { activeTimer } = setup({ sync: () => (fail ? Promise.reject(new Error('refused')) : Promise.resolve()) })
  await new Promise((r) => setImmediate(r))
  assert.equal(activeTimer().ms, 10_000) // 5 s x 2 after the first failure
  activeTimer().fn()
  await new Promise((r) => setImmediate(r))
  assert.equal(activeTimer().ms, 20_000)
  fail = false
  activeTimer().fn()
  await new Promise((r) => setImmediate(r))
  assert.equal(activeTimer().ms, 5_000)
})

test('without a socket (serverless hosting) it polls fast on its own and stops cleanly', () => {
  const { calls, ctl, activeTimer } = setup({ createSocket: () => null })
  assert.deepEqual(calls, ['poll'])
  assert.equal(activeTimer().ms, 5_000)
  assert.equal(ctl.isConnected(), false)
  ctl.notify('visible')
  assert.equal(calls.at(-1), 'visible')
  assert.doesNotThrow(() => ctl.stop())
})
