import React from 'react'
import { Modal, View, Text, StyleSheet, ScrollView, TouchableWithoutFeedback } from 'react-native'
import { TvFocusable } from '../TvFocusable'
import { OptimizedImage } from '../OptimizedImage'
import { TV_THEME } from '../../utils/tv'
import { IconText } from '../IconText'
import { Film, FolderOpen, Play } from 'lucide-react-native'
import type { PlaylistSummary } from '../../api'

interface Props {
  visible: boolean
  playlist: PlaylistSummary | null
  title: string
  description: string
  categoryLabel: string
  categoryEmoji: string
  backdropUri?: string | null
  onPlay: () => void
  onOpenPlaylist?: () => void
  onClose: () => void
}

/**
 * Netflix-style "Plus d'infos" details modal for Android TV,
 * fully navigable via D-pad and dismissible via remote Back.
 */
export function TvInfoModal({
  visible,
  playlist,
  title,
  description,
  categoryLabel,
  categoryEmoji,
  backdropUri,
  onPlay,
  onOpenPlaylist,
  onClose,
}: Props) {
  const previewVideos = playlist?.playlistVideos?.slice(0, 4) ?? []
  const videoCount = playlist?._count?.playlistVideos ?? previewVideos.length

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop} />
      </TouchableWithoutFeedback>

      <View style={styles.centerer} pointerEvents="box-none">
        <View style={styles.card}>
          {/* Banner Visual */}
          <View style={styles.visualWrap}>
            {backdropUri ? (
              <OptimizedImage uri={backdropUri} variant="hero" priority="high" style={StyleSheet.absoluteFill} />
            ) : (
              <View style={[StyleSheet.absoluteFill, styles.visualFallback]}>
                <Text style={{ fontSize: 54 }}>{categoryEmoji}</Text>
              </View>
            )}
            <View style={styles.visualScrim} />
            <View style={styles.visualHeader}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{categoryEmoji} {categoryLabel}</Text>
              </View>
              <IconText icon={Film} gap={5} style={styles.countText}>
                {videoCount} vidéo{videoCount !== 1 ? 's' : ''}
              </IconText>
            </View>
          </View>

          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.description}>{description}</Text>

            {playlist?.languages && playlist.languages.length > 0 ? (
              <View style={styles.metaLine}>
                <Text style={styles.metaLabel}>Langues : </Text>
                <Text style={styles.metaValue}>{playlist.languages.join(', ').toUpperCase()}</Text>
              </View>
            ) : null}

            {previewVideos.length > 0 ? (
              <View style={styles.previewList}>
                <Text style={styles.previewHeading}>Aperçu des épisodes</Text>
                {previewVideos.map((pv, i) => (
                  <View key={pv.video.id} style={styles.previewRow}>
                    <Text style={styles.previewIdx}>{i + 1}.</Text>
                    <Text style={styles.previewTitle} numberOfLines={1}>
                      {pv.video.title}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>

          {/* Actions */}
          <View style={styles.footer}>
            <TvFocusable
              onPress={() => {
                onClose()
                onPlay()
              }}
              hasTVPreferredFocus
              focusColor={TV_THEME.gold}
              focusScale={1.06}
              style={styles.playBtn}
            >
              <IconText icon={Play} fill gap={8} style={styles.playBtnText}>Lire maintenant</IconText>
            </TvFocusable>

            {onOpenPlaylist && playlist ? (
              <TvFocusable
                onPress={() => {
                  onClose()
                  onOpenPlaylist()
                }}
                focusColor={TV_THEME.focusAccent}
                focusScale={1.06}
                style={styles.secondaryBtn}
              >
                <IconText icon={FolderOpen} gap={8} style={styles.secondaryBtnText}>Voir les épisodes</IconText>
              </TvFocusable>
            ) : null}

            <TvFocusable
              onPress={onClose}
              focusColor={TV_THEME.focusBorder}
              focusScale={1.06}
              style={styles.closeBtn}
            >
              <Text style={styles.closeBtnText}>Fermer</Text>
            </TvFocusable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(4, 7, 13, 0.85)',
  },
  centerer: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  card: {
    width: '100%',
    maxWidth: 740,
    maxHeight: '88%',
    backgroundColor: TV_THEME.bgElevated,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: TV_THEME.borderStrong,
  },
  visualWrap: {
    height: 220,
    position: 'relative',
    justifyContent: 'flex-end',
    padding: 24,
    backgroundColor: '#13233d',
  },
  visualFallback: {
    backgroundColor: '#13233d',
    alignItems: 'center',
    justifyContent: 'center',
  },
  visualScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(9, 13, 22, 0.55)',
  },
  visualHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  badge: {
    backgroundColor: 'rgba(56, 189, 248, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.5)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
  },
  badgeText: {
    color: '#bae6fd',
    fontSize: 13,
    fontWeight: '800',
  },
  countText: {
    color: TV_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  body: {
    paddingHorizontal: 26,
    paddingTop: 20,
    paddingBottom: 10,
  },
  title: {
    color: TV_THEME.textPrimary,
    fontSize: 26,
    fontWeight: '900',
    marginBottom: 10,
  },
  description: {
    color: TV_THEME.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 14,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  metaLabel: {
    color: TV_THEME.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  metaValue: {
    color: TV_THEME.accent,
    fontSize: 13,
    fontWeight: '800',
  },
  previewList: {
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: TV_THEME.border,
    gap: 8,
    marginBottom: 12,
  },
  previewHeading: {
    color: TV_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 2,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: TV_THEME.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  previewIdx: {
    color: TV_THEME.accent,
    fontSize: 13,
    fontWeight: '900',
    width: 22,
  },
  previewTitle: {
    flex: 1,
    color: TV_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 20,
    paddingHorizontal: 26,
    borderTopWidth: 1,
    borderTopColor: TV_THEME.border,
    backgroundColor: TV_THEME.bg,
  },
  playBtn: {
    backgroundColor: TV_THEME.gold,
    paddingHorizontal: 22,
    paddingVertical: 13,
    borderRadius: 12,
  },
  playBtnText: {
    color: TV_THEME.primaryText,
    fontSize: 15,
    fontWeight: '900',
  },
  secondaryBtn: {
    backgroundColor: TV_THEME.surface,
    borderWidth: 1,
    borderColor: TV_THEME.borderStrong,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
  },
  secondaryBtnText: {
    color: TV_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
  closeBtn: {
    marginLeft: 'auto',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
  },
  closeBtnText: {
    color: TV_THEME.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
})
