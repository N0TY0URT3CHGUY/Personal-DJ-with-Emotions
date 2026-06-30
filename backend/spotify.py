import random
import requests

# Deezer genre IDs for chart lookups
# https://api.deezer.com/chart/{genre_id}/tracks → current top tracks in that genre
GENRE_POP     = 132
GENRE_RAP     = 116
GENRE_ROCK    = 152
GENRE_DANCE   = 113
GENRE_RNB     = 165
GENRE_ELECTRO = 106
GENRE_GLOBAL  = 0    # overall chart

# Emotion → (chart genre IDs, fallback search query)
EMOTION_MAP = {
    "happy":    ([GENRE_POP, GENRE_DANCE],   "top pop hits 2025"),
    "sad":      ([GENRE_RNB, GENRE_POP],     "sad emotional hits 2024 2025"),
    "angry":    ([GENRE_ROCK],               "rock metal hits 2024 2025"),
    "surprise": ([GENRE_DANCE, GENRE_ELECTRO],"euphoric dance hits 2025"),
    "fear":     ([GENRE_ELECTRO, GENRE_DANCE],"dark electronic 2024 2025"),
    "disgust":  ([GENRE_ROCK],               "alternative rock hits 2024 2025"),
    "neutral":  ([GENRE_RAP, GENRE_RNB],     "chill r&b hip hop 2025"),
    "disgusted":([GENRE_ROCK],               "alternative rock hits 2024 2025"),
    "fearful":  ([GENRE_ELECTRO, GENRE_DANCE],"dark electronic 2024 2025"),
}


def _parse_tracks(items: list) -> list[dict]:
    tracks = []
    for item in items:
        preview = item.get("preview")
        if not preview:
            continue
        tracks.append({
            "name": item["title"],
            "artist": item["artist"]["name"],
            "preview_url": preview,
            "album_art": item["album"].get("cover_xl") or item["album"].get("cover_big", ""),
            "spotify_url": item.get("link", ""),
        })
    return tracks


def get_tracks_for_emotion(emotion: str) -> list[dict]:
    genre_ids, fallback_query = EMOTION_MAP.get(emotion.lower(), EMOTION_MAP["neutral"])

    # --- Try genre charts first (these are real current hits) ---
    chart_tracks = []
    for genre_id in genre_ids:
        try:
            resp = requests.get(
                f"https://api.deezer.com/chart/{genre_id}/tracks",
                params={"limit": 50},
                timeout=8,
            )
            if resp.ok:
                items = resp.json().get("data", [])
                chart_tracks.extend(_parse_tracks(items))
        except Exception:
            pass

    if len(chart_tracks) >= 5:
        # Shuffle so the same top-3 don't always play
        random.shuffle(chart_tracks)
        result = chart_tracks[:10]
        print(f"[music] '{emotion}' → chart → {len(result)} tracks")
        return result

    # --- Fallback: search with year-biased query ---
    try:
        resp = requests.get(
            "https://api.deezer.com/search",
            params={"q": fallback_query, "limit": 30},
            timeout=8,
        )
        resp.raise_for_status()
        search_tracks = _parse_tracks(resp.json().get("data", []))[:10]
        print(f"[music] '{emotion}' → search '{fallback_query}' → {len(search_tracks)} tracks")
        return search_tracks
    except Exception as exc:
        print(f"[music] Error: {exc}")
        return []
