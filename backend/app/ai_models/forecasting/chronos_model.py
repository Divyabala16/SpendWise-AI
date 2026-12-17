"""Amazon Chronos-Bolt pretrained time-series forecasting adapter."""

from __future__ import annotations

import logging
import math
from pathlib import Path
from typing import Any, Dict, List

from app.ai_models.base_model import BaseAIModel, detect_hardware_profile

logger = logging.getLogger(__name__)


class ChronosBoltModel(BaseAIModel):
    """Adapter for pretrained amazon/chronos-bolt-* foundation models."""

    model_name = "chronos_bolt"
    task_type = "probabilistic_time_series_forecasting"
    license_name = "Apache-2.0"
    min_ram_gb = 0.5

    def __init__(self, model_id: str = "amazon/chronos-bolt-small", cache_dir: Path | None = None):
        super().__init__(cache_dir=cache_dir)
        self.model_id = model_id
        self._pipeline: Any = None

    def check_requirements(self) -> Dict[str, Any]:
        hw = detect_hardware_profile()
        try:
            import chronos  # noqa: F401
            import torch  # noqa: F401
        except ImportError as exc:
            return {
                "can_run": False,
                "recommended_device": "cpu",
                "reason": f"Missing required package for Chronos-Bolt: {exc}",
            }

        avail_ram = hw.get("available_ram_gb")
        if not hw["cuda_available"] and avail_ram is not None and avail_ram < 0.25:
            return {
                "can_run": False,
                "recommended_device": "cpu",
                "reason": f"Insufficient available RAM ({avail_ram} GB) to load Chronos-Bolt.",
            }

        return {
            "can_run": True,
            "recommended_device": hw["device"],
            "reason": None,
        }

    def _load_model_impl(self) -> None:
        import torch
        from chronos import BaseChronosPipeline

        hw = detect_hardware_profile()
        self._device = hw["device"]
        dtype = torch.float16 if hw["cuda_available"] else torch.float32
        try:
            # Prefer cached snapshot in self.cache_dir to avoid unnecessary hub checks/offline failures
            try:
                self._pipeline = BaseChronosPipeline.from_pretrained(
                    self.model_id,
                    device_map=self._device,
                    dtype=dtype,
                    cache_dir=str(self.cache_dir),
                    local_files_only=True,
                )
            except Exception:
                self._pipeline = BaseChronosPipeline.from_pretrained(
                    self.model_id,
                    device_map=self._device,
                    dtype=dtype,
                    cache_dir=str(self.cache_dir),
                )
        except Exception:
            logger.exception("Failed to load Chronos-Bolt model '%s' on device '%s'", self.model_id, self._device)
            raise
        self._torch = torch

    def forecast_series(
        self,
        values: List[float],
        prediction_length: int = 12,
        quantile_levels: List[float] | None = None,
        clamp_non_negative: bool = False,
    ) -> List[Dict[str, float]]:
        """Generate probabilistic forecasts (p10, p50 median, p90) from a 1D float series."""
        if not values:
            raise ValueError("Cannot forecast an empty historical series.")
        if prediction_length < 1 or prediction_length > 60:
            raise ValueError("prediction_length must be between 1 and 60.")

        cleaned_values = [float(v) for v in values]
        if any(not math.isfinite(v) for v in cleaned_values):
            raise ValueError("Historical series contains NaN or infinite values.")

        self.ensure_loaded()

        q_levels = quantile_levels or [0.1, 0.5, 0.9]
        try:
            context = self._torch.tensor(cleaned_values, dtype=self._torch.float32)
            quantiles, _mean = self._pipeline.predict_quantiles(
                inputs=context,
                prediction_length=prediction_length,
                quantile_levels=q_levels,
            )

            if hasattr(quantiles, "ndim") and quantiles.ndim == 3:
                q_tensor = quantiles[0].detach().cpu().tolist()
            elif hasattr(quantiles, "ndim") and quantiles.ndim == 2:
                q_tensor = quantiles.detach().cpu().tolist()
            else:
                q_tensor = quantiles[0].detach().cpu().tolist()
        except Exception:
            logger.exception(
                "Chronos-Bolt predict_quantiles failed (len=%d, horizon=%d, device=%s)",
                len(cleaned_values),
                prediction_length,
                self._device,
            )
            raise

        results: List[Dict[str, float]] = []
        for step in q_tensor:
            p10, p50, p90 = float(step[0]), float(step[1]), float(step[2])
            if clamp_non_negative:
                p10 = max(0.0, p10)
                p50 = max(0.0, p50)
                p90 = max(0.0, p90)
            results.append(
                {
                    "lower_p10": round(p10, 2),
                    "median": round(p50, 2),
                    "upper_p90": round(p90, 2),
                }
            )
        return results
