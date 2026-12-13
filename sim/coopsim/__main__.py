"""CLI: python -m coopsim {build|evaluate|sensitivity|digest}."""

from __future__ import annotations

import argparse
import json
import sys

from .build import build_all
from .geometry import Loop
from .paths import FIXTURE_DIR, REPO_ROOT


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="coopsim", description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="regenerate fixtures (and the synthetic evaluation report)")
    b.add_argument("--skip-reports", action="store_true")
    sub.add_parser("evaluate", help="rerun the synthetic held-out evaluation")
    sub.add_parser("sensitivity", help="run the SIM-06 adoption sweep")
    sub.add_parser("digest", help="print each committed scenario's event digest")
    args = parser.parse_args(argv)

    if args.cmd == "build":
        result = build_all(with_reports=not args.skip_reports)
        for s in result["scenarios"]:
            print(f'{s["sim_ref"]}  {s["scenario_id"]:28s} {s["event_digest"]}')
    elif args.cmd == "evaluate":
        from .baseline import evaluate
        from .build import eval_markdown, write_json

        baseline = json.loads((FIXTURE_DIR / "baseline.json").read_text())
        report = evaluate(Loop.load(), baseline)
        write_json(REPO_ROOT / "docs" / "reports" / "synthetic-eval.json", report)
        (REPO_ROOT / "docs" / "reports" / "synthetic-eval.md").write_text(eval_markdown(report))
        print(eval_markdown(report))
    elif args.cmd == "sensitivity":
        from .build import write_json
        from .sensitivity import sweep, to_markdown

        report = sweep(Loop.load())
        write_json(REPO_ROOT / "docs" / "reports" / "sim06-sensitivity.json", report)
        (REPO_ROOT / "docs" / "reports" / "sim06-sensitivity.md").write_text(to_markdown(report))
        print(to_markdown(report))
    elif args.cmd == "digest":
        index = json.loads((FIXTURE_DIR / "index.json").read_text())
        for s in index["scenarios"]:
            print(f'{s["scenario_id"]:28s} {s["event_digest"]}')
    return 0


if __name__ == "__main__":
    sys.exit(main())
