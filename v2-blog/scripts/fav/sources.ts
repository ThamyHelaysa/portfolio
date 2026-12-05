import { runTool } from "./ffmpeg.ts";

const ITUNES_SEARCH = "https://itunes.apple.com/search";
const OPENLIBRARY_SEARCH = "https://openlibrary.org/search.json";
const OPENLIBRARY_COVERS = "https://covers.openlibrary.org/b";
const IGDB_TOKEN = "https://id.twitch.tv/oauth2/token";
const IGDB_GAMES = "https://api.igdb.com/v4/games";
const IGDB_IMAGES = "https://images.igdb.com/igdb/image/upload";
const CANDIDATE_LIMIT = 8;
/** The issue's `ytsearch5:`; each result costs yt-dlp a page parse. */
const YT_SEARCH_LIMIT = 5;

export interface SourceCandidate {
  /** Occupant title the pick prefills. */
  title: string;
  /** Occupant details the pick prefills. */
  details: string;
  /** One-line summary shown in the picker. */
  label: string;
  /** Cover artwork to download, when the source offers one. */
  imageUrl?: string;
  /** Audio excerpt to download, when the source offers one. */
  audioUrl?: string;
  /** Video to cut a Preview clip from, when the source offers one. */
  videoUrl?: string;
  /** The media URLs are pages yt-dlp downloads from, not media files. */
  ytDlp?: boolean;
  /** Full platform names, when the source knows them (the Game log reuses them). */
  platforms?: string[];
}

/**
 * Reads a JSON endpoint, failing with the source name on a bad status.
 */
async function fetchSourceJson(
  sourceName: string,
  url: URL,
  init?: RequestInit,
): Promise<unknown> {
  const response = await fetch(url, { redirect: "follow", ...init });
  if (!response.ok) {
    throw new Error(
      `${sourceName} search failed: ${response.status} ${response.statusText}`,
    );
  }
  return response.json();
}

/**
 * Trades iTunes' 100px thumbnail for the largest size its CDN serves.
 *
 * The size lives in the URL path rather than a query parameter and Apple does
 * not document it, so an unrecognised shape keeps the thumbnail instead of
 * guessing.
 */
function upscaleItunesArtwork(artworkUrl: string): string {
  return artworkUrl.replace(/\/\d+x\d+bb\.jpg$/, "/600x600bb.jpg");
}

/**
 * Renders a track duration as m:ss for the picker.
 */
function formatTrackTime(milliseconds: unknown): string {
  if (typeof milliseconds !== "number" || !Number.isFinite(milliseconds)) {
    return "?:??";
  }
  // Floor, not round: players show a 3:41.9 track as 3:41, and the label
  // exists so the author recognises the track they already know.
  const totalSeconds = Math.floor(milliseconds / 1000);
  const seconds = totalSeconds % 60;
  return `${Math.floor(totalSeconds / 60)}:${String(seconds).padStart(2, "0")}`;
}

interface ItunesTrack {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
  artworkUrl100?: string;
}

/**
 * Searches iTunes for tracks that can fill the album slot.
 *
 * Songs rather than albums: one request then yields the artwork and the
 * excerpt together, and the slot stores a track title beside its artist.
 */
export async function searchItunesTracks(
  query: string,
): Promise<SourceCandidate[]> {
  const url = new URL(ITUNES_SEARCH);
  url.searchParams.set("term", query);
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", String(CANDIDATE_LIMIT));

  const payload = (await fetchSourceJson("iTunes", url)) as {
    results?: ItunesTrack[];
  };
  return (payload.results ?? [])
    .filter((track) => track.trackName && track.previewUrl)
    .map((track) => ({
      title: track.trackName as string,
      details: track.artistName ?? "",
      label: [
        `${track.trackName} — ${track.artistName ?? "unknown artist"}`,
        track.collectionName,
        formatTrackTime(track.trackTimeMillis),
      ]
        .filter(Boolean)
        .join(" · "),
      audioUrl: track.previewUrl,
      imageUrl: track.artworkUrl100
        ? upscaleItunesArtwork(track.artworkUrl100)
        : undefined,
    }));
}

interface OpenLibraryDoc {
  title?: string;
  author_name?: string[];
  cover_i?: number;
  first_publish_year?: number;
}

/**
 * Builds the OpenLibrary cover URL for an ISBN.
 */
export function openLibraryIsbnCover(isbn: string): string {
  return `${OPENLIBRARY_COVERS}/isbn/${isbn}-L.jpg`;
}

/**
 * Recognises a bare ISBN-10 or ISBN-13, ignoring separators.
 */
export function normalizeIsbn(query: string): string | null {
  const digits = query.replace(/[\s-]/g, "");
  return /^(?:\d{9}[\dX]|\d{13})$/i.test(digits) ? digits : null;
}

/**
 * Searches OpenLibrary for books whose cover can fill the books slot.
 *
 * A query that is just an ISBN skips the search and addresses the cover
 * directly, which is the only lookup that works for an edition the title
 * search ranks poorly.
 */
