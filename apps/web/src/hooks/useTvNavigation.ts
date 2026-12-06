'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'

const TV_MODE_EVENT = 'nourplay:tv-mode-change'

export function isTvDevice(): boolean {
  if (typeof window === 'undefined') return false

  try {
    const search = window.location.search.toLowerCase()
    if (search.includes('tv=0') || search.includes('tv=false') || search.includes('mode=web')) {
      localStorage.removeItem('nourplay:tv-mode')
      return false
    }
    if (
      search.includes('tv=1') ||
      search.includes('tv=true') ||
      search.includes('mode=tv') ||
      search.includes('tv=yes') ||
      search === '?tv' ||
      search.includes('&tv') ||
      search.includes('?tv&')
    ) {
      localStorage.setItem('nourplay:tv-mode', '1')
      return true
    }

    if (localStorage.getItem('nourplay:tv-mode') === '1') return true
  } catch {
    // Ignore localStorage security errors
  }

  const ua = navigator.userAgent.toLowerCase()
  return (
    ua.includes('tizen') ||
    ua.includes('smarttv') ||
    ua.includes('web0s') ||
    ua.includes('webos') ||
    ua.includes('netcast') ||
    (ua.includes('android') && (ua.includes('tv') || ua.includes('googletv') || ua.includes('crkey'))) ||
    ua.includes('aft') || // Amazon Fire TV
    ua.includes('appletv') ||
    ua.includes('hbbtv') ||
    ua.includes('viera') ||
    ua.includes('bravia') ||
    ua.includes('opera tv') ||
    ua.includes('kylo')
  )
}

export function setTvModeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    if (enabled) {
      localStorage.setItem('nourplay:tv-mode', '1')
      document.documentElement.classList.add('tv-mode')
    } else {
      localStorage.removeItem('nourplay:tv-mode')
      document.documentElement.classList.remove('tv-mode')
    }
    window.dispatchEvent(new CustomEvent(TV_MODE_EVENT, { detail: { enabled } }))
  } catch {
    // Ignore storage errors
  }
}

export interface SpatialOptions {
  containerRef?: React.RefObject<HTMLElement | null>
  enabled?: boolean
  onBack?: () => void
  onPlayPause?: () => void
  onRewind?: () => void
  onForward?: () => void
  onNext?: () => void
  autoFocusPrimary?: boolean
}

function getFocusableElements(scope?: HTMLElement | null): HTMLElement[] {
  const focusableSelector = [
    'a[href]:not([tabindex="-1"])',
    'button:not([disabled]):not([tabindex="-1"])',
    'input:not([disabled]):not([tabindex="-1"])',
    '[tabindex="0"]',
  ].join(', ')

  const root = scope ?? document
  return Array.from(root.querySelectorAll<HTMLElement>(focusableSelector)).filter((el) => {
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return false
    const style = window.getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
  })
}

/**
 * Hook enabling seamless spatial navigation (D-Pad / télécommande TV),
 * multimedia keys mapping, and 10-foot TV experience for Smart TV browsers.
 */
