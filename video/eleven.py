"""Small ElevenLabs client for the film narration (standard library only).

The API key is read from the ELEVENLABS_API_KEY environment variable, or on
Windows from the user's environment in the registry, so it never has to be
typed into a command or a file in the repository.
"""

import json
import os
import sys
import urllib.request

API = "https://api.elevenlabs.io"


def api_key() -> str:
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key and sys.platform == "win32":
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as env:
            key, _ = winreg.QueryValueEx(env, "ELEVENLABS_API_KEY")
    if not key:
        raise SystemExit("Set ELEVENLABS_API_KEY first.")
    return key


def request(path: str, body: dict | None = None, accept: str = "application/json") -> bytes:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method="POST" if data else "GET",
        headers={"xi-api-key": api_key(), "Content-Type": "application/json", "Accept": accept},
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise SystemExit(f"ElevenLabs {error.code} on {path.split('?')[0]}: {error.read().decode(errors='replace')[:400]}") from None


def models() -> list:
    return json.loads(request("/v1/models"))


def voices() -> list:
    return json.loads(request("/v2/voices?page_size=100"))["voices"]


def speak(text: str, voice_id: str, model_id: str, out_path: str, language: str | None = None, settings: dict | None = None) -> None:
    body = {"text": text, "model_id": model_id}
    if language:
        body["language_code"] = language
    if settings:
        body["voice_settings"] = settings
    audio = request(f"/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128", body, accept="audio/mpeg")
    with open(out_path, "wb") as f:
        f.write(audio)


if __name__ == "__main__":
    if sys.argv[1:] == ["models"]:
        for m in models():
            langs = [l["language_id"] for l in m.get("languages", [])]
            print(m["model_id"], "| fa" if "fa" in langs else "|", len(langs), "languages")
    elif sys.argv[1:] == ["voices"]:
        for v in voices():
            labels = v.get("labels") or {}
            print(v["voice_id"], v["name"], labels.get("gender"), labels.get("accent"), labels.get("use_case") or labels.get("description"))
