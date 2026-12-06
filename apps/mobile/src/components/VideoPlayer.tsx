import React, { Component, useEffect, useMemo, useRef, useCallback, useState } from 'react'
import { View, Text, StyleSheet, AppState, ActivityIndicator } from 'react-native'
import { WebView } from 'react-native-webview'
import type {
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewRenderProcessGoneEvent,
  ShouldStartLoadRequest,
} from 'react-native-webview/lib/WebViewTypes'
import { VideoView, useVideoPlayer } from 'expo-video'
import { useEventListener } from 'expo'
import { TvFocusable } from './TvFocusable'
import { TV_THEME, useIsTV } from '../utils/tv'
import {
  buildSafeEmbedUrl,
  detectContentType,
  formatNativePlayerError,
  validateVideoPlaybackUrl,
} from '../utils/videoPlayback'

const APP_ORIGIN = process.env.EXPO_PUBLIC_APP_URL ?? 'https://nour-play.app'

interface Props {
  embedUrl?: string | null
  title: string
  onWatched?: (durationSec: number, completed: boolean) => void
  autoMarkCompleteAfterSec?: number
  onNext?: () => void
  isFullscreen?: boolean
  onToggleFullscreen?: () => void
}

const ALLOWED_EMBED_HOSTS = [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'player.vimeo.com',
  'vimeo.com',
  'dailymotion.com',
  'www.dailymotion.com',
  'geo.dailymotion.com',
  'accounts.google.com',
]

function isAllowedEmbedNavigation(req: ShouldStartLoadRequest): boolean {
  const url = req.url || ''
  if (url === 'about:blank' || url.startsWith('data:')) return true
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    if (!req.isTopFrame) return true
    return ALLOWED_EMBED_HOSTS.some(
      (host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`),
    )
  } catch {
    return false
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const mins = Math.floor(total / 60)
  const rem = total % 60
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`
}

const REMOTE_KEY_LISTENER_JS = `
  (function() {
    if (window.__nourplayRemoteBound) return true;
    window.__nourplayRemoteBound = true;
    document.addEventListener('keydown', function(e) {
      var v = document.querySelector('video');
      if (!v) return;
      if (e.key === ' ' || e.code === 'Space' || e.key === 'MediaPlayPause' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        if (v.paused) v.play().catch(function(){}); else v.pause();
      } else if (e.key === 'MediaRewind' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 10);
      } else if (e.key === 'MediaFastForward' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        v.currentTime = v.currentTime + 10;
      } else if (e.key === 'm' || e.key === 'M') {
        v.muted = !v.muted;
      }
    });
  })();
  true;
`

interface BoundaryProps {
  resetKey: string
  isTV: boolean
  isFullscreen: boolean
  children: React.ReactNode
}

interface BoundaryState {
  hasError: boolean
  message: string
}

class PlayerErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Une erreur inattendue est survenue dans le lecteur vidéo.',
    }
  }

  componentDidUpdate(prevProps: BoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' })
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' })
  }

  render() {
    if (this.state.hasError) {
      const { isTV, isFullscreen } = this.props
      return (
        <View style={[styles.container, isTV && styles.containerTV, isFullscreen && styles.containerFullscreen]}>
          <View style={[styles.wrapper, isFullscreen && styles.wrapperFullscreen]}>
            <View style={styles.overlayState}>
              <Text style={styles.errorIcon}>⚠️</Text>
              <Text style={styles.errorTitle}>Lecture impossible</Text>
              <Text style={styles.errorDesc}>{this.state.message}</Text>
              <TvFocusable
                style={[styles.retryBtn, isTV && styles.tvBtn]}
                focusColor={TV_THEME.gold}
                onPress={this.handleRetry}
                hasTVPreferredFocus
              >
                <Text style={styles.retryBtnText}>↻ Réessayer</Text>
              </TvFocusable>
            </View>
          </View>
        </View>
      )
    }
    return this.props.children
  }
}

interface NativeMedia3Props {
  mediaUrl: string
  isTV: boolean
  isFullscreen: boolean
  onToggleFullscreen: () => void
  onNext?: () => void
  onWatched?: (durationSec: number, completed: boolean) => void
  autoMarkCompleteAfterSec: number
}

/**
 * Media3 / ExoPlayer native player via expo-video for direct MP4 / HLS / DASH streams.
 */