export async function searchOpenLibraryBooks(
  query: string,
): Promise<SourceCandidate[]> {
  const isbn = normalizeIsbn(query);
  if (isbn) {
    return [{
      title: "",
      details: "",
      label: `ISBN ${isbn} — cover lookup`,
      imageUrl: openLibraryIsbnCover(isbn),
    }];
  }

  const url = new URL(OPENLIBRARY_SEARCH);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(CANDIDATE_LIMIT));
  url.searchParams.set(
    "fields",
    "title,author_name,cover_i,first_publish_year",
  );

  const payload = (await fetchSourceJson("OpenLibrary", url)) as {
    docs?: OpenLibraryDoc[];
  };
  return (payload.docs ?? [])
    .filter((doc) => doc.title && doc.cover_i)
    .map((doc) => ({
      title: doc.title as string,
      details: doc.author_name?.[0] ?? "",
      label: [
        `${doc.title} — ${doc.author_name?.[0] ?? "unknown author"}`,
        doc.first_publish_year,
      ]
        .filter(Boolean)
        .join(" · "),
      imageUrl: `${OPENLIBRARY_COVERS}/id/${doc.cover_i}-L.jpg`,
    }));
}

interface IgdbGame {
  name?: string;
  first_release_date?: number;
  platforms?: { name?: string; abbreviation?: string }[];
  cover?: { image_id?: string };
}

/**
 * Reads the Twitch app credentials IGDB requires, explaining where to get
 * them when absent, since they are the one setup step the other sources lack.
 */
function igdbCredentials(env: NodeJS.ProcessEnv): {
  clientId: string;
  clientSecret: string;
} {
  const clientId = env.IGDB_CLIENT_ID?.trim();
  const clientSecret = env.IGDB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      "IGDB search needs IGDB_CLIENT_ID and IGDB_CLIENT_SECRET in v2-blog/.env " +
        "(names in .env.example). Create a Twitch app at " +
        "https://dev.twitch.tv/console (the account needs 2FA), then copy its " +
        "Client ID and a new secret.",
    );
  }
  return { clientId, clientSecret };
}

/**
 * Trades the Twitch app credentials for an app access token.
 *
 * A run searches only a handful of times, so a fresh token per search costs
 * less than keeping one around.
 */
async function requestIgdbToken(
  clientId: string,
  clientSecret: string,
): Promise<string> {
  const response = await fetch(IGDB_TOKEN, {
    method: "POST",
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "client_credentials",
    }),
  });
  const payload = response.ok
    ? ((await response.json()) as { access_token?: unknown })
    : {};
  if (typeof payload.access_token !== "string") {
    throw new Error(
      `IGDB sign-in failed: ${response.status} ${response.statusText}. ` +
        "Check IGDB_CLIENT_ID and IGDB_CLIENT_SECRET in .env.",
    );
  }
  return payload.access_token;
}

/**
 * Searches IGDB for games whose cover can fill the game slot.
 *
 * The pick prefills only the title: a game's details are the author's own
 * blurb, so the CLI still asks for them.
 */
export async function searchIgdbGames(
  query: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<SourceCandidate[]> {
  const { clientId, clientSecret } = igdbCredentials(env);
  const token = await requestIgdbToken(clientId, clientSecret);
  // Keep the term from closing the quoted string in the query body.
  const term = query.replace(/["\\]/g, "");

  const games = (await fetchSourceJson("IGDB", new URL(IGDB_GAMES), {
    method: "POST",
    headers: { "Client-ID": clientId, Authorization: `Bearer ${token}` },
    body:
      `search "${term}"; ` +
      "fields name,first_release_date,platforms.name,platforms.abbreviation,cover.image_id; " +
      `limit ${CANDIDATE_LIMIT};`,
  })) as IgdbGame[];

  return games
    .filter((game) => game.name && game.cover?.image_id)
    .map((game) => {
      const platforms = game.platforms ?? [];
      const year = game.first_release_date
        ? new Date(game.first_release_date * 1000).getUTCFullYear()
        : undefined;
      return {
        title: game.name as string,
        details: "",
        // Platforms and year tell ports and fan remakes apart from the main game.
        label: [
          game.name,
          platforms.map((p) => p.abbreviation ?? p.name).filter(Boolean).join(", "),
          year,
        ]
          .filter(Boolean)
          .join(" · "),
        imageUrl: `${IGDB_IMAGES}/t_original/${game.cover?.image_id}.jpg`,
        platforms: platforms.flatMap((p) => (p.name ? [p.name] : [])),
      };
    });
}

/**
 * Builds the pick for a page yt-dlp can download, as audio or video.
 *
 * Occupant text stays blank so the CLI asks for it: a video's title names
 * the upload ("… (Official Video)", "Part 1 of 2"), not the album or game.
 */
export function ytDlpPageCandidate(url: string, label = url): SourceCandidate {
  return { title: "", details: "", label, audioUrl: url, videoUrl: url, ytDlp: true };
}

interface YtDlpEntry {
  title?: string;
  channel?: string;
  uploader?: string;
  duration?: number;
  url?: string;
}

/**
 * Searches YouTube through yt-dlp for audio or gameplay to cut from.
 *
 * `--flat-playlist` reads only the results page, so the search downloads no
 * media and stays a pure lookup like the other adapters.
 */
export async function searchYouTube(query: string): Promise<SourceCandidate[]> {
  const stdout = await runTool("yt-dlp", [
    "--flat-playlist",
    "-J",
    "--",
    `ytsearch${YT_SEARCH_LIMIT}:${query}`,
  ]);
  const payload = JSON.parse(stdout) as { entries?: YtDlpEntry[] };
  return (payload.entries ?? [])
    .filter((entry) => entry.title && entry.url)
    .map((entry) =>
      ytDlpPageCandidate(
        entry.url as string,
        [
          `${entry.title} — ${entry.channel ?? entry.uploader ?? "unknown channel"}`,
          formatTrackTime(
            typeof entry.duration === "number" ? entry.duration * 1000 : undefined,
          ),
        ].join(" · "),
      ),
    );
}
