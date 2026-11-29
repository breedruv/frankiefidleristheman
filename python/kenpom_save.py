"""Open kenpom.com in Helium, save the ratings page, and import it (python/import_kenpom.py).

Run by hand when you want fresh KenPom numbers; it is not a scheduled job. A visible Helium window opens; if KenPom
shows a check or you want to sign in, do it in that window. The page is saved once the ratings table appears
(up to --wait seconds) to data/kenpom/kenpom-ratings-<YYYYMMDD-HHMM>.html, then imported into team_ratings.
  python python/kenpom_save.py              # save, then write team_ratings
  python python/kenpom_save.py --dry-run    # save, then only preview the import
"""
import argparse
import os
import subprocess
import sys
from datetime import datetime
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUTPUT_DIR = ROOT / "data" / "kenpom"
URL = "https://kenpom.com/"
HELIUM = Path(os.environ.get("LOCALAPPDATA", "")) / "imput/Helium/Application/chrome.exe"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true", help="Save the page but only preview the import")
    parser.add_argument("--apply", action="store_true", help=argparse.SUPPRESS)  # old flag; importing is now the default
    parser.add_argument("--wait", type=int, default=120, help="Seconds to wait for the ratings table")
    args = parser.parse_args()

    if not HELIUM.exists():
        sys.exit(f"Helium was not found at {HELIUM}")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    output_file = OUTPUT_DIR / f"kenpom-ratings-{datetime.now():%Y%m%d-%H%M}.html"

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False, executable_path=str(HELIUM))
        page = browser.new_page()
        page.goto(URL, wait_until="domcontentloaded")
        print(f"Helium is open. Waiting up to {args.wait}s for the ratings table (complete any check in the window)...")
        try:
            page.wait_for_selector("#ratings-table tbody tr", timeout=args.wait * 1000)
        except PlaywrightTimeout:
            browser.close()
            sys.exit("The ratings table never appeared; nothing was saved.")
        output_file.write_text(page.content(), encoding="utf-8")
        browser.close()
    print(f"Saved {URL} to {output_file}")

    command = [sys.executable, str(Path(__file__).resolve().parent / "import_kenpom.py"), str(output_file)]
    code = subprocess.call(command + ([] if args.dry_run else ["--apply"]))
    if code:
        print(f"Import failed; the page is saved. Retry with: python python/import_kenpom.py \"{output_file}\" --apply")
    sys.exit(code)


if __name__ == "__main__":
    main()
