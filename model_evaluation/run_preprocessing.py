"""CLI entrypoint for SpendWise AI offline synthetic dataset preprocessing."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import List, Optional

from model_evaluation.loader import SchemaLoadError
from model_evaluation.pipeline import run_preprocessing_pipeline
from model_evaluation.schema import SchemaConfig


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run SpendWise AI offline preprocessing on synthetic household financial CSV data."
    )
    parser.add_argument(
        "--input",
        required=True,
        type=Path,
        help="Path to the read-only input synthetic CSV file (25 required source columns).",
    )
    parser.add_argument(
        "--output-dir",
        default=Path("datasets/processed"),
        type=Path,
        help="Directory to write cleaned, quarantined, household summary, and audit report files.",
    )
    parser.add_argument(
        "--strict-columns",
        action="store_true",
        help="Fail if the input CSV contains unexpected columns beyond the 25 required columns.",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    config = SchemaConfig(strict_unexpected_columns=bool(args.strict_columns))
    try:
        result = run_preprocessing_pipeline(
            input_csv=args.input,
            output_dir=args.output_dir,
            config=config,
        )
    except SchemaLoadError as exc:
        print(f"Schema error: {exc}", file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"I/O error writing output to {args.output_dir}: {exc}", file=sys.stderr)
        return 2

    rec = result.report["row_reconciliation"]
    print(
        f"Preprocessing complete: input={rec['input_rows']} "
        f"retained={rec['retained_rows']} (needs_review={rec['needs_review_rows']}) "
        f"quarantined={rec['quarantined_rows']} reconciled={rec['reconciled']}"
    )
    print(f"Reports written to: {args.output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
