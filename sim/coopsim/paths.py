from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = REPO_ROOT / "config"
CONTRACT_SCHEMA = REPO_ROOT / "contract" / "coop-parking.schema.json"
FIXTURE_DIR = REPO_ROOT / "web" / "public" / "fixtures"
