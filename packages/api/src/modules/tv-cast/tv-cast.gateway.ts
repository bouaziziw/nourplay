import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
} from '@nestjs/websockets'
import { Server, Socket } from 'socket.io'
import { JwtService } from '@nestjs/jwt'
import { isAllowedCorsOrigin } from '../../common/http/cors-origins'

export type TvRemoteCommandType =
  | 'PLAY_VIDEO'
  | 'QUEUE_ADD'
  | 'QUEUE_REMOVE'
  | 'QUEUE_NEXT'
  | 'QUEUE_CLEAR'
  | 'PLAY'
  | 'PAUSE'
  | 'SEEK'
  | 'SET_VOLUME'
  | 'MUTE'
  | 'STOP'

export type ChildRemoteCommandType = 'STOP' | 'BLOCK' | 'UNBLOCK' | 'LIMIT_UPDATED'

@WebSocketGateway({
  namespace: '/cast',
  cors: {
    origin: (origin, cb) => cb(null, isAllowedCorsOrigin(origin)),
    credentials: true,
  },
})
export class TvCastGateway implements OnGatewayConnection {
  @WebSocketServer()
  server?: Server

  constructor(private readonly jwtService: JwtService) {}

  handleConnection(client: Socket) {
    const token = client.handshake.auth?.token as string | undefined
    const pairingCode = client.handshake.auth?.pairingCode as string | undefined

    if (token) {
      try {
        const payload = this.jwtService.verify<{ sub: string }>(token)
        client.data.userId = payload.sub
        void client.join(`user:${payload.sub}`)
      } catch {
        client.disconnect()
        return
      }
    }

    if (pairingCode && typeof pairingCode === 'string') {
      const normalized = pairingCode.trim().toUpperCase()
      if (/^[A-Z0-9]{6}$/.test(normalized)) {
        client.data.pairingCode = normalized
        void client.join(`tv:${normalized}`)
      }
    }

    if (!client.data.userId && !client.data.pairingCode) {
      client.disconnect()
    }
  }

  @SubscribeMessage('join-child-session')
  handleJoinChildSession(client: Socket, payload: { profileId: string }) {
    const userId = client.data.userId as string | undefined
    if (!userId || !payload?.profileId) return
    void client.join(`child:${userId}:${payload.profileId}`)
  }

  @SubscribeMessage('tv-state-update')
  handleTvStateUpdate(client: Socket, payload: { pairingCode: string; state: Record<string, unknown> }) {
    const code = (payload?.pairingCode ?? client.data.pairingCode ?? '').toString().toUpperCase()
    if (!code) return
    this.server?.to(`tv:${code}`).emit('tv:state', payload.state)
  }

  emitTvPaired(pairingCode: string, data: { sessionId: string; userId: string }) {
    this.server?.to(`tv:${pairingCode}`).emit('tv:paired', data)
  }

  emitTvCommand(pairingCode: string, userId: string, command: Record<string, unknown>) {
    this.server?.to(`tv:${pairingCode}`).to(`user:${userId}`).emit('tv:command', command)
  }

  emitTvDisconnected(pairingCode: string) {
    this.server?.to(`tv:${pairingCode}`).emit('tv:disconnected', {})
  }

  emitChildRemoteCommand(
    userId: string,
    profileId: string,
    command: { type: ChildRemoteCommandType; reason?: string; dailyLimitMin?: number | null; sessionLimitMin?: number | null },
  ) {
    this.server
      ?.to(`child:${userId}:${profileId}`)
      .to(`user:${userId}`)
      .emit('child:remote-command', { profileId, ...command, ts: Date.now() })
  }
}
