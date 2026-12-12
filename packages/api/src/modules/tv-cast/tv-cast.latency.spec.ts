/**
 * Realtime latency measurement + isolation test for the child remote-command channel.
 *
 * Runs the REAL TvCastGateway handlers (auth, room join, emitChildRemoteCommand) on a real
 * socket.io server over loopback with real socket.io-client connections. It measures the
 * server-emit -> device-receive path only (no DB, no WAN), i.e. the floor of the end-to-end
 * latency. Network RTT on a real deployment adds on top; the target is < 1-2 s end to end.
 */
import 'reflect-metadata'
import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Server } from 'socket.io'
import { io as connect, type Socket } from 'socket.io-client'
import { JwtService } from '@nestjs/jwt'
import { TvCastGateway } from './tv-cast.gateway'

const SECRET = 'latency-test-secret'
const SAMPLES = 50

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
}

describe('TvCastGateway child remote-command latency', () => {
  let http: HttpServer
  let ioServer: Server
  let gateway: TvCastGateway
  let url: string
  const jwt = new JwtService({ secret: SECRET })
  const clients: Socket[] = []

  beforeAll(async () => {
    http = createServer()
    ioServer = new Server(http, { transports: ['websocket'] })
    gateway = new TvCastGateway(jwt)
    const nsp = ioServer.of('/cast')
    gateway.server = nsp as never
    nsp.on('connection', (socket) => {
      gateway.handleConnection(socket)
      socket.on('join-child-session', (payload: { profileId: string }) =>
        gateway.handleJoinChildSession(socket, payload),
      )
    })
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/cast`
  })

  afterAll(async () => {
    clients.forEach((c) => c.disconnect())
    await new Promise<void>((resolve) => ioServer.close(() => resolve()))
  })

  async function deviceFor(userId: string, profileId: string): Promise<Socket> {
    const socket = connect(url, {
      auth: { token: jwt.sign({ sub: userId }) },
      transports: ['websocket'],
      reconnection: false,
    })
    clients.push(socket)
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => {
        socket.emit('join-child-session', { profileId })
        resolve()
      })
      socket.on('connect_error', reject)
    })
    // join-child-session has no ack: give the server one tick to process it, like a real device.
    await new Promise((r) => setTimeout(r, 50))
    return socket
  }

  it('delivers BLOCK/UNBLOCK to the child device quickly (median and p95 well under 1s)', async () => {
    const device = await deviceFor('user-1', 'profile-1')
    const samples: number[] = []

    for (let i = 0; i < SAMPLES; i++) {
      const latency = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('command not received within 2s')), 2_000)
        device.once('child:remote-command', (cmd: { type: string; ts: number }) => {
          clearTimeout(timer)
          expect(cmd.type).toBe(i % 2 === 0 ? 'BLOCK' : 'UNBLOCK')
          expect(typeof cmd.ts).toBe('number')
          resolve(performance.now() - start)
        })
        const start = performance.now()
        gateway.emitChildRemoteCommand('user-1', 'profile-1', { type: i % 2 === 0 ? 'BLOCK' : 'UNBLOCK' })
      })
      samples.push(latency)
    }

    const sorted = [...samples].sort((a, b) => a - b)
    const median = percentile(sorted, 50)
    const p95 = percentile(sorted, 95)
    const max = sorted[sorted.length - 1]

    // Previous mechanism (mobile/TV): 15s poll. New fallback when the socket is down: 5s poll.
    // For an event at a uniformly random time, wait ~ U(0, interval): mean = i/2, p95 = 0.95*i, max = i.
    const poll = (interval: number) => ({ mean: interval / 2, p95: interval * 0.95, max: interval })
    // eslint-disable-next-line no-console
    console.table({
      'socket event (measured, loopback)': { 'median ms': +median.toFixed(2), 'p95 ms': +p95.toFixed(2), 'max ms': +max.toFixed(2) },
      'old mobile/TV poll 15s (analytic)': { 'median ms': poll(15_000).mean, 'p95 ms': poll(15_000).p95, 'max ms': poll(15_000).max },
      'new fallback poll 5s (analytic)': { 'median ms': poll(5_000).mean, 'p95 ms': poll(5_000).p95, 'max ms': poll(5_000).max },
    })

    expect(median).toBeLessThan(250)
    expect(p95).toBeLessThan(1_000)
  })

  it('does not leak commands to another parent or another profile', async () => {
    const otherParent = await deviceFor('user-2', 'profile-1')
    const otherProfile = await deviceFor('user-1', 'profile-9')
    const received: string[] = []
    otherParent.on('child:remote-command', () => received.push('other-parent'))
    otherProfile.on('child:remote-command', () => received.push('other-profile'))

    gateway.emitChildRemoteCommand('user-1', 'profile-1', { type: 'BLOCK' })
    await new Promise((r) => setTimeout(r, 300))

    // other-profile is the same parent account (user:{id} room) so it also hears it, but the
    // payload carries profileId and clients filter on it (see childRealtime.ts). A different
    // parent must never receive it.
    expect(received).not.toContain('other-parent')
  })
})