function NativeMedia3Player({
  mediaUrl,
  isTV,
  isFullscreen,
  onToggleFullscreen,
  onNext,
  onWatched,
  autoMarkCompleteAfterSec,
}: NativeMedia3Props) {
  const startTimeRef = useRef(Date.now())
  const firedRef = useRef(false)
  const completedRef = useRef(false)

  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  const sourceConfig = useMemo(
    () => ({
      uri: mediaUrl,
      contentType: detectContentType(mediaUrl),
    }),
    [mediaUrl],
  )

  const player = useVideoPlayer(sourceConfig, (p) => {
    try {
      p.loop = false
      p.timeUpdateEventInterval = 0.5
      p.keepScreenOnWhilePlaying = true
      p.bufferOptions = {
        minBufferForPlayback: 2,
        maxBufferBytes: 24 * 1024 * 1024,
        preferredForwardBufferDuration: 12,
      }
      if (isTV) {
        p.maxResolution = { width: 1920, height: 1080 }
      }
      p.play()
    } catch (err) {
      setIsLoading(false)
      setErrorMessage(formatNativePlayerError(err instanceof Error ? err.message : undefined))
    }
  })

  const fireWatched = useCallback(
    (completed: boolean) => {
      if (firedRef.current) return
      firedRef.current = true
      const elapsed = Math.round((Date.now() - startTimeRef.current) / 1000)
      onWatched?.(elapsed, completed)
    },
    [onWatched],
  )

  useEventListener(player, 'playingChange', ({ isPlaying: nextPlaying }) => {
    setIsPlaying(nextPlaying)
  })

  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (status === 'loading') {
      setIsLoading(true)
      setErrorMessage(null)
    } else if (status === 'readyToPlay') {
      setIsLoading(false)
      setErrorMessage(null)
      if (player.duration > 0) setDuration(player.duration)
    } else if (status === 'error') {
      setIsLoading(false)
      setErrorMessage(formatNativePlayerError(error?.message))
    }
  })

  useEventListener(player, 'timeUpdate', ({ currentTime: ct }) => {
    setCurrentTime(ct)
    if (player.duration > 0) setDuration(player.duration)
  })

  useEventListener(player, 'playToEnd', () => {
    completedRef.current = true
    fireWatched(true)
    onNext?.()
  })

  useEffect(() => {
    startTimeRef.current = Date.now()
    firedRef.current = false
    completedRef.current = false

    const timer = setTimeout(() => {
      completedRef.current = true
    }, autoMarkCompleteAfterSec * 1000)

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        try {
          player.pause()
        } catch {
          // Ignore already released player
        }
      }
    })

    return () => {
      clearTimeout(timer)
      appSub.remove()
      try {
        player.pause()
      } catch {
        // Ignore already released player
      }
      fireWatched(completedRef.current)
    }
  }, [mediaUrl, autoMarkCompleteAfterSec, fireWatched, player])

  const handleTogglePlay = () => {
    try {
      if (isPlaying) {
        player.pause()
      } else {
        player.play()
      }
    } catch {
      setErrorMessage('Le lecteur n’est plus disponible. Appuyez sur Réessayer.')
    }
  }

  const handleSeek = (deltaSec: number) => {
    try {
      const nextPos = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, currentTime + deltaSec))
      player.currentTime = nextPos
      setCurrentTime(nextPos)
    } catch {
      // Ignore seek on unready player
    }
  }

  const handleToggleMute = () => {
    try {
      const next = !isMuted
      player.muted = next
      setIsMuted(next)
    } catch {
      // Ignore
    }
  }

  const handleRetry = () => {
    setErrorMessage(null)
    setIsLoading(true)
    try {
      void player.replaceAsync(sourceConfig).then(() => player.play()).catch((err) => {
        setIsLoading(false)
        setErrorMessage(formatNativePlayerError(err instanceof Error ? err.message : undefined))
      })
    } catch {
      setIsLoading(false)
      setErrorMessage('Échec du rechargement de la vidéo.')
    }
  }

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  return (
    <View style={[styles.container, isTV && styles.containerTV, isFullscreen && styles.containerFullscreen]}>
      <View style={[styles.wrapper, isFullscreen && styles.wrapperFullscreen]}>
        <VideoView
          player={player}
          style={styles.webview}
          contentFit="contain"
          nativeControls={false}
          fullscreenOptions={{ enable: false }}
          surfaceType="textureView"
        />

        {isLoading && !errorMessage ? (
          <View style={styles.overlayState} pointerEvents="none">
            <ActivityIndicator size="large" color="#38bdf8" />
            <Text style={styles.overlayText}>Chargement de la vidéo…</Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={styles.overlayState}>
            <Text style={styles.errorIcon}>⚠️</Text>
            <Text style={styles.errorTitle}>Lecture impossible</Text>
            <Text style={styles.errorDesc}>{errorMessage}</Text>
            <TvFocusable
              style={[styles.retryBtn, isTV && styles.tvBtn]}
              focusColor={TV_THEME.gold}
              onPress={handleRetry}
              hasTVPreferredFocus
            >
              <Text style={styles.retryBtnText}>↻ Réessayer</Text>
            </TvFocusable>
          </View>
        ) : null}
      </View>

      {/* Progress Bar */}
      <View style={styles.progressContainer}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
        </View>
        <Text style={styles.timeLabel}>
          {formatTime(currentTime)} / {duration > 0 ? formatTime(duration) : '--:--'}
        </Text>
      </View>

      <PlayerControlsBar
        isTV={isTV}
        isPlaying={isPlaying}
        isMuted={isMuted}
        isFullscreen={isFullscreen}
        onTogglePlay={handleTogglePlay}
        onRewind10={() => handleSeek(-10)}
        onForward10={() => handleSeek(10)}
        onNext={onNext}
        onToggleFullscreen={onToggleFullscreen}
        onToggleMute={handleToggleMute}
      />
    </View>
  )
}