export function useTvNavigation(options: SpatialOptions = {}) {
  const {
    enabled = true,
    onBack,
    onPlayPause,
    onRewind,
    onForward,
    onNext,
    autoFocusPrimary = true,
  } = options
  const router = useRouter()
  const [isTv, setIsTv] = useState<boolean>(false)
  const [showTvHelper, setShowTvHelper] = useState<boolean>(false)
  const helperTimerRef = useRef<NodeJS.Timeout | null>(null)

  const triggerHelperBriefly = useCallback(() => {
    setShowTvHelper(true)
    if (helperTimerRef.current) clearTimeout(helperTimerRef.current)
    helperTimerRef.current = setTimeout(() => {
      setShowTvHelper(false)
    }, 4500)
  }, [])

  // Sync TV mode class on mount and when toggled
  useEffect(() => {
    const sync = () => {
      const detected = isTvDevice()
      setIsTv(detected)
      if (detected) {
        document.documentElement.classList.add('tv-mode')
        triggerHelperBriefly()
      } else {
        document.documentElement.classList.remove('tv-mode')
      }
    }
    sync()
    window.addEventListener(TV_MODE_EVENT, sync)
    return () => {
      window.removeEventListener(TV_MODE_EVENT, sync)
      if (helperTimerRef.current) clearTimeout(helperTimerRef.current)
    }
  }, [triggerHelperBriefly])

  // Auto-focus primary TV element on page load in TV mode
  useEffect(() => {
    if (!enabled || !autoFocusPrimary || !isTv) return

    const timer = setTimeout(() => {
      const primary = document.querySelector<HTMLElement>('[data-tv-focus="primary"]')
      if (primary && typeof primary.focus === 'function') {
        primary.focus({ preventScroll: true })
      }
    }, 320)

    return () => clearTimeout(timer)
  }, [enabled, autoFocusPrimary, isTv])

  const moveFocus = useCallback((direction: 'up' | 'down' | 'left' | 'right'): boolean => {
    // Scope focus inside open modal dialog if present
    const activeDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')
    const elements = getFocusableElements(activeDialog)

    if (elements.length === 0) return false

    const current = (document.activeElement as HTMLElement) || null
    if (!current || !elements.includes(current)) {
      const primary = elements.find((el) => el.getAttribute('data-tv-focus') === 'primary') || elements[0]
      primary.focus()
      primary.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
      return true
    }

    const curRect = current.getBoundingClientRect()
    const curCenter = { x: curRect.left + curRect.width / 2, y: curRect.top + curRect.height / 2 }
    const currentRow = current.closest('[data-tv-row]')

    const findBest = (candidates: HTMLElement[]): HTMLElement | null => {
      let bestElement: HTMLElement | null = null
      let bestScore = Infinity

      for (const el of candidates) {
        if (el === current) continue
        const rect = el.getBoundingClientRect()
        const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }

        const dx = center.x - curCenter.x
        const dy = center.y - curCenter.y

        let isCandidate = false
        let primaryDist = 0
        let orthogonalDist = 0

        switch (direction) {
          case 'right':
            isCandidate = rect.left >= curRect.left + 4 && Math.abs(dy) < Math.max(curRect.height, rect.height) * 1.4
            primaryDist = dx
            orthogonalDist = Math.abs(dy)
            break
          case 'left':
            isCandidate = rect.right <= curRect.right - 4 && Math.abs(dy) < Math.max(curRect.height, rect.height) * 1.4
            primaryDist = -dx
            orthogonalDist = Math.abs(dy)
            break
          case 'down':
            isCandidate = rect.top >= curRect.top + 8
            primaryDist = dy
            orthogonalDist = Math.abs(dx)
            break
          case 'up':
            isCandidate = rect.bottom <= curRect.bottom - 8
            primaryDist = -dy
            orthogonalDist = Math.abs(dx)
            break
        }

        if (isCandidate && primaryDist > 0) {
          const score = primaryDist + orthogonalDist * 2.1
          if (score < bestScore) {
            bestScore = score
            bestElement = el
          }
        }
      }

      return bestElement
    }

    // Prefer staying within the same horizontal row on Left/Right when inside [data-tv-row]
    let bestElement: HTMLElement | null = null
    if (currentRow && (direction === 'left' || direction === 'right')) {
      const rowElements = elements.filter((el) => el.closest('[data-tv-row]') === currentRow)
      bestElement = findBest(rowElements)
    }

    if (!bestElement) {
      bestElement = findBest(elements)
    }

    if (bestElement) {
      bestElement.focus({ preventScroll: true })
      bestElement.scrollIntoView({
        behavior: 'smooth',
        block: direction === 'up' || direction === 'down' ? 'center' : 'nearest',
        inline: direction === 'left' || direction === 'right' ? 'center' : 'nearest',
      })
      return true
    }

    return false
  }, [])

  useEffect(() => {
    if (!enabled) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyCode = (e as unknown as { keyCode?: number }).keyCode || 0

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && isTv) {
        triggerHelperBriefly()
      }

      // 1. Multimedia Keys
      if (
        e.key === 'MediaPlayPause' ||
        e.key === 'MediaPlay' ||
        e.key === 'MediaPause' ||
        keyCode === 10252 ||
        keyCode === 415 ||
        keyCode === 19
      ) {
        if (onPlayPause) {
          e.preventDefault()
          onPlayPause()
          return
        }
      }

      if (e.key === 'MediaRewind' || keyCode === 412) {
        if (onRewind) {
          e.preventDefault()
          onRewind()
          return
        }
      }

      if (e.key === 'MediaFastForward' || keyCode === 417) {
        if (onForward) {
          e.preventDefault()
          onForward()
          return
        }
      }

      if (e.key === 'MediaTrackNext' || keyCode === 10253) {
        if (onNext) {
          e.preventDefault()
          onNext()
          return
        }
      }

      // 2. Navigation D-Pad
      if (e.key === 'ArrowUp') {
        const moved = moveFocus('up')
        if (moved) e.preventDefault()
      } else if (e.key === 'ArrowDown') {
        const moved = moveFocus('down')
        if (moved) e.preventDefault()
      } else if (e.key === 'ArrowLeft') {
        const moved = moveFocus('left')
        if (moved) e.preventDefault()
      } else if (e.key === 'ArrowRight') {
        const moved = moveFocus('right')
        if (moved) e.preventDefault()
      } else if (keyCode === 23) {
        // Android TV DPAD_CENTER
        const active = document.activeElement as HTMLElement | null
        if (active && typeof active.click === 'function') {
          e.preventDefault()
          active.click()
        }
      } else if (
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'GoBack' ||
        keyCode === 10009 ||
        keyCode === 461
      ) {
        const tag = (document.activeElement?.tagName || '').toLowerCase()
        if (tag !== 'input' && tag !== 'textarea') {
          e.preventDefault()
          // Allow open modals to intercept Back before navigating away
          const modalEvent = new CustomEvent('nourplay:tv-back', { cancelable: true })
          const notCancelled = window.dispatchEvent(modalEvent)
          if (!notCancelled) return

          if (onBack) {
            onBack()
          } else {
            router.back()
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [enabled, isTv, moveFocus, onBack, onPlayPause, onRewind, onForward, onNext, router, triggerHelperBriefly])

  return { isTv, showTvHelper, moveFocus }
}
