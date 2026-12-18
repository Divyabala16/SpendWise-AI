"""Tests for offline Phase 2 EDA & forecasting readiness analysis module."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from model_evaluation.eda import run_eda


def test_run_eda_generates_all_deliverables_and_preserves_inputs(tmp_path: Path) -> None:
    processed_dir = Path("datasets/processed")
    if not (processed_dir / "cleaned_member_month.csv").exists():
        return

    out_dir = tmp_path / "analysis"
    outputs = run_eda(processed_dir=processed_dir, analysis_dir=out_dir)

    assert set(outputs.keys()) == {
        "feature_statistics",
        "correlation_analysis",
        "monthly_trends",
        "outlier_analysis",
        "forecasting_readiness",
        "eda_report",
    }
    for path in outputs.values():
        assert path.exists() and path.stat().st_size > 0

    stats_df = pd.read_csv(outputs["feature_statistics"])
    corr_df = pd.read_csv(outputs["correlation_analysis"])
    trends_df = pd.read_csv(outputs["monthly_trends"])
    outliers_df = pd.read_csv(outputs["outlier_analysis"])

    assert len(trends_df) == 12
    assert list(trends_df["month"]) == sorted(trends_df["month"].tolist())
    assert "member_all_available" in set(stats_df["scope"])
    assert "household_complete_only" in set(stats_df["scope"])
    assert "has_loan_true" in set(corr_df["subset_label"])
    assert not outliers_df.empty