interface ControlsBarProps {
  isTV: boolean
  isPlaying: boolean
  isMuted: boolean
  isFullscreen: boolean
  onTogglePlay: () => void
  onRewind10: () => void
  onForward10: () => void
  onNext?: () => void
  onToggleFullscreen: () => void
  onToggleMute: () => void
}

function PlayerControlsBar({
  isTV,
  isPlaying,
  isMuted,
  isFullscreen,
  onTogglePlay,
  onRewind10,
  onForward10,
  onNext,
  onToggleFullscreen,
  onToggleMute,
}: ControlsBarProps) {
  return (
    <View style={[styles.controlsBar, isTV && styles.tvControlsBar]}>
      <View style={styles.controlsRow}>
        <TvFocusable
          style={[styles.btn, isPlaying ? styles.btnPause : styles.btnPlay, isTV && styles.tvBtn]}
          focusColor={TV_THEME.gold}
          onPress={onTogglePlay}
          hasTVPreferredFocus
        >
          <Text style={[styles.btnIcon, isPlaying && styles.btnTextPause]}>{isPlaying ? '⏸' : '▶'}</Text>
          <Text style={[styles.btnText, isPlaying && styles.btnTextPause]}>
            {isPlaying ? 'Pause' : 'Lecture'}
          </Text>
        </TvFocusable>

        <TvFocusable
          style={[styles.btnSecondary, isTV && styles.tvBtn]}
          focusColor={TV_THEME.focusAccent}
          onPress={onRewind10}
        >
          <Text style={styles.btnSecondaryText}>◀◀ -10s</Text>
        </TvFocusable>

        <TvFocusable
          style={[styles.btnSecondary, isTV && styles.tvBtn]}
          focusColor={TV_THEME.focusAccent}
          onPress={onForward10}
        >
          <Text style={styles.btnSecondaryText}>+10s ▶▶</Text>
        </TvFocusable>

        {onNext ? (
          <TvFocusable
            style={[styles.btnNext, isTV && styles.tvBtn]}
            focusColor={TV_THEME.gold}
            onPress={onNext}
          >
            <Text style={styles.btnNextText}>Suivant ⏭️</Text>
          </TvFocusable>
        ) : null}

        <TvFocusable
          style={[styles.btnSecondary, isTV && styles.tvBtn]}
          focusColor={TV_THEME.focusAccent}
          onPress={onToggleFullscreen}
        >
          <Text style={styles.btnSecondaryText}>
            {isFullscreen ? '🗗 Réduire' : '⛶ Plein écran'}
          </Text>
        </TvFocusable>

        <TvFocusable
          style={[styles.btnIconOnly, isTV && styles.tvBtn]}
          focusColor={TV_THEME.focusAccent}
          onPress={onToggleMute}
        >
          <Text style={styles.btnIconText}>{isMuted ? '🔇' : '🔊'}</Text>
        </TvFocusable>
      </View>
    </View>
  )
}

