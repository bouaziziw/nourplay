import React, { Component, useEffect, useMemo, useRef, useCallback, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  AppState,
  ActivityIndicator,
  Pressable,
  findNodeHandle,
} from 'react-native'
import { WebView } from 'react-native-webview'
import type {
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewMessageEvent,
  WebViewRenderProcessGoneEvent,
  ShouldStartLoadRequest,
} from 'react-native-webview/lib/WebViewTypes'
import { VideoView, useVideoPlayer } from 'expo-video'
import { useEventListener } from 'expo'
import { TvFocusable } from './TvFocusable'
import { TV_THEME, useIsTV } from '../utils/tv'
import {
  buildSafeEmbedUrl,
  classifyEmbedError,
  type EmbedErrorInfo,
  isAllowedEmbedNavigationUrl,
  detectContentType,
  formatNativePlayerError,
  formatQualityLabel,
  pickQualityOptions,
  validateVideoPlaybackUrl,
  type VideoQualityOption,
} from '../utils/videoPlayback'

const APP_ORIGIN = process.env.EXPO_PUBLIC_APP_URL ?? 'https://nour-play.app'

interface Props {
  embedUrl?: string | null
  title: string
  onWatched?: (durationSec: number, completed: boolean) => void
  autoMarkCompleteAfterSec?: number
  onNext?: () => void
  /** Called once when the embed is permanently unplayable (owner-disabled, removed, restricted). */
  onUnavailable?: (kind: string) => void
  isFullscreen?: boolean
  onToggleFullscreen?: () => void
}

function isAllowedEmbedNavigation(req: ShouldStartLoadRequest): boolean {
  return isAllowedEmbedNavigationUrl(req.url || '', req.isTopFrame !== false)
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const mins = Math.floor(total / 60)
  const rem = total % 60
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`
}

type FocusableNode = React.ComponentRef<typeof Pressable> | View

function focusNativeNode(node: FocusableNode | null | undefined): void {
  try {
    ;(node as unknown as { focus?: () => void } | null)?.focus?.()
  } catch {
    // Ignore if unmounted
  }
}

/**
 * Prevents Android WebView embeds (YouTube/Vimeo/Dailymotion) from zooming or
 * overflowing the TV viewport, enforcing `object-fit: contain` (aspect ratio kept).
 */
const WEBVIEW_VIEWPORT_CSS_JS = `
  (function() {
    function enforceContainLayout() {
      try {
        var head = document.head || document.documentElement;
        if (head && !document.getElementById('__nourplay_viewport')) {
          var meta = document.querySelector('meta[name="viewport"]');
          if (!meta) {
            meta = document.createElement('meta');
            meta.name = 'viewport';
            head.appendChild(meta);
          }
          meta.id = '__nourplay_viewport';
          meta.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no';
        }
        if (head && !document.getElementById('__nourplay_fit_css')) {
          var style = document.createElement('style');
          style.id = '__nourplay_fit_css';
          style.textContent = [
            'html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; max-width: 100vw !important; max-height: 100vh !important; overflow: hidden !important; background: #000 !important; }',
            '#player, .html5-video-player, .html5-video-container, .vp-video-wrapper, .vp-video { width: 100% !important; height: 100% !important; max-width: 100% !important; max-height: 100% !important; }',
            '.ytp-youtube-button, .ytp-watermark, .ytp-title, .ytp-title-link, .ytp-chrome-top, .ytp-ce-element, .ytp-cards-teaser, .ytp-cards-button, .ytp-endscreen-content, .ytp-pause-overlay, .ytp-share-button, .ytp-watch-later-button, .ytp-impression-link, .ytp-error-content-wrap-subreason a, .ytp-button.ytp-copylink-button { display: none !important; pointer-events: none !important; }',
            'a[href] { pointer-events: none !important; }',
            '.ytp-youtube-button, .ytp-watermark, .ytp-title, .ytp-title-link, .ytp-chrome-top, .ytp-ce-element, .ytp-cards-teaser, .ytp-cards-button, .ytp-endscreen-content, .ytp-pause-overlay, .ytp-share-button, .ytp-watch-later-button, .ytp-impression-link, .ytp-error-content-wrap-subreason a { display: none !important; pointer-events: none !important; }',
            'a[href] { pointer-events: none !important; }',
            'video, video.html5-main-video { width: 100% !important; height: 100% !important; max-width: 100% !important; max-height: 100% !important; left: 0 !important; top: 0 !important; object-fit: contain !important; transform: none !important; }'
          ].join(' ');
          head.appendChild(style);
        }
      } catch (e) {}
    }
    enforceContainLayout();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', enforceContainLayout);
    }
  })();
  true;
