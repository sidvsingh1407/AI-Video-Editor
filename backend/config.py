from typing import Optional
import os


class Settings:
    """Backend configuration including mandatory TTS provider flag."""

    TTS_PROVIDER: str = os.getenv("TTS_PROVIDER", "none")  # "elevenlabs" | "openai" | "google" | "none"
    ELEVENLABS_API_KEY: Optional[str] = os.getenv("ELEVENLABS_API_KEY")


settings = Settings()
TTS_PROVIDER: str = settings.TTS_PROVIDER
ELEVENLABS_API_KEY: Optional[str] = settings.ELEVENLABS_API_KEY