export function VideoPlayer({
  embedUrl,
  title,
  onWatched,
  autoMarkCompleteAfterSec = 300,
  onNext,
  isFullscreen: externalFullscreen,
  onToggleFullscreen,
}: Props) {
  const isTV = useIsTV()
  const [internalFullscreen, setInternalFullscreen] = useState(false)
  const isFullscreen = externalFullscreen !== undefined ? externalFullscreen : internalFullscreen

  const toggleFullscreen = useCallback(() => {
    if (onToggleFullscreen) {
      onToggleFullscreen()
    } else {
      setInternalFullscreen((prev) => !prev)
    }
  }, [onToggleFullscreen])

  const validation = useMemo(() => validateVideoPlaybackUrl(embedUrl), [embedUrl])

  if (!validation.valid) {
    return (
      <View style={[styles.container, isTV && styles.containerTV, isFullscreen && styles.containerFullscreen]}>
        <View style={[styles.wrapper, isFullscreen && styles.wrapperFullscreen]}>
          <View style={styles.overlayState}>
            <Text style={styles.errorIcon}>⚠️</Text>
            <Text style={styles.errorTitle}>Lecture impossible</Text>
            <Text style={styles.errorDesc}>{validation.errorMessage}</Text>
          </View>
        </View>
      </View>
    )
  }

  return (
    <PlayerErrorBoundary resetKey={validation.url} isTV={isTV} isFullscreen={isFullscreen}>
      {validation.isDirect ? (
        <NativeMedia3Player
          mediaUrl={validation.url}
          isTV={isTV}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onNext={onNext}
          onWatched={onWatched}
          autoMarkCompleteAfterSec={autoMarkCompleteAfterSec}
        />
      ) : (
        <HardenedWebViewPlayer
          embedUrl={validation.url}
          title={title}
          isTV={isTV}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onNext={onNext}
          onWatched={onWatched}
          autoMarkCompleteAfterSec={autoMarkCompleteAfterSec}
        />
      )}
    </PlayerErrorBoundary>
  )
}

interface HardenedWebViewProps {
  embedUrl: string
  title: string
  isTV: boolean
  isFullscreen: boolean
  onToggleFullscreen: () => void
  onNext?: () => void
  onWatched?: (durationSec: number, completed: boolean) => void
  autoMarkCompleteAfterSec: number
}

/**
 * Hardened WebView embed player for YouTube/Vimeo/Dailymotion.
 * Prevents Android TV surface crashes, avoids extra hardware FBO VRAM exhaustion,
 * guards navigation, recovers from render process death, and cleans up safely on unmount.
 */
interface WebViewHandle {
  injectJavaScript: (script: string) => void
  stopLoading: () => void
}

