"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useAuth } from "../../../../hooks/useAuth";
import { useChildSession } from "../../../../hooks/useChildSession";
import { useTvNavigation } from "../../../../hooks/useTvNavigation";
import {
  api,
  PlaylistSummary,
  VideoFavorite,
  VideoSearchResult,
  VideoSummary,
} from "../../../../lib/api";
import { RemoteImage } from "../../../../components/RemoteImage";
import { AddToPlaylistModal } from "../../../../components/AddToPlaylistModal";
import { getPlaylistTheme } from "../../../../lib/channelTheme";
import {
  PLAYLIST_CATEGORIES,
  unpackPlaylistDescription,
} from "../../../../lib/playlistCategory";

type InProgressItem = {
  positionSec: number;
  video: Pick<VideoSummary, "id" | "title" | "thumbnailUrl" | "durationSec">;
};

type SelectedVideo = Pick<VideoSummary, "id" | "title">;

const MOCK_FALLBACK_CARDS = [
  { id: "alphabet", name: "Apprendre l'Alphabet", color: "#0ea5e9", emoji: "🔤" },
  { id: "contes", name: "Contes & Sagesse", color: "#0284c7", emoji: "🌙" },
  { id: "sciences", name: "Découverte des Sciences", color: "#0369a1", emoji: "🚀" },
  { id: "chansons", name: "Chansons Douces", color: "#075985", emoji: "🎵" },
];