`

/**
 * Bridges HTML5 <video> / YouTube embed state, remote media keys, and autoplay.
 */
const WEBVIEW_BRIDGE_JS = `
  (function() {
    if (window.__nourplayBridgeBound) return true;
    window.__nourplayBridgeBound = true;

    function post(payload) {
      try {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      } catch (e) {}
    }

    function sendYtCommand(func, args) {
      try {
        var mp = document.getElementById('movie_player');
        if (mp && typeof mp[func] === 'function') {
          mp[func](args);
          return true;
        }
      } catch (e) {}
      try {
        window.postMessage(JSON.stringify({ event: 'command', func: func, args: args === undefined ? '' : args }), '*');
      } catch (e) {}
      return false;
    }

    function bindVideo(v) {
      if (!v || v.__npBound) return;
      v.__npBound = true;
      v.style.setProperty('width', '100%', 'important');
      v.style.setProperty('height', '100%', 'important');
      v.style.setProperty('left', '0', 'important');
      v.style.setProperty('top', '0', 'important');
      v.style.setProperty('object-fit', 'contain', 'important');
      v.style.setProperty('transform', 'none', 'important');

      var lastTimeEmit = 0;
      function emitState(force) {
        var now = Date.now();
        if (!force && now - lastTimeEmit < 450) return;
        lastTimeEmit = now;
        post({
          type: 'state',
          playing: !v.paused && !v.ended,
          muted: !!v.muted,
          currentTime: Number.isFinite(v.currentTime) ? v.currentTime : 0,
          duration: Number.isFinite(v.duration) ? v.duration : 0
        });
      }

      v.addEventListener('play', function() { emitState(true); });
      v.addEventListener('playing', function() { emitState(true); });
      v.addEventListener('pause', function() { emitState(true); });
      v.addEventListener('volumechange', function() { emitState(true); });
      v.addEventListener('loadedmetadata', function() { emitState(true); });
      v.addEventListener('timeupdate', function() { emitState(false); });
      v.addEventListener('ended', function() {
        emitState(true);
        post({ type: 'ended' });
      });

      emitState(true);
    }

    var errorPosted = false;
    function checkEmbedError() {
      if (errorPosted) return;
      try {
        var el = document.querySelector('.ytp-error');
        if (!el || el.offsetParent === null && getComputedStyle(el).display === 'none') return;
        var reasonEl = el.querySelector('.ytp-error-content-wrap-reason');
        var reason = ((reasonEl && reasonEl.textContent) || el.textContent || '').trim().slice(0, 200);
        errorPosted = true;
        post({ type: 'embed-error', reason: reason });
      } catch (e) {}
    }
    setInterval(checkEmbedError, 500);
    try { new MutationObserver(checkEmbedError).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}

    var errorPosted = false;
    function checkEmbedError() {
      if (errorPosted) return;
      try {
        var el = document.querySelector('.ytp-error');
        if (!el || getComputedStyle(el).display === 'none') return;
        var reasonEl = el.querySelector('.ytp-error-content-wrap-reason');
        var reason = ((reasonEl && reasonEl.textContent) || el.textContent || '').trim().slice(0, 200);
        errorPosted = true;
        post({ type: 'embed-error', reason: reason });
      } catch (e) {}
    }
    setInterval(checkEmbedError, 500);
    try { new MutationObserver(checkEmbedError).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}

    function attemptAutoplay() {
      var v = document.querySelector('video');
      if (v) {
        bindVideo(v);
        if (v.paused && !v.ended) {
          var p = v.play();
          if (p && typeof p.catch === 'function') {
            p.catch(function() {
              v.muted = true;
              v.play().catch(function() {});
              post({
                type: 'state',
                playing: !v.paused,
                muted: true,
                currentTime: Number.isFinite(v.currentTime) ? v.currentTime : 0,
                duration: Number.isFinite(v.duration) ? v.duration : 0
              });
            });
          }
        }
      } else {
        sendYtCommand('playVideo');
      }
    }

    window.__nourplayTriggerPlay = function() {
      attemptAutoplay();
      sendYtCommand('playVideo');
    };

    var observer = new MutationObserver(function() {
      var v = document.querySelector('video');
      if (v) bindVideo(v);
    });
    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    document.addEventListener('keydown', function(e) {
      var v = document.querySelector('video');
      if (!v) return;
      if (e.key === ' ' || e.code === 'Space' || e.key === 'Enter' || e.key === 'MediaPlayPause' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        if (v.paused) attemptAutoplay(); else v.pause();
      } else if (e.key === 'ArrowLeft' || e.key === 'MediaRewind' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 10);
      } else if (e.key === 'ArrowRight' || e.key === 'MediaFastForward' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        v.currentTime = v.currentTime + 10;
      } else if (e.key === 'm' || e.key === 'M') {
        v.muted = !v.muted;
      }
    });

    attemptAutoplay();
    var tries = 0;
    var bootTimer = setInterval(function() {
      tries += 1;
      var v = document.querySelector('video');
      if (v) bindVideo(v);
      if (v && !v.paused) {
        clearInterval(bootTimer);
        return;
      }
      attemptAutoplay();
      if (tries >= 8) clearInterval(bootTimer);
    }, 450);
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

interface FullscreenRemoteOverlayProps {
  isTV: boolean
  onTogglePlay: () => void
  onRewind10: () => void
  onForward10: () => void
  onRevealControls: () => void
  centerRef: React.MutableRefObject<FocusableNode | null>
}

/**
 * 5-way D-pad capture overlay for TV fullscreen playback when controls are hidden:
 * - OK (DPAD_CENTER / Enter): Play / Pause
 * - Left / Right arrows: -10s / +10s seek
 * - Up / Down arrows: Show full controls overlay
 * On touch devices, tapping toggles the controls overlay.
 */
function TvFullscreenRemoteOverlay({
  isTV,
  onTogglePlay,
  onRewind10,
  onForward10,
  onRevealControls,
  centerRef,
}: FullscreenRemoteOverlayProps) {
  const [centerHandle, setCenterHandle] = useState<number | undefined>(undefined)
  const [leftHandle, setLeftHandle] = useState<number | undefined>(undefined)
  const [rightHandle, setRightHandle] = useState<number | undefined>(undefined)
  const [upHandle, setUpHandle] = useState<number | undefined>(undefined)
  const [downHandle, setDownHandle] = useState<number | undefined>(undefined)

  const bindHandle = useCallback((setter: React.Dispatch<React.SetStateAction<number | undefined>>) => {
    return (node: FocusableNode | null) => {
      const h = node ? findNodeHandle(node as never) : null
      const next = typeof h === 'number' ? h : undefined
      setter((prev) => (prev === next ? prev : next))
    }
  }, [])

  const setCenterNode = useCallback(
    (node: FocusableNode | null) => {
      centerRef.current = node
      const h = node ? findNodeHandle(node as never) : null
      const next = typeof h === 'number' ? h : undefined
      setCenterHandle((prev) => (prev === next ? prev : next))
    },
    [centerRef],
  )

  const setLeftNode = useMemo(() => bindHandle(setLeftHandle), [bindHandle])
  const setRightNode = useMemo(() => bindHandle(setRightHandle), [bindHandle])
  const setUpNode = useMemo(() => bindHandle(setUpHandle), [bindHandle])
  const setDownNode = useMemo(() => bindHandle(setDownHandle), [bindHandle])

  useEffect(() => {
    if (!isTV) return
    const id = requestAnimationFrame(() => focusNativeNode(centerRef.current))
    return () => cancelAnimationFrame(id)
  }, [isTV, centerRef])

  const refocusCenter = useCallback(() => {
    requestAnimationFrame(() => focusNativeNode(centerRef.current))
  }, [centerRef])

  if (!isTV) {
    return (
      <Pressable
        style={styles.touchFullscreenTapLayer}
        onPress={onRevealControls}
        accessibilityLabel="Afficher les commandes vidéo"
      />
    )
  }

  return (
    <View style={styles.remoteOverlayRoot}>
      <Pressable
        ref={setCenterNode}
        focusable
        hasTVPreferredFocus
        onPress={onTogglePlay}
        nextFocusLeft={leftHandle}
        nextFocusRight={rightHandle}
        nextFocusUp={upHandle}
        nextFocusDown={downHandle}
        style={styles.remoteCenterCatcher}
        accessibilityLabel="Lecture ou pause"
      />
      <Pressable
        ref={setLeftNode}
        focusable
        onFocus={() => {
          onRewind10()
          refocusCenter()
        }}
        nextFocusRight={centerHandle}
        nextFocusLeft={leftHandle}
        nextFocusUp={upHandle}
        nextFocusDown={downHandle}
        style={[styles.remoteSentinel, styles.sentinelLeft]}
      />
      <Pressable
        ref={setRightNode}
        focusable
        onFocus={() => {
          onForward10()
          refocusCenter()
        }}
        nextFocusLeft={centerHandle}
        nextFocusRight={rightHandle}
        nextFocusUp={upHandle}
        nextFocusDown={downHandle}
        style={[styles.remoteSentinel, styles.sentinelRight]}
      />
      <Pressable
        ref={setUpNode}
        focusable
        onFocus={onRevealControls}
        nextFocusDown={centerHandle}
        style={[styles.remoteSentinel, styles.sentinelTop]}
      />
      <Pressable
        ref={setDownNode}
        focusable
        onFocus={onRevealControls}
        nextFocusUp={centerHandle}
        style={[styles.remoteSentinel, styles.sentinelBottom]}
      />
    </View>
  )
}

function useFullscreenOverlayControls(isFullscreen: boolean, isPlaying: boolean, isTV: boolean) {
  const [showControls, setShowControls] = useState(false)
  const [hudMessage, setHudMessage] = useState<string | null>(null)
  const [showBootHint, setShowBootHint] = useState(isTV && isFullscreen)
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const remoteCenterRef = useRef<FocusableNode | null>(null)

  const clearTimers = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current)
      hideControlsTimerRef.current = null
    }
    if (hudTimerRef.current) {
      clearTimeout(hudTimerRef.current)
      hudTimerRef.current = null
    }
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  useEffect(() => {
    if (!isFullscreen) {
      setShowControls(false)
      setShowBootHint(false)
      clearTimers()
      return
    }
    setShowControls(false)
    if (isTV) {
      setShowBootHint(true)
      const hintTimer = setTimeout(() => setShowBootHint(false), 4000)
      return () => clearTimeout(hintTimer)
    }
    return undefined
  }, [isFullscreen, isTV, clearTimers])

  const scheduleAutoHide = useCallback(() => {
    if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current)
    if (!isFullscreen || !isPlaying) return
    hideControlsTimerRef.current = setTimeout(() => {
      setShowControls(false)
      if (isTV) {
        requestAnimationFrame(() => focusNativeNode(remoteCenterRef.current))
      }
    }, 4200)
  }, [isFullscreen, isPlaying, isTV])

  useEffect(() => {
    if (showControls && isFullscreen) {
      scheduleAutoHide()
    }
  }, [showControls, isFullscreen, isPlaying, scheduleAutoHide])

  const revealControls = useCallback(() => {
    setShowBootHint(false)
    setShowControls(true)
    scheduleAutoHide()
  }, [scheduleAutoHide])

  const hideControls = useCallback(() => {
    if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current)
    setShowControls(false)
    if (isTV) {
      requestAnimationFrame(() => focusNativeNode(remoteCenterRef.current))
    }
  }, [isTV])

  const showHud = useCallback((msg: string) => {
    setShowBootHint(false)
    setHudMessage(msg)
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current)
    hudTimerRef.current = setTimeout(() => setHudMessage(null), 2000)
  }, [])

  return {
    showControls,
    hudMessage,
    showBootHint,
    remoteCenterRef,
    revealControls,
    hideControls,
    scheduleAutoHide,
    showHud,
  }
}

