'use client'

import { useRef, useState, useCallback, type ReactNode } from 'react'

interface VirtualizedVideoListProps<T> {
  items: T[]
  itemHeight: number
  containerHeight?: number
  overscan?: number
  getKey: (item: T, index: number) => string
  renderItem: (item: T, index: number) => ReactNode
}

/**
 * Lightweight zero-dependency windowing list for large playlists on Web.
 * Keeps DOM node count O(visible) regardless of playlist size.
 */
export function VirtualizedVideoList<T>({
  items,
  itemHeight,
  containerHeight = 520,
  overscan = 5,
  getKey,
  renderItem,
}: VirtualizedVideoListProps<T>) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)

  const handleScroll = useCallback(() => {
    if (scrollRef.current) {
      setScrollTop(scrollRef.current.scrollTop)
    }
  }, [])

  const totalHeight = items.length * itemHeight
  const effectiveHeight = Math.min(containerHeight, Math.max(totalHeight, itemHeight))
  const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan)
  const visibleCount = Math.ceil(effectiveHeight / itemHeight) + overscan * 2
  const endIndex = Math.min(items.length, startIndex + visibleCount)
  const offsetY = startIndex * itemHeight
  const slice = items.slice(startIndex, endIndex)

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      style={{ height: effectiveHeight, overflowY: 'auto', position: 'relative' }}
      className="divide-y divide-gray-100"
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div style={{ transform: `translateY(${offsetY}px)` }} className="divide-y divide-gray-100">
          {slice.map((item, idx) => {
            const actualIndex = startIndex + idx
            return (
              <div key={getKey(item, actualIndex)} style={{ minHeight: itemHeight }}>
                {renderItem(item, actualIndex)}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