function formatDuration(sec?: number | null): string {
  if (!sec || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  return m > 0 ? `${m} min` : `${sec}s`;
}

export default function ChildPlaylistsPage() {
  const locale = useLocale();
  const { token } = useAuth();
  const { session } = useChildSession();
  const { isTv } = useTvNavigation();

  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [favorites, setFavorites] = useState<VideoFavorite[]>([]);
  const [inProgress, setInProgress] = useState<InProgressItem[]>([]);
  const [recentVideos, setRecentVideos] = useState<VideoSearchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedVideo, setSelectedVideo] = useState<SelectedVideo | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token || !session?.profileId) return;
    let active = true;
    setLoading(true);
    Promise.all([
      api.playlists.list(token),
      api.favorites.list(token, session.profileId),
      api.users
        .getInProgress(token, session.profileId)
        .catch(() => [] as InProgressItem[]),
      api.videos
        .search(token, { page: 1, limit: 20 })
        .then((r) => r.items)
        .catch(() => [] as VideoSearchResult[]),
    ])
      .then(([nextPlaylists, nextFavorites, nextInProgress, nextVideos]) => {
        if (!active) return;
        setPlaylists(nextPlaylists);
        setFavorites(nextFavorites);
        setInProgress(nextInProgress);
        setRecentVideos(nextVideos);
      })
      .catch(() => {
        if (active) {
          setError(
            "Impossible de charger vos chaînes et favoris. Réessayez dans un instant."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, session?.profileId]);

  useEffect(() => {
    if (!infoOpen) return;
    const handleTvBack = (e: Event) => {
      e.preventDefault();
      setInfoOpen(false);
    };
    window.addEventListener("nourplay:tv-back", handleTvBack);
    return () => window.removeEventListener("nourplay:tv-back", handleTvBack);
  }, [infoOpen]);

  const featuredPlaylist = useMemo(() => {
    if (playlists.length === 0) return null;
    return (
      playlists.find((p) => p.playlistVideos && p.playlistVideos.length > 0) ||
      playlists[0]
    );
  }, [playlists]);

  const featuredVideo = featuredPlaylist?.playlistVideos?.[0]?.video;
  const featuredWatchUrl =
    featuredVideo && featuredPlaylist
      ? `/${locale}/child/watch/${featuredVideo.id}?playlist=${featuredPlaylist.id}`
      : featuredPlaylist
      ? `/${locale}/child/playlists/${featuredPlaylist.id}`
      : `/${locale}/child/playlists`;

  const featuredTitle = featuredPlaylist
    ? featuredPlaylist.name
    : "Les Histoires Éducatives";

  const featuredWebTitle = featuredPlaylist
    ? `Sélection du Jour : ${featuredPlaylist.name}`
    : "Sélection du Jour : Les Histoires Éducatives";

  const cleanFeaturedDesc = featuredPlaylist?.description
    ? unpackPlaylistDescription(featuredPlaylist.description, featuredPlaylist.name)
        .cleanDescription
    : "";
  const featuredDesc =
    cleanFeaturedDesc ||
    "Contenu vérifié et validé sans risque pour les enfants. Durée adaptée et sans publicité.";

  const featuredTheme = useMemo(
    () =>
      featuredPlaylist
        ? getPlaylistTheme(featuredPlaylist.name, featuredPlaylist.description)
        : getPlaylistTheme("Les Histoires Éducatives"),
    [featuredPlaylist]
  );

  const categoryRows = useMemo(() => {
    return PLAYLIST_CATEGORIES.map((cat) => {
      const items = playlists.filter(
        (pl) =>
          unpackPlaylistDescription(pl.description, pl.name).category === cat.id
      );
      return { cat, items };
    }).filter((entry) => entry.items.length > 0);
  }, [playlists]);

  if (loading) {
    return (
      <div
        className={`flex h-96 flex-col items-center justify-center gap-4 ${
          isTv ? "bg-[#090d16]" : "bg-white"
        }`}
      >
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#1c90d8] border-t-transparent shadow-lg" />
        <p
          className={`text-base font-bold animate-pulse ${
            isTv ? "text-slate-200" : "text-black"
          }`}
        >
          Chargement de ton univers... 🎈
        </p>
      </div>
    );
  }

  // ── NETFLIX-STYLE SMART TV STREAMING INTERFACE ───────────────────────────
  if (isTv) {
    const featuredBackdrop = featuredVideo?.thumbnailUrl;
    const featuredCount =
      featuredPlaylist?._count?.playlistVideos ??
      featuredPlaylist?.playlistVideos?.length ??
      0;

    return (
      <div className="space-y-10 pb-20 text-slate-50 bg-[#090d16]">
        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-red-500/40 bg-red-950/60 p-4 text-sm font-semibold text-red-200"
          >
            {error}
          </div>
        )}

        {/* 1. Hero Banner (Contenu à la une) */}
        <section
          aria-label="Sélection du Jour"
          className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#0f172a] min-h-[380px] lg:min-h-[440px] flex items-end shadow-2xl"
        >
          {featuredBackdrop ? (
            <RemoteImage
              src={featuredBackdrop}
              alt={featuredTitle}
              fill
              priority
              className="object-cover scale-105"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#0f294a] via-[#13233d] to-[#090d16]" />
          )}

          {/* Cinema gradient scrims */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#090d16] via-[#090d16]/80 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#090d16] via-[#090d16]/35 to-transparent" />

          <div className="relative z-10 max-w-3xl p-8 sm:p-12 lg:p-14 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-md bg-amber-400 px-3 py-1 text-xs font-black uppercase tracking-wider text-slate-950">
                ★ À la une
              </span>
              <span className="rounded-md border border-sky-400/40 bg-sky-500/20 px-3 py-1 text-xs font-extrabold text-sky-200">
                {featuredTheme.emoji} {featuredTheme.channelLabel}
              </span>
              {featuredCount > 0 && (
                <span className="rounded-md bg-white/10 px-3 py-1 text-xs font-bold text-slate-200">
                  {featuredCount} vidéo{featuredCount !== 1 ? "s" : ""}
                </span>
              )}
            </div>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-tight drop-shadow">
              {featuredTitle}
            </h1>

            <p className="text-base sm:text-lg text-slate-200 leading-relaxed max-w-2xl line-clamp-3">
              {featuredDesc}
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2" data-tv-row="hero-actions">
              <Link
                href={featuredWatchUrl}
                data-tv-focus="primary"
                className="inline-flex items-center justify-center gap-3 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-black text-base sm:text-lg px-8 py-3.5 shadow-xl transition-transform"
              >
                <span>▶</span>
                <span>Lire</span>
              </Link>

              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                className="inline-flex items-center justify-center gap-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-extrabold text-base sm:text-lg px-7 py-3.5 backdrop-blur-md transition-transform"
              >
                <span>ⓘ</span>
                <span>Plus d&apos;infos</span>
              </button>
            </div>
          </div>
        </section>

        {/* 2. Reprendre la lecture */}
        {inProgress.length > 0 && (
          <section aria-label="Reprendre la lecture" className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <span>⏯️</span>
              <span>Reprendre la lecture</span>
            </h2>
            <div
              data-tv-row="resume"
              className="flex gap-5 overflow-x-auto no-scrollbar py-3 px-1"
            >
              {inProgress.map((item) => {
                const pct = item.video.durationSec
                  ? Math.min(
                      100,
                      Math.max(
                        5,
                        Math.round(
                          (item.positionSec / item.video.durationSec) * 100
                        )
                      )
                    )
                  : 35;
                return (
                  <Link
                    key={item.video.id}
                    href={`/${locale}/child/watch/${item.video.id}`}
                    className="group shrink-0 w-64 sm:w-72 rounded-2xl bg-[#162033] border border-white/10 overflow-hidden transition-transform"
                  >
                    <div className="relative w-full aspect-video bg-slate-900">
                      {item.video.thumbnailUrl ? (
                        <RemoteImage
                          src={item.video.thumbnailUrl}
                          alt={item.video.title}
                          fill
                          className="object-cover"
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-3xl">
                          🎬
                        </div>
                      )}
                      <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-white/20">
                        <div
                          className="h-full bg-sky-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <div className="p-3.5">
                      <p className="font-extrabold text-sm sm:text-base text-white truncate">
                        {item.video.title}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5 font-semibold">
                        Reprendre à {Math.floor(item.positionSec / 60)}m
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. Nouveautés & Vidéos */}
        {recentVideos.length > 0 && (
          <section aria-label="Nouveautés" className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <span>✨</span>
              <span>Nouveautés &amp; Vidéos</span>
            </h2>
            <div
              data-tv-row="new-videos"
              className="flex gap-5 overflow-x-auto no-scrollbar py-3 px-1"
            >
              {recentVideos.map((v) => (
                <Link
                  key={v.id}
                  href={`/${locale}/child/watch/${v.id}`}
                  className="group shrink-0 w-64 sm:w-72 rounded-2xl bg-[#162033] border border-white/10 overflow-hidden transition-transform"
                >
                  <div className="relative w-full aspect-video bg-slate-900">
                    {v.thumbnailUrl ? (
                      <RemoteImage
                        src={v.thumbnailUrl}
                        alt={v.title}
                        fill
                        className="object-cover"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-3xl">
                        🎥
                      </div>
                    )}
                    {v.durationSec && (
                      <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-2 py-0.5 text-xs font-bold text-white">
                        {formatDuration(v.durationSec)}
                      </span>
                    )}
                  </div>
                  <div className="p-3.5">
                    <p className="font-extrabold text-sm sm:text-base text-white truncate">
                      {v.title}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5 font-semibold">
                      {v.language ? v.language.toUpperCase() : "Vidéo approuvée"}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* 4. Playlists pour Enfants */}
        <section aria-label="Playlists pour Enfants" className="space-y-3">
          <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
            <span>🎬</span>
            <span>Playlists pour Enfants</span>
          </h2>
          <div
            data-tv-row="playlists"
            className="flex gap-5 overflow-x-auto no-scrollbar py-3 px-1"
          >
            {playlists.length > 0
              ? playlists.map((pl, idx) => {
                  const firstThumb = pl.playlistVideos?.[0]?.video?.thumbnailUrl;
                  const theme = getPlaylistTheme(pl.name, pl.description);
                  const cardBg =
                    MOCK_FALLBACK_CARDS[idx % MOCK_FALLBACK_CARDS.length].color;
                  return (
                    <Link
                      key={pl.id}
                      href={`/${locale}/child/playlists/${pl.id}`}
                      className="group shrink-0 w-64 sm:w-72 rounded-2xl bg-[#162033] border border-white/10 overflow-hidden transition-transform"
                    >
                      <div
                        className="relative w-full aspect-video flex items-center justify-center"
                        style={{ backgroundColor: cardBg }}
                      >
                        {firstThumb ? (
                          <RemoteImage
                            src={firstThumb}
                            alt={pl.name}
                            fill
                            className="object-cover"
                          />
                        ) : (
                          <span className="text-4xl">{theme.emoji}</span>
                        )}
                        <span className="absolute top-2 right-2 rounded-md bg-black/80 px-2 py-0.5 text-xs font-bold text-white">
                          {pl._count.playlistVideos} vidéo
                          {pl._count.playlistVideos !== 1 ? "s" : ""}
                        </span>
                      </div>
                      <div className="p-3.5">
                        <p className="font-extrabold text-sm sm:text-base text-white truncate">
                          {pl.name}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5 font-semibold truncate">
                          {theme.emoji} {theme.channelLabel}
                        </p>
                      </div>
                    </Link>
                  );
                })
              : MOCK_FALLBACK_CARDS.map((card) => (
                  <Link
                    key={card.id}
                    href={featuredWatchUrl}
                    className="group shrink-0 w-64 sm:w-72 rounded-2xl bg-[#162033] border border-white/10 overflow-hidden"
                  >
                    <div
                      className="relative w-full aspect-video flex items-center justify-center"
                      style={{ backgroundColor: card.color }}
                    >
                      <span className="text-4xl">{card.emoji}</span>
                    </div>
                    <div className="p-3.5">
                      <p className="font-extrabold text-sm sm:text-base text-white truncate">
                        {card.name}
                      </p>
                    </div>
                  </Link>
                ))}
          </div>
        </section>

        {/* 5. Mes Favoris */}
        {favorites.length > 0 && (
          <section aria-label="Mes Favoris" className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <span>❤️</span>
              <span>Mes Favoris</span>
            </h2>
            <div
              data-tv-row="favorites"
              className="flex gap-5 overflow-x-auto no-scrollbar py-3 px-1"
            >
              {favorites.map((fav) => (
                <Link
                  key={fav.id}
                  href={`/${locale}/child/watch/${fav.video.id}`}
                  className="group shrink-0 w-64 sm:w-72 rounded-2xl bg-[#162033] border border-white/10 overflow-hidden transition-transform"
                >
                  <div className="relative w-full aspect-video bg-slate-900">
                    {fav.video.thumbnailUrl ? (
                      <RemoteImage
                        src={fav.video.thumbnailUrl}
                        alt={fav.video.title}
                        fill
                        className="object-cover"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-3xl">
                        ❤️
                      </div>
                    )}
                  </div>
                  <div className="p-3.5">
                    <p className="font-extrabold text-sm sm:text-base text-white truncate">
                      {fav.video.title}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* 6. Rangées par catégorie */}
        {categoryRows.map(({ cat, items }) => (
          <section key={cat.id} aria-label={cat.label} className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <span>{cat.emoji}</span>
              <span>{cat.label}</span>
            </h2>
            <div
              data-tv-row={`cat-${cat.id}`}
              className="flex gap-5 overflow-x-auto no-scrollbar py-3 px-1"
            >
              {items.map((pl) => {
                const thumb = pl.playlistVideos?.[0]?.video?.thumbnailUrl;
                return (
                  <Link
                    key={pl.id}
                    href={`/${locale}/child/playlists/${pl.id}`}
                    className="group shrink-0 w-64 sm:w-72 rounded-2xl bg-[#162033] border border-white/10 overflow-hidden transition-transform"
                  >
                    <div className="relative w-full aspect-video bg-slate-900 flex items-center justify-center">
                      {thumb ? (
                        <RemoteImage
                          src={thumb}
                          alt={pl.name}
                          fill
                          className="object-cover"
                        />
                      ) : (
                        <span className="text-4xl">{cat.emoji}</span>
                      )}
                      <span className="absolute top-2 right-2 rounded-md bg-black/80 px-2 py-0.5 text-xs font-bold text-white">
                        {pl._count.playlistVideos} vidéo
                        {pl._count.playlistVideos !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="p-3.5">
                      <p className="font-extrabold text-sm sm:text-base text-white truncate">
                        {pl.name}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}

        {/* TV Info Modal ("Plus d'infos") */}
        {infoOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={featuredTitle}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-6"
          >
            <div className="w-full max-w-2xl rounded-3xl bg-[#101726] border border-white/15 overflow-hidden shadow-2xl">
              <div className="relative h-56 bg-[#13233d]">
                {featuredBackdrop ? (
                  <RemoteImage
                    src={featuredBackdrop}
                    alt={featuredTitle}
                    fill
                    className="object-cover"
                  />
                ) : null}
                <div className="absolute inset-0 bg-gradient-to-t from-[#101726] via-[#101726]/40 to-transparent" />
                <div className="absolute bottom-4 left-6 right-6 flex items-center justify-between">
                  <span className="rounded-lg bg-sky-500/25 border border-sky-400/50 px-3 py-1 text-xs font-extrabold text-sky-200">
                    {featuredTheme.emoji} {featuredTheme.channelLabel}
                  </span>
                  <span className="rounded-lg bg-black/60 px-3 py-1 text-xs font-bold text-white">
                    🎬 {featuredCount} vidéo{featuredCount !== 1 ? "s" : ""}
                  </span>
                </div>
              </div>

              <div className="p-6 sm:p-8 space-y-4">
                <h2 className="text-2xl sm:text-3xl font-black text-white">
                  {featuredTitle}
                </h2>
                <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                  {featuredDesc}
                </p>

                {featuredPlaylist?.playlistVideos &&
                  featuredPlaylist.playlistVideos.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      <p className="text-xs font-black uppercase tracking-wider text-slate-400">
                        Aperçu des épisodes
                      </p>
                      <div className="space-y-1.5">
                        {featuredPlaylist.playlistVideos
                          .slice(0, 3)
                          .map((pv, i) => (
                            <div
                              key={pv.video.id}
                              className="flex items-center gap-3 rounded-xl bg-[#162033] px-3 py-2 text-sm text-slate-100"
                            >
                              <span className="font-black text-sky-400">
                                {i + 1}.
                              </span>
                              <span className="truncate font-semibold">
                                {pv.video.title}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                <div className="flex flex-wrap items-center gap-3 pt-4">
                  <Link
                    href={featuredWatchUrl}
                    data-tv-focus="primary"
                    className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 font-black text-slate-950"
                  >
                    <span>▶</span>
                    <span>Lire maintenant</span>
                  </Link>
                  {featuredPlaylist && (
                    <Link
                      href={`/${locale}/child/playlists/${featuredPlaylist.id}`}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#162033] border border-white/20 px-5 py-3 font-bold text-white"
                    >
                      <span>📂</span>
                      <span>Voir les épisodes</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setInfoOpen(false)}
                    className="ml-auto rounded-xl bg-white/10 px-5 py-3 font-bold text-slate-200"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── STANDARD WEB / MOBILE BROWSER DISPLAY ────────────────────────────────
  const displayPlaylists = playlists.length > 0 ? playlists : null;

  return (
    <div className="space-y-10 pb-16 text-black bg-white">
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-50 p-4 text-sm font-semibold text-black shadow-sm"
        >
          {error}
        </div>
      )}

      {/* ── 1. Grand Hero Banner ── */}
      <section
        aria-label="Sélection du Jour"
        className="relative overflow-hidden rounded-2xl bg-[#162d4a] p-8 sm:p-12 lg:p-14 text-white shadow-xl transition-all"
      >
        <div className="relative z-10 max-w-3xl space-y-4">
          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-tight">
            {featuredWebTitle}
          </h1>

          <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-2xl">
            {featuredDesc}
          </p>

          <div className="pt-2">
            <Link
              href={featuredWatchUrl}
              className="inline-flex items-center justify-center gap-2.5 rounded-lg bg-[#fbbf24] hover:bg-[#f59e0b] text-black font-extrabold text-sm sm:text-base px-6 sm:px-8 py-3 shadow-md transition-all active:scale-95 hover:scale-105"
            >
              <span className="text-base sm:text-lg">▶</span>
              <span>Lire la vidéo</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ── 2. Playlists pour Enfants ── */}
      <section aria-label="Playlists pour Enfants" className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xl sm:text-2xl font-bold text-black tracking-tight">
            Playlists pour Enfants
          </h2>
        </div>

        {displayPlaylists ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {displayPlaylists.map((pl, idx) => {
              const firstThumb = pl.playlistVideos?.[0]?.video?.thumbnailUrl;
              const cardBg =
                MOCK_FALLBACK_CARDS[idx % MOCK_FALLBACK_CARDS.length].color;

              return (
                <Link
                  key={pl.id}
                  href={`/${locale}/child/playlists/${pl.id}`}
                  className="group flex flex-col focus:outline-none"
                  tabIndex={0}
                >
                  <div
                    className="relative w-full aspect-video rounded-xl overflow-hidden shadow-md transition-all duration-200 group-hover:scale-105 group-focus:scale-105 group-focus:ring-4 group-focus:ring-[#1c90d8] flex items-center justify-center"
                    style={{ backgroundColor: cardBg }}
                  >
                    {firstThumb ? (
                      <RemoteImage
                        src={firstThumb}
                        alt={pl.name}
                        fill
                        className="object-cover"
                      />
                    ) : null}

                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-10 h-10 flex items-center justify-center text-white text-2xl font-black drop-shadow-md transition-transform group-hover:scale-110">
                        ▶
                      </div>
                    </div>
                  </div>

                  <p className="mt-2.5 font-bold text-sm sm:text-base text-black group-hover:text-[#1c90d8] transition-colors truncate">
                    {pl.name}
                  </p>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {MOCK_FALLBACK_CARDS.map((card) => (
              <div
                key={card.id}
                className="group flex flex-col focus:outline-none cursor-pointer"
                tabIndex={0}
              >
                <div
                  className="relative w-full aspect-video rounded-xl overflow-hidden shadow-md transition-all duration-200 group-hover:scale-105 group-focus:scale-105 group-focus:ring-4 group-focus:ring-[#1c90d8] flex items-center justify-center"
                  style={{ backgroundColor: card.color }}
                >
                  <div className="w-10 h-10 flex items-center justify-center text-white text-2xl font-black drop-shadow-md transition-transform group-hover:scale-110">
                    ▶
                  </div>
                </div>

                <p className="mt-2.5 font-bold text-sm sm:text-base text-black group-hover:text-[#1c90d8] transition-colors truncate">
                  {card.name}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── 3. Reprendre la lecture ── */}
      {inProgress.length > 0 && (
        <section aria-label="Reprendre la lecture" className="space-y-4 pt-4">
          <h2 className="text-xl sm:text-2xl font-bold text-black tracking-tight">
            Reprendre la lecture
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {inProgress.map((item) => (
              <Link
                key={item.video.id}
                href={`/${locale}/child/watch/${item.video.id}`}
                className="group flex flex-col focus:outline-none"
              >
                <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-[#0284c7] shadow-md transition-all duration-200 group-hover:scale-105">
                  {item.video.thumbnailUrl && (
                    <RemoteImage
                      src={item.video.thumbnailUrl}
                      alt={item.video.title}
                      fill
                      className="object-cover"
                    />
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="text-white text-2xl font-bold">▶</span>
                  </div>
                </div>
                <p className="mt-2 font-bold text-sm sm:text-base text-black group-hover:text-[#1c90d8] transition-colors truncate">
                  {item.video.title}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {selectedVideo && token && (
        <AddToPlaylistModal
          videoId={selectedVideo.id}
          videoTitle={selectedVideo.title}
          token={token}
          onClose={() => setSelectedVideo(null)}
        />
      )}
    </div>
  );
}