interface NativeMedia3Props {
  mediaUrl: string
  title: string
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
  title,
  isTV,
  isFullscreen,
  onToggleFullscreen,
  onNext,
  onWatched,
  autoMarkCompleteAfterSec,
}: NativeMedia3Props) {
  const isMountedRef = useRef(true)
  const initErrorRef = useRef<string | null>(null)
  const autoPlayPendingRef = useRef(true)
  const startTimeRef = useRef(Date.now())
  const firedRef = useRef(false)
  const completedRef = useRef(false)

  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [qualityOptions, setQualityOptions] = useState<VideoQualityOption[]>([])
  const [selectedQuality, setSelectedQuality] = useState<VideoQualityOption | null>(null)
  const [activeTrackHeight, setActiveTrackHeight] = useState<number | null>(null)

  const {
    showControls,
    hudMessage,
    showBootHint,
    remoteCenterRef,
    revealControls,
    hideControls,
    scheduleAutoHide,
    showHud,
  } = useFullscreenOverlayControls(isFullscreen, isPlaying, isTV)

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
        minBufferForPlayback: 2.5,
        maxBufferBytes: 0,
        preferredForwardBufferDuration: 20,
      }
      // Allow adaptive playback up to the highest quality supported by the TV decoder
      p.maxResolution = null
      autoPlayPendingRef.current = true
      p.play()
    } catch (err) {
      initErrorRef.current = formatNativePlayerError(err instanceof Error ? err.message : undefined)
    }
  })

  useEffect(() => {
    isMountedRef.current = true
    autoPlayPendingRef.current = true
    setQualityOptions([])
    setSelectedQuality(null)
    setActiveTrackHeight(null)
    if (initErrorRef.current) {
      setIsLoading(false)
      setErrorMessage(initErrorRef.current)
      initErrorRef.current = null
    }
    return () => {
      isMountedRef.current = false
    }
  }, [mediaUrl])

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
    if (!isMountedRef.current) return
    setIsPlaying(nextPlaying)
    if (nextPlaying) {
      autoPlayPendingRef.current = false
      setIsLoading(false)
    }
  })

  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (!isMountedRef.current) return
    if (status === 'loading') {
      setIsLoading(true)
      setErrorMessage(null)
    } else if (status === 'readyToPlay') {
      setIsLoading(false)
      setErrorMessage(null)
      if (player.duration > 0) setDuration(player.duration)
      if (autoPlayPendingRef.current && !player.playing) {
        try {
          player.play()
        } catch {
          // Ignore transient play failure
        }
      }
    } else if (status === 'error') {
      setIsLoading(false)
      setErrorMessage(formatNativePlayerError(error?.message))
    }
  })

  useEventListener(player, 'sourceLoad', ({ duration: loadedDur, availableVideoTracks }) => {
    if (!isMountedRef.current) return
    if (loadedDur > 0) setDuration(loadedDur)
    const opts = pickQualityOptions(availableVideoTracks ?? [])
    setQualityOptions(opts)
    if (player.videoTrack?.size?.height) {
      setActiveTrackHeight(player.videoTrack.size.height)
    }
  })

  useEventListener(player, 'videoTrackChange', ({ videoTrack }) => {
    if (!isMountedRef.current) return
    setActiveTrackHeight(videoTrack?.size?.height ?? null)
  })

  useEventListener(player, 'timeUpdate', ({ currentTime: ct }) => {
    if (!isMountedRef.current) return
    setCurrentTime(ct)
    if (player.duration > 0) setDuration(player.duration)
  })

  useEventListener(player, 'playToEnd', () => {
    if (!isMountedRef.current) return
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
      if (nextState !== 'active' && isMountedRef.current) {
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
      fireWatched(completedRef.current)
    }
  }, [mediaUrl, autoMarkCompleteAfterSec, fireWatched, player])

  const handleTogglePlay = () => {
    try {
      if (isPlaying) {
        autoPlayPendingRef.current = false
        player.pause()
        showHud('⏸ Pause')
      } else {
        autoPlayPendingRef.current = true
        player.play()
        showHud('▶ Lecture')
      }
      scheduleAutoHide()
    } catch {
      setErrorMessage('Le lecteur n’est plus disponible. Appuyez sur Réessayer.')
    }
  }

  const handleSeek = (deltaSec: number) => {
    try {
      const nextPos = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, currentTime + deltaSec))
      player.currentTime = nextPos
      setCurrentTime(nextPos)
      showHud(deltaSec < 0 ? `◀◀ ${deltaSec}s` : `+${deltaSec}s ▶▶`)
      scheduleAutoHide()
    } catch {
      // Ignore seek on unready player
    }
  }

  const handleToggleMute = () => {
    try {
      const next = !isMuted
      player.muted = next
      setIsMuted(next)
      showHud(next ? '🔇 Son coupé' : '🔊 Son activé')
      scheduleAutoHide()
    } catch {
      // Ignore
    }
  }

  const handleCycleQuality = () => {
    if (qualityOptions.length === 0) return
    let nextOption: VideoQualityOption | null = null
    if (!selectedQuality) {
      nextOption = qualityOptions[0]
    } else {
      const idx = qualityOptions.findIndex((o) => o.height === selectedQuality.height)
      nextOption = idx >= 0 && idx + 1 < qualityOptions.length ? qualityOptions[idx + 1] : null
    }
    setSelectedQuality(nextOption)
    try {
      player.maxResolution = nextOption ? { width: nextOption.width, height: nextOption.height } : null
    } catch {
      // Ignore
    }
    const label = nextOption ? nextOption.label : 'Auto (Max)'
    showHud(`🎞 Qualité : ${label}`)
    scheduleAutoHide()
  }

  const handleRetry = () => {
    setErrorMessage(null)
    setIsLoading(true)
    autoPlayPendingRef.current = true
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

  const qualityLabel = useMemo(() => {
    if (selectedQuality) return selectedQuality.label
    if (activeTrackHeight) return `Auto · ${formatQualityLabel(activeTrackHeight)}`
    return 'Auto (Max)'
  }, [selectedQuality, activeTrackHeight])

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  return (
    <View style={[styles.container, isTV && styles.containerTV, isFullscreen && styles.containerFullscreen]}>
      <View style={[styles.wrapper, isFullscreen && styles.wrapperFullscreen]}>
        <VideoView
          player={player}
          style={styles.mediaSurface}
          contentFit="contain"
          nativeControls={false}
          fullscreenOptions={{ enable: false }}
          useExoShutter
          surfaceType={isTV ? 'surfaceView' : 'textureView'}
        />

        {isFullscreen && !showControls && !errorMessage ? (
          <TvFullscreenRemoteOverlay
            isTV={isTV}
            onTogglePlay={handleTogglePlay}
            onRewind10={() => handleSeek(-10)}
            onForward10={() => handleSeek(10)}
            onRevealControls={revealControls}
            centerRef={remoteCenterRef}
          />
        ) : null}

        {isFullscreen && (hudMessage || showBootHint) && !showControls && !errorMessage ? (
          <View style={styles.hudContainer} pointerEvents="none">
            {hudMessage ? (
              <View style={styles.hudPill}>
                <Text style={styles.hudText}>{hudMessage}</Text>
              </View>
            ) : (
              <View style={styles.bootHintBar}>
                <Text style={styles.bootHintTitle} numberOfLines={1}>{title}</Text>
                <Text style={styles.bootHintKeys}>
                  OK : Lecture/Pause · ◀ ▶ : ±10s · ▼ : Commandes · Retour : Réduire
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {isFullscreen && showControls && !errorMessage ? (
          <View style={styles.fullscreenControlsOverlay}>
            <Pressable
              style={styles.fullscreenBackdropTap}
              onPress={hideControls}
            />
            <View style={styles.fullscreenTopGradient} pointerEvents="none">
              <Text style={styles.fullscreenTitle} numberOfLines={1}>{title}</Text>
              <Text style={styles.fullscreenQualityPill}>🎞 {qualityLabel}</Text>
            </View>
            <View style={styles.fullscreenBottomPanel}>
              <View style={styles.progressContainerOverlay}>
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
                qualityLabel={qualityOptions.length > 1 ? qualityLabel : undefined}
                onTogglePlay={handleTogglePlay}
                onRewind10={() => handleSeek(-10)}
                onForward10={() => handleSeek(10)}
                onCycleQuality={qualityOptions.length > 1 ? handleCycleQuality : undefined}
                onNext={onNext}
                onToggleFullscreen={onToggleFullscreen}
                onToggleMute={handleToggleMute}
                onControlFocus={scheduleAutoHide}
              />
            </View>
          </View>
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

      {!isFullscreen ? (
        <>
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
            qualityLabel={qualityOptions.length > 1 ? qualityLabel : undefined}
            onTogglePlay={handleTogglePlay}
            onRewind10={() => handleSeek(-10)}
            onForward10={() => handleSeek(10)}
            onCycleQuality={qualityOptions.length > 1 ? handleCycleQuality : undefined}
            onNext={onNext}
            onToggleFullscreen={onToggleFullscreen}
            onToggleMute={handleToggleMute}
          />
        </>
      ) : null}
    </View>
  )
}

interface ControlsBarProps {
  isTV: boolean
  isPlaying: boolean
  isMuted: boolean
  isFullscreen: boolean
  qualityLabel?: string
  onTogglePlay: () => void
  onRewind10: () => void
  onForward10: () => void
  onCycleQuality?: () => void
  onNext?: () => void
  onToggleFullscreen: () => void
  onToggleMute: () => void
  onControlFocus?: () => void
}

function PlayerControlsBar({
  isTV,
  isPlaying,
  isMuted,
  isFullscreen,
  qualityLabel,
  onTogglePlay,
  onRewind10,
  onForward10,
  onCycleQuality,
  onNext,
  onToggleFullscreen,
  onToggleMute,
  onControlFocus,
}: ControlsBarProps) {
  const playBtnRef = useRef<View | null>(null)

  useEffect(() => {
    if (!isTV || !isFullscreen) return
    const id = requestAnimationFrame(() => focusNativeNode(playBtnRef.current))
    return () => cancelAnimationFrame(id)
  }, [isTV, isFullscreen])

  return (
    <View style={[styles.controlsBar, isTV && styles.tvControlsBar, isFullscreen && styles.controlsBarOverlay]}>
      <View style={styles.controlsRow}>
        <TvFocusable
          ref={playBtnRef}
          style={[styles.btn, isPlaying ? styles.btnPause : styles.btnPlay, isTV && styles.tvBtn]}
          focusColor={TV_THEME.gold}
          onPress={onTogglePlay}
          onFocus={onControlFocus}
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
          onFocus={onControlFocus}
        >
          <Text style={styles.btnSecondaryText}>◀◀ -10s</Text>
        </TvFocusable>

        <TvFocusable
          style={[styles.btnSecondary, isTV && styles.tvBtn]}
          focusColor={TV_THEME.focusAccent}
          onPress={onForward10}
          onFocus={onControlFocus}
        >
          <Text style={styles.btnSecondaryText}>+10s ▶▶</Text>
        </TvFocusable>

        {onCycleQuality && qualityLabel ? (
          <TvFocusable
            style={[styles.btnSecondary, isTV && styles.tvBtn]}
            focusColor={TV_THEME.focusAccent}
            onPress={onCycleQuality}
            onFocus={onControlFocus}
          >
            <Text style={styles.btnSecondaryText}>🎞 {qualityLabel}</Text>
          </TvFocusable>
        ) : null}

        {onNext ? (
          <TvFocusable
            style={[styles.btnNext, isTV && styles.tvBtn]}
            focusColor={TV_THEME.gold}
            onPress={onNext}
            onFocus={onControlFocus}
          >
            <Text style={styles.btnNextText}>Suivant ⏭️</Text>
          </TvFocusable>
        ) : null}

        <TvFocusable
          style={[styles.btnSecondary, isTV && styles.tvBtn]}
          focusColor={TV_THEME.focusAccent}
          onPress={onToggleFullscreen}
          onFocus={onControlFocus}
        >
          <Text style={styles.btnSecondaryText}>
            {isFullscreen ? '🗗 Réduire' : '⛶ Plein écran'}
          </Text>
        </TvFocusable>

        <TvFocusable
          style={[styles.btnIconOnly, isTV && styles.tvBtn]}
          focusColor={TV_THEME.focusAccent}
          onPress={onToggleMute}
          onFocus={onControlFocus}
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
  onUnavailable,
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
          title={title}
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
          onUnavailable={onUnavailable}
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
  onUnavailable?: (kind: string) => void
  onWatched?: (durationSec: number, completed: boolean) => void
  autoMarkCompleteAfterSec: number
}

const YOUTUBE_QUALITY_PRESETS = [
  { label: 'Auto (Max)', ytLevel: 'default' },
  { label: '2160p (4K)', ytLevel: 'hd2160' },
  { label: '1080p', ytLevel: 'hd1080' },
  { label: '720p', ytLevel: 'hd720' },
  { label: '480p', ytLevel: 'large' },
] as const

interface WebViewHandle {
  injectJavaScript: (script: string) => void
  stopLoading: () => void
}

/**
 * Hardened WebView embed player for YouTube/Vimeo/Dailymotion.
 * Disables WebView viewport zoom/scaling, injects `object-fit: contain`,
 * forces immediate autoplay, prevents D-pad trapping on TV, and recovers cleanly.
 */
function HardenedWebViewPlayer({
  embedUrl,
  title,
  isTV,
  isFullscreen,
  onToggleFullscreen,
  onNext,
  onUnavailable,
  onWatched,
  autoMarkCompleteAfterSec,
}: HardenedWebViewProps) {
  const webViewRef = useRef<WebViewHandle | null>(null)
  const isMountedRef = useRef(true)
  const startTimeRef = useRef(Date.now())
  const firedRef = useRef(false)
  const completedRef = useRef(false)

  const [isPlaying, setIsPlaying] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [embedError, setEmbedError] = useState<EmbedErrorInfo | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [isReady, setIsReady] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [qualityIdx, setQualityIdx] = useState(0)

  const {
    showControls,
    hudMessage,
    showBootHint,
    remoteCenterRef,
    revealControls,
    hideControls,
    scheduleAutoHide,
    showHud,
  } = useFullscreenOverlayControls(isFullscreen, isPlaying, isTV)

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
    }, 120)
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
    setIsPlaying(false)
    setCurrentTime(0)
    setDuration(0)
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

  const injectSafe = useCallback((code: string) => {
    try {
      webViewRef.current?.injectJavaScript(code)
    } catch {
      // Ignore if WebView unmounted or crashed
    }
  }, [])

  // Re-notify inner HTML5/YouTube player when switching fullscreen/inline layout
  useEffect(() => {
    if (!isReady || errorMessage) return
    const id = setTimeout(() => {
      injectSafe(`
        (function(){
          try { window.dispatchEvent(new Event('resize')); } catch (e) {}
          var v = document.querySelector('video');
          if (v) {
            v.style.setProperty('width', '100%', 'important');
            v.style.setProperty('height', '100%', 'important');
            v.style.setProperty('left', '0', 'important');
            v.style.setProperty('top', '0', 'important');
            v.style.setProperty('object-fit', 'contain', 'important');
            v.style.setProperty('transform', 'none', 'important');
          }
        })();
        true;
      `)
    }, 80)
    return () => clearTimeout(id)
  }, [isFullscreen, isReady, errorMessage, injectSafe])

  const togglePlay = () => {
    const next = !isPlaying
    setIsPlaying(next)
    showHud(next ? '▶ Lecture' : '⏸ Pause')
    scheduleAutoHide()
    const code = next
      ? `(function(){ if (window.__nourplayTriggerPlay) { window.__nourplayTriggerPlay(); } else { var v = document.querySelector('video'); if (v) v.play().catch(function(){}); else window.postMessage('{"event":"command","func":"playVideo"}', '*'); } })(); true;`
      : `(function(){ var v = document.querySelector('video'); if (v) v.pause(); else window.postMessage('{"event":"command","func":"pauseVideo"}', '*'); })(); true;`
    injectSafe(code)
  }

  const seekBy = (deltaSec: number) => {
    showHud(deltaSec < 0 ? `◀◀ ${deltaSec}s` : `+${deltaSec}s ▶▶`)
    scheduleAutoHide()
    injectSafe(`
      (function(){
        var v = document.querySelector('video');
        if (v) {
          var next = Math.max(0, (v.currentTime || 0) + ${deltaSec});
          v.currentTime = Number.isFinite(v.duration) ? Math.min(v.duration, next) : next;
        }
      })();
      true;
    `)
  }

  const toggleMute = () => {
    const next = !isMuted
    setIsMuted(next)
    showHud(next ? '🔇 Son coupé' : '🔊 Son activé')
    scheduleAutoHide()
    injectSafe(`
      (function(){
        var v = document.querySelector('video');
        if (v) v.muted = ${next};
        window.postMessage('{"event":"command","func":"${next ? 'mute' : 'unMute'}"}', '*');
      })();
      true;
    `)
  }

  const cycleQuality = () => {
    const nextIdx = (qualityIdx + 1) % YOUTUBE_QUALITY_PRESETS.length
    setQualityIdx(nextIdx)
    const preset = YOUTUBE_QUALITY_PRESETS[nextIdx]
    showHud(`🎞 Qualité : ${preset.label}`)
    scheduleAutoHide()
    injectSafe(`
      (function(){
        try {
          var mp = document.getElementById('movie_player');
          if (mp && typeof mp.setPlaybackQualityRange === 'function') {
            mp.setPlaybackQualityRange('${preset.ytLevel}', '${preset.ytLevel}');
          } else if (mp && typeof mp.setPlaybackQuality === 'function') {
            mp.setPlaybackQuality('${preset.ytLevel}');
          }
          window.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: ['${preset.ytLevel}'] }), '*');
        } catch (e) {}
      })();
      true;
    `)
  }

  const handleLoadEnd = () => {
    if (!isMountedRef.current) return
    setIsLoading(false)
    injectSafe(WEBVIEW_VIEWPORT_CSS_JS)
    injectSafe(WEBVIEW_BRIDGE_JS)
    injectSafe(`(function(){ if (window.__nourplayTriggerPlay) window.__nourplayTriggerPlay(); })(); true;`)
    if (isTV && isFullscreen && !showControls) {
      requestAnimationFrame(() => focusNativeNode(remoteCenterRef.current))
    }
  }

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    if (!isMountedRef.current) return
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type?: string
        playing?: boolean
        muted?: boolean
        currentTime?: number
        duration?: number
        reason?: string
      }
      if (msg.type === 'state') {
        if (typeof msg.playing === 'boolean') setIsPlaying(msg.playing)
        if (typeof msg.muted === 'boolean') setIsMuted(msg.muted)
        if (typeof msg.currentTime === 'number' && Number.isFinite(msg.currentTime)) {
          setCurrentTime(msg.currentTime)
        }
        if (typeof msg.duration === 'number' && Number.isFinite(msg.duration) && msg.duration > 0) {
          setDuration(msg.duration)
        }
      } else if (msg.type === 'embed-error') {
        setIsLoading(false)
        setEmbedError(classifyEmbedError(msg.reason))
      } else if (msg.type === 'ended') {
        completedRef.current = true
        fireWatched(true)
        onNext?.()
      }
    } catch {
      // Ignore unrelated embed messages
    }
  }

  // Permanently unavailable embed (owner-disabled, removed, restricted): report once, then
  // move to the parent's next playable video. No workaround is attempted.
  useEffect(() => {
    if (!embedError?.permanent) return
    onUnavailable?.(embedError.kind)
    if (!onNext) return
    const t = setTimeout(() => {
      if (isMountedRef.current) onNext()
    }, 3000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedError])

  const handleRetry = () => {
    setErrorMessage(null)
    setEmbedError(null)
    setIsLoading(true)
    setReloadNonce((n) => n + 1)
  }

  const handleError = (e: WebViewErrorEvent) => {
    if (!isMountedRef.current) return
    setIsLoading(false)
    setErrorMessage(e.nativeEvent?.description || 'Erreur de chargement du lecteur vidéo.')
  }

  const handleHttpError = (e: WebViewHttpErrorEvent) => {
    if (!isMountedRef.current) return
    if (e.nativeEvent?.statusCode >= 400) {
      setIsLoading(false)
      setErrorMessage(`Vidéo temporairement indisponible (HTTP ${e.nativeEvent.statusCode}).`)
    }
  }

  const handleRenderProcessGone = (e: WebViewRenderProcessGoneEvent) => {
    if (!isMountedRef.current) return
    setIsLoading(false)
    const crashed = e.nativeEvent?.didCrash
    setErrorMessage(
      crashed
        ? 'Le moteur vidéo a rencontré une erreur mémoire sur la TV. Appuyez sur Réessayer.'
        : 'Le lecteur vidéo a été interrompu par le système. Appuyez sur Réessayer.',
    )
  }

  const qualityLabel = YOUTUBE_QUALITY_PRESETS[qualityIdx].label
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  return (
    <View style={[styles.container, isTV && styles.containerTV, isFullscreen && styles.containerFullscreen]}>
      <View style={[styles.wrapper, isFullscreen && styles.wrapperFullscreen]}>
        {!errorMessage && !embedError && isReady ? (
          <View style={styles.mediaSurface} pointerEvents={isTV ? 'none' : 'auto'}>
            <WebView
              key={`${safeUrl}:${reloadNonce}`}
              ref={webViewRef as never}
              source={{
                uri: safeUrl,
                headers: isYouTube ? { Referer: `${APP_ORIGIN}/` } : undefined,
              }}
              style={styles.webview}
              androidLayerType="none"
              allowsFullscreenVideo={false}
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              setSupportMultipleWindows={false}
              scalesPageToFit={false}
              setBuiltInZoomControls={false}
              setDisplayZoomControls={false}
              textZoom={100}
              scrollEnabled={false}
              bounces={false}
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              overScrollMode="never"
              javaScriptEnabled
              domStorageEnabled
              thirdPartyCookiesEnabled
              injectedJavaScriptBeforeContentLoaded={WEBVIEW_VIEWPORT_CSS_JS}
              injectedJavaScript={WEBVIEW_BRIDGE_JS}
              originWhitelist={['https://*', 'http://*']}
              onShouldStartLoadWithRequest={isAllowedEmbedNavigation}
              onLoadStart={() => setIsLoading(true)}
              onLoadEnd={handleLoadEnd}
              onMessage={handleWebViewMessage}
              onError={handleError}
              onHttpError={handleHttpError}
              onRenderProcessGone={handleRenderProcessGone}
              onOpenWindow={() => {}}
            />
          </View>
        ) : null}

        {isFullscreen && !showControls && !errorMessage ? (
          <TvFullscreenRemoteOverlay
            isTV={isTV}
            onTogglePlay={togglePlay}
            onRewind10={() => seekBy(-10)}
            onForward10={() => seekBy(10)}
            onRevealControls={revealControls}
            centerRef={remoteCenterRef}
          />
        ) : null}

        {isFullscreen && (hudMessage || showBootHint) && !showControls && !errorMessage ? (
          <View style={styles.hudContainer} pointerEvents="none">
            {hudMessage ? (
              <View style={styles.hudPill}>
                <Text style={styles.hudText}>{hudMessage}</Text>
              </View>
            ) : (
              <View style={styles.bootHintBar}>
                <Text style={styles.bootHintTitle} numberOfLines={1}>{title}</Text>
                <Text style={styles.bootHintKeys}>
                  OK : Lecture/Pause · ◀ ▶ : ±10s · ▼ : Commandes · Retour : Réduire
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {isFullscreen && showControls && !errorMessage ? (
          <View style={styles.fullscreenControlsOverlay}>
            <Pressable
              style={styles.fullscreenBackdropTap}
              onPress={hideControls}
            />
            <View style={styles.fullscreenTopGradient} pointerEvents="none">
              <Text style={styles.fullscreenTitle} numberOfLines={1}>{title}</Text>
              {isYouTube ? <Text style={styles.fullscreenQualityPill}>🎞 {qualityLabel}</Text> : null}
            </View>
            <View style={styles.fullscreenBottomPanel}>
              {duration > 0 ? (
                <View style={styles.progressContainerOverlay}>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
                  </View>
                  <Text style={styles.timeLabel}>
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </Text>
                </View>
              ) : null}
              <PlayerControlsBar
                isTV={isTV}
                isPlaying={isPlaying}
                isMuted={isMuted}
                isFullscreen={isFullscreen}
                qualityLabel={isYouTube ? qualityLabel : undefined}
                onTogglePlay={togglePlay}
                onRewind10={() => seekBy(-10)}
                onForward10={() => seekBy(10)}
                onCycleQuality={isYouTube ? cycleQuality : undefined}
                onNext={onNext}
                onToggleFullscreen={onToggleFullscreen}
                onToggleMute={toggleMute}
                onControlFocus={scheduleAutoHide}
              />
            </View>
          </View>
        ) : null}

        {isLoading && !errorMessage ? (
          <View style={styles.overlayState} pointerEvents="none">
            <ActivityIndicator size="large" color="#38bdf8" />
            <Text style={styles.overlayText}>Chargement de la vidéo…</Text>
          </View>
        ) : null}

        {embedError ? (
          <View style={styles.overlayState} accessibilityRole="alert">
            <Text style={styles.errorIcon}>🚫</Text>
            <Text style={styles.errorTitle}>Vidéo non disponible</Text>
            <Text style={styles.errorDesc}>{embedError.message}</Text>
            {embedError.permanent && onNext ? (
              <>
                <Text style={styles.errorDesc}>Passage à la vidéo suivante…</Text>
                <TvFocusable
                  style={[styles.retryBtn, isTV && styles.tvBtn]}
                  focusColor={TV_THEME.gold}
                  onPress={onNext}
                  hasTVPreferredFocus
                >
                  <Text style={styles.retryBtnText}>Vidéo suivante ▶</Text>
                </TvFocusable>
              </>
            ) : null}
            {!embedError.permanent ? (
              <TvFocusable
                style={[styles.retryBtn, isTV && styles.tvBtn]}
                focusColor={TV_THEME.gold}
                onPress={handleRetry}
                hasTVPreferredFocus
              >
                <Text style={styles.retryBtnText}>↻ Réessayer</Text>
              </TvFocusable>
            ) : null}
          </View>
        ) : null}

        {errorMessage && !embedError ? (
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

      {!isFullscreen ? (
        <>
          {duration > 0 ? (
            <View style={styles.progressContainer}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
              </View>
              <Text style={styles.timeLabel}>
                {formatTime(currentTime)} / {formatTime(duration)}
              </Text>
            </View>
          ) : null}

          <PlayerControlsBar
            isTV={isTV}
            isPlaying={isPlaying}
            isMuted={isMuted}
            isFullscreen={isFullscreen}
            qualityLabel={isYouTube ? qualityLabel : undefined}
            onTogglePlay={togglePlay}
            onRewind10={() => seekBy(-10)}
            onForward10={() => seekBy(10)}
            onCycleQuality={isYouTube ? cycleQuality : undefined}
            onNext={onNext}
            onToggleFullscreen={onToggleFullscreen}
            onToggleMute={toggleMute}
          />
        </>
      ) : null}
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
    overflow: 'hidden',
  },
  containerFullscreen: {
    borderRadius: 0,
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  wrapper: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000000',
    position: 'relative',
    overflow: 'hidden',
  },
  wrapperFullscreen: {
    flex: 1,
    width: '100%',
    height: '100%',
    aspectRatio: undefined,
  },
  mediaSurface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  webview: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  remoteOverlayRoot: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
  },
  remoteCenterCatcher: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'transparent',
  },
  touchFullscreenTapLayer: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    backgroundColor: 'transparent',
  },
  remoteSentinel: {
    position: 'absolute',
    opacity: 0.01,
    backgroundColor: 'transparent',
  },
  sentinelLeft: {
    left: 0,
    top: '20%',
    bottom: '20%',
    width: 4,
  },
  sentinelRight: {
    right: 0,
    top: '20%',
    bottom: '20%',
    width: 4,
  },
  sentinelTop: {
    top: 0,
    left: '20%',
    right: '20%',
    height: 4,
  },
  sentinelBottom: {
    bottom: 0,
    left: '20%',
    right: '20%',
    height: 4,
  },
  hudContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 34,
    paddingHorizontal: 32,
  },
  hudPill: {
    backgroundColor: 'rgba(9, 13, 22, 0.88)',
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.5)',
    borderRadius: 14,
    paddingHorizontal: 22,
    paddingVertical: 11,
  },
  hudText: {
    color: '#f8fafc',
    fontSize: 18,
    fontWeight: '900',
  },
  bootHintBar: {
    backgroundColor: 'rgba(9, 13, 22, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 14,
    paddingHorizontal: 20,
    paddingVertical: 10,
    alignItems: 'center',
    maxWidth: '90%',
    gap: 3,
  },
  bootHintTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
  },
  bootHintKeys: {
    color: '#93c5fd',
    fontSize: 13,
    fontWeight: '700',
  },
  fullscreenControlsOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 25,
    justifyContent: 'space-between',
  },
  fullscreenBackdropTap: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'transparent',
  },
  fullscreenTopGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingHorizontal: 28,
    paddingTop: 22,
    paddingBottom: 14,
    backgroundColor: 'rgba(9, 13, 22, 0.72)',
  },
  fullscreenTitle: {
    flex: 1,
    color: '#ffffff',
    fontSize: 19,
    fontWeight: '900',
  },
  fullscreenQualityPill: {
    color: '#bae6fd',
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  fullscreenBottomPanel: {
    backgroundColor: 'rgba(9, 13, 22, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
    paddingBottom: 14,
  },
  overlayState: {
    ...StyleSheet.absoluteFill,
    zIndex: 30,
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
  progressContainerOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 2,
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
    color: '#cbd5e1',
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
  controlsBarOverlay: {
    backgroundColor: 'transparent',
    borderTopWidth: 0,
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