function HardenedWebViewPlayer({
  embedUrl,
  isTV,
  isFullscreen,
  onToggleFullscreen,
  onNext,
  onWatched,
  autoMarkCompleteAfterSec,
}: HardenedWebViewProps) {
  const webViewRef = useRef<WebViewHandle | null>(null)
  const isMountedRef = useRef(true)
  const startTimeRef = useRef(Date.now())
  const firedRef = useRef(false)
  const completedRef = useRef(false)

  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    setIsReady(false)
    const timeout = setTimeout(() => {
      if (isMountedRef.current) setIsReady(true)
    }, 180)
    return () => clearTimeout(timeout)
  }, [embedUrl, reloadNonce])

  // Watchdog timeout if embed stalls indefinitely
  useEffect(() => {
    if (!isLoading || errorMessage) return
    const watchdog = setTimeout(() => {
      if (isMountedRef.current) {
        setIsLoading(false)
        setErrorMessage('Le chargement de la vidéo prend trop de temps. Vérifiez votre connexion et réessayez.')
      }
    }, 20000)
    return () => clearTimeout(watchdog)
  }, [isLoading, errorMessage, reloadNonce])

  const fireWatched = useCallback(
    (completed: boolean) => {
      if (firedRef.current) return
      firedRef.current = true
      const elapsed = Math.round((Date.now() - startTimeRef.current) / 1000)
      onWatched?.(elapsed, completed)
    },
    [onWatched],
  )

  const cleanupWebViewMedia = useCallback(() => {
    const view = webViewRef.current
    if (!view) return
    try {
      view.injectJavaScript(`
        (function() {
          try {
            var videos = document.querySelectorAll('video');
            for (var i = 0; i < videos.length; i++) {
              videos[i].pause();
              videos[i].removeAttribute('src');
              videos[i].load();
            }
          } catch (e) {}
        })();
        true;
      `)
    } catch {
      // Native view may already be detached
    }
    try {
      view.stopLoading()
    } catch {
      // Native view may already be detached
    }
  }, [])

  useEffect(() => {
    startTimeRef.current = Date.now()
    firedRef.current = false
    completedRef.current = false
    setIsPlaying(true)
    setIsLoading(true)
    setErrorMessage(null)

    const timer = setTimeout(() => {
      completedRef.current = true
    }, autoMarkCompleteAfterSec * 1000)

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        setIsPlaying(false)
        try {
          webViewRef.current?.injectJavaScript(
            `(function(){ var v = document.querySelector('video'); if (v) v.pause(); })(); true;`,
          )
        } catch {
          // Ignore
        }
      }
    })

    return () => {
      clearTimeout(timer)
      appSub.remove()
      cleanupWebViewMedia()
      fireWatched(completedRef.current)
    }
  }, [embedUrl, autoMarkCompleteAfterSec, fireWatched, cleanupWebViewMedia])

  const safeUrl = useMemo(() => buildSafeEmbedUrl(embedUrl) || embedUrl, [embedUrl])
  const isYouTube = safeUrl.includes('youtube.com/embed/') || safeUrl.includes('youtube-nocookie.com/embed/')

  const injectSafe = (code: string) => {
    try {
      webViewRef.current?.injectJavaScript(code)
    } catch {
      // Ignore if WebView unmounted or crashed
    }
  }

  const togglePlay = () => {
    const next = !isPlaying
    setIsPlaying(next)
    const code = next
      ? `(function(){ var v = document.querySelector('video'); if (v) v.play().catch(function(){}); else window.postMessage('{"event":"command","func":"playVideo"}', '*'); })(); true;`
      : `(function(){ var v = document.querySelector('video'); if (v) v.pause(); else window.postMessage('{"event":"command","func":"pauseVideo"}', '*'); })(); true;`
    injectSafe(code)
  }

  const rewind10 = () => {
    injectSafe(`
      (function(){
        var v = document.querySelector('video');
        if (v) v.currentTime = Math.max(0, v.currentTime - 10);
      })();
      true;
    `)
  }

  const forward10 = () => {
    injectSafe(`
      (function(){
        var v = document.querySelector('video');
        if (v) v.currentTime += 10;
      })();
      true;
    `)
  }

  const toggleMute = () => {
    const next = !isMuted
    setIsMuted(next)
    injectSafe(`
      (function(){
        var v = document.querySelector('video');
        if (v) v.muted = ${next};
      })();
      true;
    `)
  }

  const handleRetry = () => {
    setErrorMessage(null)
    setIsLoading(true)
    setReloadNonce((n) => n + 1)
  }

  const handleError = (e: WebViewErrorEvent) => {
    setIsLoading(false)
    setErrorMessage(e.nativeEvent?.description || 'Erreur de chargement du lecteur vidéo.')
  }

  const handleHttpError = (e: WebViewHttpErrorEvent) => {
    if (e.nativeEvent?.statusCode >= 400) {
      setIsLoading(false)
      setErrorMessage(`Vidéo temporairement indisponible (HTTP ${e.nativeEvent.statusCode}).`)
    }
  }

  const handleRenderProcessGone = (e: WebViewRenderProcessGoneEvent) => {
    setIsLoading(false)
    const crashed = e.nativeEvent?.didCrash
    setErrorMessage(
      crashed
        ? 'Le moteur vidéo a rencontré une erreur mémoire sur la TV. Appuyez sur Réessayer.'
        : 'Le lecteur vidéo a été interrompu par le système. Appuyez sur Réessayer.',
    )
  }

  return (
    <View style={[styles.container, isTV && styles.containerTV, isFullscreen && styles.containerFullscreen]}>
      <View style={[styles.wrapper, isFullscreen && styles.wrapperFullscreen]}>
        {!errorMessage && isReady ? (
          <WebView
            key={`${safeUrl}:${reloadNonce}`}
            ref={webViewRef as never}
            source={{
              uri: safeUrl,
              headers: isYouTube ? { Referer: `${APP_ORIGIN}/` } : undefined,
            }}
            style={styles.webview}
            androidLayerType="none"
            allowsFullscreenVideo={!isTV}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            setSupportMultipleWindows={false}
            javaScriptEnabled
            domStorageEnabled
            thirdPartyCookiesEnabled
            injectedJavaScript={REMOTE_KEY_LISTENER_JS}
            originWhitelist={['https://*', 'http://*']}
            onShouldStartLoadWithRequest={isAllowedEmbedNavigation}
            onLoadStart={() => setIsLoading(true)}
            onLoadEnd={() => setIsLoading(false)}
            onError={handleError}
            onHttpError={handleHttpError}
            onRenderProcessGone={handleRenderProcessGone}
            onOpenWindow={() => {}}
            contentMode={isTV ? 'desktop' : 'mobile'}
          />
        ) : null}

        {isLoading && !errorMessage ? (
          <View style={styles.overlayState} pointerEvents="none">
            <ActivityIndicator size="large" color="#38bdf8" />
            <Text style={styles.overlayText}>Chargement de la vidéo…</Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={styles.overlayState}>
            <Text style={styles.errorIcon}>⚠️</Text>
            <Text style={styles.errorTitle}>Lecture interrompue</Text>
            <Text style={styles.errorDesc}>{errorMessage}</Text>
            <TvFocusable
              style={[styles.retryBtn, isTV && styles.tvBtn]}
              focusColor={TV_THEME.gold}
              onPress={handleRetry}
              hasTVPreferredFocus
            >
              <Text style={styles.retryBtnText}>↻ Réessayer</Text>
            </TvFocusable>
          </View>
        ) : null}
      </View>

      <PlayerControlsBar
        isTV={isTV}
        isPlaying={isPlaying}
        isMuted={isMuted}
        isFullscreen={isFullscreen}
        onTogglePlay={togglePlay}
        onRewind10={rewind10}
        onForward10={forward10}
        onNext={onNext}
        onToggleFullscreen={onToggleFullscreen}
        onToggleMute={toggleMute}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    backgroundColor: '#090d16',
    borderRadius: 16,
    overflow: 'hidden',
  },
  containerTV: {
    borderRadius: 0,
    overflow: 'visible',
  },
  containerFullscreen: {
    borderRadius: 0,
    flex: 1,
    height: '100%',
  },
  wrapper: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000',
    position: 'relative',
  },
  wrapperFullscreen: {
    flex: 1,
    aspectRatio: undefined,
  },
  webview: {
    flex: 1,
    backgroundColor: '#000',
  },
  overlayState: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(9, 13, 22, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  overlayText: {
    color: '#cbd5e1',
    fontSize: 15,
    fontWeight: '700',
  },
  errorIcon: { fontSize: 34 },
  errorTitle: {
    color: '#f8fafc',
    fontSize: 18,
    fontWeight: '800',
  },
  errorDesc: {
    color: '#cbd5e1',
    fontSize: 14,
    textAlign: 'center',
    maxWidth: 460,
    lineHeight: 20,
  },
  retryBtn: {
    marginTop: 8,
    backgroundColor: '#0284c7',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  progressContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 8,
    backgroundColor: '#0f172a',
  },
  progressTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#1e293b',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#38bdf8',
  },
  timeLabel: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '700',
  },
  controlsBar: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  tvControlsBar: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  tvBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    minHeight: 46,
  },
  btnPlay: {
    backgroundColor: '#1c90d8',
  },
  btnPause: {
    backgroundColor: '#f59e0b',
  },
  btnIcon: {
    fontSize: 15,
    color: '#fff',
    fontWeight: '900',
  },
  btnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
  btnTextPause: {
    color: '#0f172a',
  },
  btnSecondary: {
    backgroundColor: '#1e293b',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
  },
  btnSecondaryText: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '700',
  },
  btnNext: {
    backgroundColor: '#059669',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  btnNextText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
  btnIconOnly: {
    backgroundColor: '#1e293b',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
  },
  btnIconText: {
    fontSize: 15,
  },
})
