"""Where Vercel starts the website. The code is in app.py, auth.py and store.py."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import Handler  # noqa: E402


class handler(Handler):
    pass
