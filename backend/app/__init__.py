"""HardLaunch API: FastAPI + PostgreSQL around the tested `hardlaunch` domain rules."""

import sys
from pathlib import Path

# The domain package lives at the repository root, shared with the prototype.
_ROOT = str(Path(__file__).resolve().parents[2])
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)
